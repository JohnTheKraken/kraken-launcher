import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  type BrowserWindowConstructorOptions,
} from 'electron';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type {
  DesktopGameState,
  DownloadProgressEvent,
  LauncherUpdateInfo,
} from '../src/types/desktop';
import type { GameManifestEntry, LauncherManifest } from '../src/types/launcher';
import {
  compareSemver,
  downloadFileWithProgress,
  ensurePortableDirs,
  extractGameArchive,
  fetchRemoteCatalogManifest,
  fetchRepoUpdateManifest,
  getSafeGameDir,
  inspectInstalledGame,
  mergeManifests,
  type PortableDirs,
  type RemoteUpdateManifest,
  stageLauncherSelfUpdate,
  uninstallGameDir,
} from './gameManager';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function resolvePortableRoot(): string {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    return path.dirname(process.execPath);
  }
  return path.resolve(__dirname, '..', '..');
}

function loadManifest(): LauncherManifest {
  const manifestPath = app.isPackaged
    ? path.join(app.getAppPath(), 'games.manifest.json')
    : path.resolve(__dirname, '..', '..', 'games.manifest.json');
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as LauncherManifest;
}

function resolveDistDir(): string {
  return app.isPackaged
    ? path.join(app.getAppPath(), 'dist')
    : path.resolve(__dirname, '..', '..', 'dist');
}

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.resolve(__dirname, '..', '..', 'build', 'icon.png'),
  ];
  return candidates.find((p) => existsSync(p));
}

function safeJoin(baseDir: string, reqPath: string): string | null {
  const decoded = decodeURIComponent(reqPath);
  const normalized = path.posix.normalize(decoded).replace(/^(\.\.\/)+/, '');
  const full = path.resolve(baseDir, normalized.replace(/^\/+/, ''));
  if (!full.startsWith(path.resolve(baseDir))) {
    return null;
  }
  return full;
}

function startInternalAssetServer(distDir: string, gamesDir: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      let filePath: string | null = null;

      if (pathname.startsWith('/games/')) {
        const sub = pathname.slice('/games/'.length);
        let candidate = safeJoin(gamesDir, sub);
        if (candidate && existsSync(candidate) && statSync(candidate).isDirectory()) {
          candidate = path.join(candidate, 'index.html');
        }
        if (candidate && existsSync(candidate) && statSync(candidate).isFile()) {
          filePath = candidate;
        }
      } else {
        let candidate = safeJoin(distDir, pathname === '/' ? 'index.html' : pathname);
        if (candidate && existsSync(candidate) && statSync(candidate).isDirectory()) {
          candidate = path.join(candidate, 'index.html');
        }
        if (candidate && existsSync(candidate) && statSync(candidate).isFile()) {
          filePath = candidate;
        }
      }

      if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': ext === '.json' || ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      });
      createReadStream(filePath).pipe(res);
    });

    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        resolve(address.port);
      } else {
        reject(new Error('Failed to bind internal launcher server'));
      }
    });
  });
}

let mainWindow: BrowserWindow | null = null;
let portableDirs!: PortableDirs;
let localManifest!: LauncherManifest;
let manifest!: LauncherManifest;
let internalPort = 0;

const remoteCache = new Map<string, RemoteUpdateManifest | null>();
let launcherRemoteCache: RemoteUpdateManifest | null = null;
let launcherUpdateState: LauncherUpdateInfo | null = null;
let stagedLauncherUpdate: { version: string; scriptPath: string } | null = null;
let launcherDownloadInFlight: Promise<void> | null = null;
const activeGameWindows = new Map<string, BrowserWindow>();

function getLauncherVersion(): string {
  return app.getVersion() || '0.4.1';
}

function getAllGameStates(): Record<string, DesktopGameState> {
  const result: Record<string, DesktopGameState> = {};
  for (const game of manifest.games) {
    result[game.id] = inspectInstalledGame(
      portableDirs.games,
      game,
      remoteCache.get(game.id) ?? null,
      activeGameWindows.has(game.id)
    );
  }
  return result;
}

function broadcastGameStates(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kraken:game-state-changed', getAllGameStates());
  }
}

function broadcastManifest(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kraken:manifest-updated', manifest);
  }
}

function broadcastLauncherUpdate(): void {
  if (launcherUpdateState && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kraken:launcher-update-changed', launcherUpdateState);
  }
}

function setLauncherUpdatePatch(patch: Partial<LauncherUpdateInfo>): void {
  if (!launcherUpdateState) {
    return;
  }
  launcherUpdateState = { ...launcherUpdateState, ...patch };
  broadcastLauncherUpdate();
}

function downloadAndStageLauncherUpdate(remote: RemoteUpdateManifest): Promise<void> {
  if (launcherDownloadInFlight) {
    return launcherDownloadInFlight;
  }
  if (!remote.download || process.platform !== 'win32' || !app.isPackaged) {
    return Promise.resolve();
  }
  const version = remote.version || 'latest';
  if (stagedLauncherUpdate?.version === version && existsSync(stagedLauncherUpdate.scriptPath)) {
    setLauncherUpdatePatch({ phase: 'ready', percent: 100, errorMessage: null });
    return Promise.resolve();
  }

  const zipDest = path.join(portableDirs.builds, `KrakenLauncher-Windows-v${version}.zip`);

  launcherDownloadInFlight = (async () => {
    try {
      setLauncherUpdatePatch({ phase: 'downloading', percent: 1, errorMessage: null });
      await downloadFileWithProgress(remote.download!, zipDest, '__launcher__', (ev) => {
        setLauncherUpdatePatch({ phase: 'downloading', percent: ev.percent });
      });

      setLauncherUpdatePatch({ phase: 'staging', percent: 97 });
      const { scriptPath } = stageLauncherSelfUpdate(zipDest, portableDirs, process.pid);
      stagedLauncherUpdate = { version, scriptPath };
      setLauncherUpdatePatch({ phase: 'ready', percent: 100, errorMessage: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLauncherUpdatePatch({ phase: 'error', percent: 0, errorMessage: message });
    } finally {
      launcherDownloadInFlight = null;
    }
  })();

  return launcherDownloadInFlight;
}

function findGame(gameId: string): GameManifestEntry {
  const game = manifest.games.find((g) => g.id === gameId);
  if (!game) {
    throw new Error(`Unknown game "${gameId}"`);
  }
  return game;
}

async function checkAllUpdates(): Promise<{
  games: Record<string, DesktopGameState>;
  launcher: LauncherUpdateInfo;
  manifest: LauncherManifest;
}> {
  // Dynamically sync the latest studio catalog so new games appear automatically
  const remoteCatalog = await fetchRemoteCatalogManifest('JohnTheKraken', 'kraken-launcher', 'main');
  if (remoteCatalog) {
    manifest = mergeManifests(localManifest, remoteCatalog, resolveDistDir());
    broadcastManifest();
  }

  await Promise.all(
    manifest.games.map(async (game) => {
      const remote = await fetchRepoUpdateManifest(game.repository.owner, game.repository.repo);
      remoteCache.set(game.id, remote);
    })
  );

  const launcherRemote = await fetchRepoUpdateManifest('JohnTheKraken', 'kraken-launcher');
  launcherRemoteCache = launcherRemote;
  const currentVersion = getLauncherVersion();
  const latestVersion = launcherRemote?.version ?? null;
  const updateAvailable = Boolean(
    latestVersion && compareSemver(latestVersion, currentVersion) > 0
  );

  const alreadyReady = Boolean(
    updateAvailable &&
      latestVersion &&
      stagedLauncherUpdate?.version === latestVersion &&
      existsSync(stagedLauncherUpdate.scriptPath)
  );

  const launcher: LauncherUpdateInfo = {
    currentVersion,
    latestVersion,
    updateAvailable,
    downloadUrl:
      launcherRemote?.download ??
      'https://github.com/JohnTheKraken/kraken-launcher/releases/latest',
    notes: launcherRemote?.notes ?? [],
    phase: !updateAvailable
      ? 'idle'
      : alreadyReady
        ? 'ready'
        : launcherDownloadInFlight
          ? (launcherUpdateState?.phase ?? 'downloading')
          : 'available',
    percent: alreadyReady ? 100 : (launcherUpdateState?.percent ?? 0),
    errorMessage: null,
  };
  launcherUpdateState = launcher;
  broadcastLauncherUpdate();

  // Battle.net-style background download: quietly stage the new launcher build so
  // the user just clicks "Restart to Update" when ready.
  if (updateAvailable && !alreadyReady && launcherRemote?.download && process.platform === 'win32' && app.isPackaged) {
    void downloadAndStageLauncherUpdate(launcherRemote);
  }

  const games = getAllGameStates();
  broadcastGameStates();
  return { games, launcher, manifest };
}

function emitProgress(event: DownloadProgressEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kraken:download-progress', event);
  }
}

function createMainWindow(): void {
  const icon = resolveIconPath();
  const options: BrowserWindowConstructorOptions = {
    width: 1320,
    height: 820,
    minWidth: 1020,
    minHeight: 660,
    frame: false,
    backgroundColor: '#0b0e14',
    title: 'Kraken Launcher — Kraken Games Studio',
    icon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  };

  mainWindow = new BrowserWindow(options);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('kraken:maximize-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('kraken:maximize-changed', false);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.KRAKEN_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`http://127.0.0.1:${internalPort}/`);
  }
}

function launchDedicatedGameWindow(
  game: GameManifestEntry,
  options?: { customUrl?: string; fullscreen?: boolean }
): void {
  const existing = activeGameWindows.get(game.id);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    return;
  }

  const targetUrl =
    options?.customUrl && options.customUrl.trim() !== ''
      ? options.customUrl.trim()
      : `http://127.0.0.1:${internalPort}/games/${game.id}/index.html`;

  const startedAt = Date.now();
  const gameWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#070a10',
    title: `${game.title} — Kraken Games Studio`,
    autoHideMenuBar: true,
    fullscreen: Boolean(options?.fullscreen),
    icon: resolveIconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  gameWin.setMenuBarVisibility(false);
  activeGameWindows.set(game.id, gameWin);
  broadcastGameStates();

  gameWin.on('closed', () => {
    activeGameWindows.delete(game.id);
    const elapsedSeconds = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('kraken:game-session-ended', {
        gameId: game.id,
        elapsedSeconds,
      });
      broadcastGameStates();
    }
  });

  void gameWin.loadURL(targetUrl);
}

function registerIpcHandlers(): void {
  ipcMain.handle('kraken:window-minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('kraken:window-toggle-maximize', () => {
    if (!mainWindow) {
      return false;
    }
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle('kraken:window-close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('kraken:window-is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle('kraken:get-boot-info', () => ({
    platform: process.platform,
    launcherVersion: getLauncherVersion(),
    portableRoot: portableDirs.root,
    manifest,
  }));

  ipcMain.handle('kraken:get-game-states', () => getAllGameStates());

  ipcMain.handle('kraken:check-updates', () => checkAllUpdates());

  ipcMain.handle('kraken:update-launcher', async () => {
    const remote =
      launcherRemoteCache ?? (await fetchRepoUpdateManifest('JohnTheKraken', 'kraken-launcher'));
    if (!remote?.download) {
      await shell.openExternal('https://github.com/JohnTheKraken/kraken-launcher/releases/latest');
      return;
    }

    // Only run in-place binary replacement in packaged Windows builds
    if (process.platform !== 'win32' || !app.isPackaged) {
      await shell.openExternal(remote.download);
      return;
    }

    // If not yet downloaded & staged, download now and flip button to "Restart to Update"
    if (!stagedLauncherUpdate || !existsSync(stagedLauncherUpdate.scriptPath)) {
      await downloadAndStageLauncherUpdate(remote);
      return;
    }

    // Staged update is ready — user clicked "Restart to Update"!
    setLauncherUpdatePatch({ phase: 'restarting', percent: 100 });

    for (const win of activeGameWindows.values()) {
      if (!win.isDestroyed()) {
        win.close();
      }
    }

    const child = spawn('cmd.exe', ['/c', stagedLauncherUpdate.scriptPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    setTimeout(() => {
      app.quit();
    }, 200);
  });

  ipcMain.handle('kraken:install-or-update', async (_event, gameId: string) => {
    const game = findGame(gameId);
    const remote =
      (await fetchRepoUpdateManifest(game.repository.owner, game.repository.repo)) ??
      remoteCache.get(game.id) ??
      null;
    if (remote) {
      remoteCache.set(game.id, remote);
    }

    const downloadUrl = remote?.download;
    if (!downloadUrl) {
      throw new Error(
        `No downloadable GitHub Release manifest (update.json) was found for ${game.title} (${game.repository.owner}/${game.repository.repo}).`
      );
    }
    const version = remote.version ?? game.version;
    const zipDest = path.join(portableDirs.builds, `${game.id}-v${version}.zip`);

    try {
      emitProgress({
        gameId: game.id,
        phase: 'downloading',
        percent: 2,
        downloadedBytes: 0,
        totalBytes: remote.size ?? 0,
        bytesPerSecond: 0,
        message: `Downloading ${game.title} v${version}...`,
      });

      await downloadFileWithProgress(downloadUrl, zipDest, game.id, emitProgress);

      emitProgress({
        gameId: game.id,
        phase: 'extracting',
        percent: 96,
        downloadedBytes: remote.size ?? 0,
        totalBytes: remote.size ?? 0,
        bytesPerSecond: 0,
        message: `Installing ${game.title} into Games/${game.id}...`,
      });

      extractGameArchive(zipDest, portableDirs.games, game, version, 'github-release');

      emitProgress({
        gameId: game.id,
        phase: 'complete',
        percent: 100,
        downloadedBytes: remote.size ?? 0,
        totalBytes: remote.size ?? 0,
        bytesPerSecond: 0,
        message: `${game.title} v${version} installed.`,
      });

      const updated = getAllGameStates();
      broadcastGameStates();
      return updated[game.id];
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitProgress({
        gameId: game.id,
        phase: 'error',
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        bytesPerSecond: 0,
        message,
      });
      throw err;
    }
  });

  ipcMain.handle('kraken:uninstall-game', (_event, gameId: string) => {
    const game = findGame(gameId);
    const openWin = activeGameWindows.get(game.id);
    if (openWin && !openWin.isDestroyed()) {
      openWin.close();
    }
    uninstallGameDir(portableDirs.games, game.id);
    const updated = getAllGameStates();
    broadcastGameStates();
    return updated[game.id];
  });

  ipcMain.handle('kraken:open-game-folder', async (_event, gameId: string) => {
    const game = findGame(gameId);
    const gameDir = getSafeGameDir(portableDirs.games, game.id);
    const target = existsSync(gameDir) ? gameDir : portableDirs.games;
    await shell.openPath(target);
  });

  ipcMain.handle('kraken:open-portable-root', async () => {
    await shell.openPath(portableDirs.root);
  });

  ipcMain.handle(
    'kraken:launch-game-window',
    (_event, gameId: string, options?: { customUrl?: string; fullscreen?: boolean }) => {
      const game = findGame(gameId);
      launchDedicatedGameWindow(game, options);
    }
  );

  ipcMain.handle('kraken:open-external', async (_event, url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      await shell.openExternal(url);
    }
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  // Keep Electron's userData inside portable Data/ folder (matching Lirik's portable layout)
  const earlyRoot = resolvePortableRoot();
  portableDirs = ensurePortableDirs(earlyRoot);
  app.setPath('userData', path.join(portableDirs.data, 'electron'));

  void app.whenReady().then(async () => {
    localManifest = loadManifest();
    manifest = localManifest;
    internalPort = await startInternalAssetServer(resolveDistDir(), portableDirs.games);
    registerIpcHandlers();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
