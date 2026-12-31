import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  type BrowserWindowConstructorOptions,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type {
  DesktopGameState,
  DownloadProgressEvent,
  LauncherUpdateInfo,
} from '../src/types/desktop';
import type { GameManifestEntry, LauncherManifest } from '../src/types/launcher';
import {
  buildWindowsUpdaterScript,
  compareSemver,
  discoverStudioGames,
  downloadFileWithProgress,
  ensurePortableDirs,
  extractGameArchive,
  fetchRemoteCatalogManifest,
  fetchRepoUpdateManifest,
  findInstalledGameEntry,
  getSafeGameDir,
  inspectInstalledGame,
  loadCachedCatalog,
  loadStagedLauncherUpdate,
  mergeManifests,
  type PortableDirs,
  type RemoteUpdateManifest,
  saveCachedCatalog,
  seedBundledGames,
  type StagedLauncherUpdate,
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

const PERIODIC_CHECK_INTERVAL_MS = 2 * 60 * 1000;
const FOCUS_CHECK_DEBOUNCE_MS = 45 * 1000;

function detectUpdateMode(): 'nsis' | 'portable' | 'dev' {
  if (!app.isPackaged) {
    return 'dev';
  }
  const exeDir = path.dirname(process.execPath);
  const isPortable = existsSync(path.join(exeDir, '.portable'));
  const hasAppUpdateYml = existsSync(path.join(process.resourcesPath, 'app-update.yml'));
  if (!isPortable && hasAppUpdateYml && process.platform === 'win32') {
    return 'nsis';
  }
  return 'portable';
}

function resolveStudioDataRoot(mode: 'nsis' | 'portable' | 'dev'): string {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (mode === 'nsis') {
    const localAppData = process.env.LOCALAPPDATA || app.getPath('appData');
    return path.join(localAppData, 'KrakenGamesStudio');
  }
  if (mode === 'portable') {
    return path.dirname(process.execPath);
  }
  return path.resolve(__dirname, '..', '..');
}

function loadManifest(): LauncherManifest {
  const manifestPath = app.isPackaged
    ? path.join(app.getAppPath(), 'games.manifest.json')
    : path.resolve(__dirname, '..', '..', 'games.manifest.json');
  return JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '')) as LauncherManifest;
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
let updateMode: 'nsis' | 'portable' | 'dev' = 'dev';
let portableDirs!: PortableDirs;
let localManifest!: LauncherManifest;
let manifest!: LauncherManifest;
let internalPort = 0;

const remoteCache = new Map<string, RemoteUpdateManifest | null>();
let launcherRemoteCache: RemoteUpdateManifest | null = null;
let launcherUpdateState: LauncherUpdateInfo | null = null;
let stagedLauncherUpdate: StagedLauncherUpdate | null = null;
let nsisUpdateDownloaded = false;
let launcherDownloadInFlight: Promise<void> | null = null;
let checkUpdatesInFlight: Promise<{
  games: Record<string, DesktopGameState>;
  launcher: LauncherUpdateInfo;
  manifest: LauncherManifest;
  newlyAddedGameIds: string[];
}> | null = null;
let lastCheckCompletedAt = 0;
const activeGameWindows = new Map<string, BrowserWindow>();
const activeNativeProcesses = new Map<string, ChildProcess>();

function writeUpdaterLog(message: string): void {
  try {
    const logPath = path.join(portableDirs.data, 'updater.log');
    const ts = new Date().toISOString();
    appendFileSync(logPath, `[${ts}] ${message}\n`, 'utf8');
  } catch {
    // Ignore log errors
  }
}

function getLauncherVersion(): string {
  return app.getVersion() || '1.1.0';
}

function getAllGameStates(): Record<string, DesktopGameState> {
  const result: Record<string, DesktopGameState> = {};
  for (const game of manifest.games) {
    result[game.id] = inspectInstalledGame(
      portableDirs.games,
      game,
      remoteCache.get(game.id) ?? null,
      activeGameWindows.has(game.id) || activeNativeProcesses.has(game.id)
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
  if (mainWindow && !mainWindow.isDestroyed() && launcherUpdateState) {
    mainWindow.webContents.send('kraken:launcher-update-changed', launcherUpdateState);
  }
}

function setLauncherUpdatePatch(patch: Partial<LauncherUpdateInfo>): void {
  const base: LauncherUpdateInfo = launcherUpdateState ?? {
    currentVersion: getLauncherVersion(),
    latestVersion: null,
    updateAvailable: false,
    downloadUrl: 'https://github.com/JohnTheKraken/kraken-launcher/releases/latest',
    notes: [],
    phase: 'idle',
    percent: 0,
    bytesPerSecond: 0,
    errorMessage: null,
  };
  launcherUpdateState = { ...base, ...patch };
  broadcastLauncherUpdate();
}

function configureNativeAutoUpdater(): void {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    writeUpdaterLog('[electron-updater] Checking GitHub Releases for launcher update...');
  });

  autoUpdater.on('update-available', (info) => {
    writeUpdaterLog(`[electron-updater] Update available: v${info.version}`);
    nsisUpdateDownloaded = false;
    setLauncherUpdatePatch({
      currentVersion: getLauncherVersion(),
      latestVersion: info.version,
      updateAvailable: true,
      phase: 'downloading',
      percent: 1,
      bytesPerSecond: 0,
      errorMessage: null,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    writeUpdaterLog(`[electron-updater] Launcher is up to date (v${info.version}).`);
    if (!nsisUpdateDownloaded) {
      setLauncherUpdatePatch({
        currentVersion: getLauncherVersion(),
        latestVersion: info.version,
        updateAvailable: false,
        phase: 'idle',
        percent: 0,
        bytesPerSecond: 0,
        errorMessage: null,
      });
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.min(99, Math.max(1, Math.round(progress.percent)));
    setLauncherUpdatePatch({
      updateAvailable: true,
      phase: 'downloading',
      percent: pct,
      bytesPerSecond: Math.round(progress.bytesPerSecond),
      errorMessage: null,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    writeUpdaterLog(`[electron-updater] Update v${info.version} downloaded and ready to install.`);
    nsisUpdateDownloaded = true;
    setLauncherUpdatePatch({
      currentVersion: getLauncherVersion(),
      latestVersion: info.version,
      updateAvailable: true,
      phase: 'ready',
      percent: 100,
      bytesPerSecond: 0,
      errorMessage: null,
    });
  });

  autoUpdater.on('error', (err) => {
    const message = err instanceof Error ? err.message : String(err);
    writeUpdaterLog(`[electron-updater] ERROR: ${message}`);
    setLauncherUpdatePatch({
      phase: 'error',
      bytesPerSecond: 0,
      errorMessage: message,
    });
  });
}

function downloadAndStagePortableUpdate(remote: RemoteUpdateManifest): Promise<void> {
  if (launcherDownloadInFlight) {
    return launcherDownloadInFlight;
  }
  if (!remote.download) {
    return Promise.resolve();
  }

  const version = remote.version;
  if (
    stagedLauncherUpdate &&
    stagedLauncherUpdate.version === version &&
    existsSync(path.join(stagedLauncherUpdate.stageDir, 'KrakenLauncher.exe'))
  ) {
    setLauncherUpdatePatch({ phase: 'ready', percent: 100, bytesPerSecond: 0, errorMessage: null });
    return Promise.resolve();
  }

  const zipDest = path.join(portableDirs.builds, `KrakenLauncher-Windows-v${version}.zip`);

  launcherDownloadInFlight = (async () => {
    try {
      writeUpdaterLog(`[portable-updater] Downloading Kraken Launcher v${version} from ${remote.download}`);
      setLauncherUpdatePatch({
        phase: 'downloading',
        percent: 1,
        bytesPerSecond: 0,
        errorMessage: null,
      });

      await downloadFileWithProgress(remote.download!, zipDest, '__launcher__', (ev) => {
        setLauncherUpdatePatch({
          phase: 'downloading',
          percent: ev.percent,
          bytesPerSecond: ev.bytesPerSecond,
        });
      });

      writeUpdaterLog(`[portable-updater] Download complete (${zipDest}). Staging asynchronously...`);
      setLauncherUpdatePatch({ phase: 'staging', percent: 97, bytesPerSecond: 0 });

      const staged = await stageLauncherSelfUpdate(zipDest, portableDirs, process.pid, version);
      stagedLauncherUpdate = staged;
      writeUpdaterLog(`[portable-updater] Staged Kraken Launcher v${version} cleanly.`);

      setLauncherUpdatePatch({
        phase: 'ready',
        percent: 100,
        bytesPerSecond: 0,
        errorMessage: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      writeUpdaterLog(`[portable-updater] ERROR staging v${version}: ${message}`);
      setLauncherUpdatePatch({
        phase: 'error',
        percent: 0,
        bytesPerSecond: 0,
        errorMessage: message,
      });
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
  newlyAddedGameIds: string[];
}> {
  if (checkUpdatesInFlight) {
    return checkUpdatesInFlight;
  }

  checkUpdatesInFlight = (async () => {
    const previousIds = new Set(manifest.games.map((g) => g.id.toLowerCase()));

    // 1. Fetch zero-delay remote catalog manifest AND auto-discover ALL public studio repos
    const remoteCatalog = await fetchRemoteCatalogManifest('JohnTheKraken', 'kraken-launcher', 'main');
    const knownRepos = new Set<string>();
    for (const g of localManifest.games) {
      knownRepos.add(g.repository.repo.toLowerCase());
    }
    if (remoteCatalog) {
      for (const g of remoteCatalog.games) {
        knownRepos.add(g.repository.repo.toLowerCase());
      }
    }

    const discovered = await discoverStudioGames('JohnTheKraken', knownRepos, 'kraken-launcher');
    const merged = mergeManifests(localManifest, remoteCatalog, resolveDistDir(), discovered);
    const newlyAddedGameIds = merged.games
      .filter((g) => !previousIds.has(g.id.toLowerCase()))
      .map((g) => g.id);

    manifest = merged;
    saveCachedCatalog(portableDirs.data, manifest);
    broadcastManifest();

    if (newlyAddedGameIds.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      writeUpdaterLog(`Auto-discovered new studio game(s): ${newlyAddedGameIds.join(', ')}`);
      mainWindow.webContents.send('kraken:games-discovered', newlyAddedGameIds);
    }

    // 2. Refresh latest release info for every studio game (supports update.json OR plain .zip releases)
    await Promise.all(
      manifest.games.map(async (game) => {
        const remote = await fetchRepoUpdateManifest(game.repository.owner, game.repository.repo);
        if (remote) {
          remoteCache.set(game.id, remote);
        }
      })
    );

    // 3. Check for Kraken Launcher updates (native electron-updater for NSIS, PowerShell fallback for portable)
    const currentVersion = getLauncherVersion();
    if (updateMode === 'nsis') {
      if (!nsisUpdateDownloaded) {
        try {
          await autoUpdater.checkForUpdates();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          writeUpdaterLog(`[electron-updater] checkForUpdates failed: ${msg}`);
        }
      }
      if (!launcherUpdateState) {
        launcherUpdateState = {
          currentVersion,
          latestVersion: currentVersion,
          updateAvailable: false,
          downloadUrl: 'https://github.com/JohnTheKraken/kraken-launcher/releases/latest',
          notes: [],
          phase: 'idle',
          percent: 0,
          bytesPerSecond: 0,
          errorMessage: null,
        };
      }
    } else {
      const launcherRemote = await fetchRepoUpdateManifest('JohnTheKraken', 'kraken-launcher');
      launcherRemoteCache = launcherRemote;
      const latestVersion = launcherRemote?.version ?? null;
      const updateAvailable = Boolean(
        latestVersion && compareSemver(latestVersion, currentVersion) > 0
      );

      if (!stagedLauncherUpdate) {
        stagedLauncherUpdate = loadStagedLauncherUpdate(portableDirs);
      }

      const alreadyReady = Boolean(
        updateAvailable &&
          latestVersion &&
          stagedLauncherUpdate &&
          stagedLauncherUpdate.version === latestVersion &&
          existsSync(path.join(stagedLauncherUpdate.stageDir, 'KrakenLauncher.exe'))
      );

      launcherUpdateState = {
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
        bytesPerSecond: launcherUpdateState?.bytesPerSecond ?? 0,
        errorMessage: alreadyReady ? null : (launcherUpdateState?.errorMessage ?? null),
      };
      broadcastLauncherUpdate();

      if (
        updateAvailable &&
        !alreadyReady &&
        launcherRemote?.download &&
        process.platform === 'win32' &&
        app.isPackaged
      ) {
        void downloadAndStagePortableUpdate(launcherRemote);
      }
    }

    const games = getAllGameStates();
    broadcastGameStates();
    lastCheckCompletedAt = Date.now();
    return { games, launcher: launcherUpdateState!, manifest, newlyAddedGameIds };
  })();

  try {
    return await checkUpdatesInFlight;
  } finally {
    checkUpdatesInFlight = null;
  }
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

  mainWindow.on('focus', () => {
    if (Date.now() - lastCheckCompletedAt >= FOCUS_CHECK_DEBOUNCE_MS) {
      void checkAllUpdates();
    }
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

function launchNativeGameProcess(
  game: GameManifestEntry,
  executablePath: string,
  options?: { fullscreen?: boolean }
): void {
  const existing = activeNativeProcesses.get(game.id);
  if (existing && !existing.killed) {
    return;
  }

  const startedAt = Date.now();
  const args: string[] = [];
  if (options?.fullscreen && game.engine.toLowerCase().includes('godot')) {
    args.push('--fullscreen');
  }

  writeUpdaterLog(`Launching native executable for ${game.id}: ${executablePath}`);
  const child = spawn(executablePath, args, {
    cwd: path.dirname(executablePath),
    stdio: 'ignore',
    windowsHide: false,
  });

  activeNativeProcesses.set(game.id, child);
  broadcastGameStates();

  let finished = false;
  const finishSession = (): void => {
    if (finished) {
      return;
    }
    finished = true;
    activeNativeProcesses.delete(game.id);
    const elapsedSeconds = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('kraken:game-session-ended', {
        gameId: game.id,
        elapsedSeconds,
      });
      broadcastGameStates();
    }
  };

  child.on('exit', finishSession);
  child.on('error', (err) => {
    writeUpdaterLog(`ERROR launching native game ${game.id}: ${err.message}`);
    finishSession();
  });
}

function launchDedicatedGameWindow(
  game: GameManifestEntry,
  options?: { customUrl?: string; fullscreen?: boolean }
): void {
  const hasCustomUrl = Boolean(options?.customUrl && options.customUrl.trim() !== '');
  if (!hasCustomUrl) {
    const installDir = getSafeGameDir(portableDirs.games, game.id);
    const remote = remoteCache.get(game.id) ?? null;
    const metaPath = path.join(installDir, '.launcher-build.json');
    let metaExe: string | null = null;
    if (existsSync(metaPath)) {
      try {
        const parsed = JSON.parse(readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, '')) as {
          executable?: string;
        };
        metaExe = parsed.executable ?? null;
      } catch {
        metaExe = null;
      }
    }
    const entry = findInstalledGameEntry(
      installDir,
      metaExe ?? remote?.entry ?? game.launch.executable ?? null,
      game.id
    );
    if (entry?.runtime === 'native') {
      launchNativeGameProcess(game, entry.entryFile, options);
      return;
    }
  }

  const existing = activeGameWindows.get(game.id);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    return;
  }

  const targetUrl = hasCustomUrl
    ? options!.customUrl!.trim()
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
    updateMode,
    manifest,
  }));

  ipcMain.handle('kraken:get-game-states', () => getAllGameStates());

  ipcMain.handle('kraken:check-updates', () => checkAllUpdates());

  ipcMain.handle('kraken:open-updater-log', async () => {
    const logPath = path.join(portableDirs.data, 'updater.log');
    if (!existsSync(logPath)) {
      writeFileSync(logPath, `Kraken Launcher v${getLauncherVersion()} (${updateMode}) log initialized.\n`, 'utf8');
    }
    await shell.openPath(logPath);
  });

  ipcMain.handle('kraken:update-launcher', async () => {
    // 1. Native NSIS + electron-updater path (primary Battle.net-grade flow)
    if (updateMode === 'nsis') {
      if (nsisUpdateDownloaded) {
        writeUpdaterLog('[electron-updater] User clicked Restart to Update — calling quitAndInstall(false, true)');
        setLauncherUpdatePatch({ phase: 'restarting', percent: 100 });
        for (const win of activeGameWindows.values()) {
          if (!win.isDestroyed()) {
            win.close();
          }
        }
        setImmediate(() => {
          autoUpdater.quitAndInstall(false, true);
        });
        return;
      }

      try {
        await autoUpdater.checkForUpdates();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        writeUpdaterLog(`[electron-updater] Manual update trigger failed: ${message}`);
        setLauncherUpdatePatch({ phase: 'error', errorMessage: message });
      }
      return;
    }

    // 2. Portable ZIP fallback path
    const remote =
      launcherRemoteCache ?? (await fetchRepoUpdateManifest('JohnTheKraken', 'kraken-launcher'));
    if (!remote?.download) {
      await shell.openExternal('https://github.com/JohnTheKraken/kraken-launcher/releases/latest');
      return;
    }

    if (process.platform !== 'win32' || !app.isPackaged) {
      await shell.openExternal(remote.download);
      return;
    }

    if (!stagedLauncherUpdate) {
      stagedLauncherUpdate = loadStagedLauncherUpdate(portableDirs);
    }

    if (
      !stagedLauncherUpdate ||
      stagedLauncherUpdate.version !== remote.version ||
      !existsSync(path.join(stagedLauncherUpdate.stageDir, 'KrakenLauncher.exe'))
    ) {
      await downloadAndStagePortableUpdate(remote);
      return;
    }

    const freshScript = buildWindowsUpdaterScript(
      stagedLauncherUpdate.stageDir,
      portableDirs,
      process.pid,
      stagedLauncherUpdate.version
    );
    writeFileSync(stagedLauncherUpdate.scriptPath, freshScript, 'utf8');

    writeUpdaterLog(
      `[portable-updater] Launching PowerShell script for v${stagedLauncherUpdate.version} and quitting PID ${process.pid}`
    );
    setLauncherUpdatePatch({ phase: 'restarting', percent: 100 });

    for (const win of activeGameWindows.values()) {
      if (!win.isDestroyed()) {
        win.close();
      }
    }

    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        stagedLauncherUpdate.scriptPath,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    child.unref();

    setTimeout(() => {
      app.quit();
    }, 250);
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
        `No GitHub Release ZIP is published yet for ${game.title} (${game.repository.owner}/${game.repository.repo}).`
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

      extractGameArchive(
        zipDest,
        portableDirs.games,
        game,
        version,
        'github-release',
        remote.entry ?? game.launch.executable ?? null
      );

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
      writeUpdaterLog(`ERROR installing ${game.id}: ${message}`);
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
    const nativeProc = activeNativeProcesses.get(game.id);
    if (nativeProc && !nativeProc.killed) {
      try {
        nativeProc.kill();
      } catch {
        // Ignore kill failures
      }
      activeNativeProcesses.delete(game.id);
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

  updateMode = detectUpdateMode();
  const dataRoot = resolveStudioDataRoot(updateMode);
  portableDirs = ensurePortableDirs(dataRoot);
  app.setPath('userData', path.join(portableDirs.data, 'electron'));

  void app.whenReady().then(async () => {
    writeUpdaterLog(`Booting Kraken Launcher v${getLauncherVersion()} in ${updateMode} mode (data root: ${portableDirs.root})`);

    // Seed any pre-bundled studio games (NSIS installer stores them in resources/bundled-games)
    if (app.isPackaged) {
      const bundledDir = path.join(process.resourcesPath, 'bundled-games');
      const seeded = seedBundledGames(bundledDir, portableDirs.games);
      if (seeded.length > 0) {
        writeUpdaterLog(`Seeded pre-bundled game(s): ${seeded.join(', ')}`);
      }
    }

    localManifest = loadManifest();
    const cachedCatalog = loadCachedCatalog(portableDirs.data);
    manifest = mergeManifests(localManifest, cachedCatalog, resolveDistDir());

    if (updateMode === 'nsis') {
      configureNativeAutoUpdater();
    } else {
      stagedLauncherUpdate = loadStagedLauncherUpdate(portableDirs);
    }

    internalPort = await startInternalAssetServer(resolveDistDir(), portableDirs.games);
    registerIpcHandlers();
    createMainWindow();

    // Periodic Battle.net-style background poll for new studio games & updates
    setInterval(() => {
      void checkAllUpdates();
    }, PERIODIC_CHECK_INTERVAL_MS);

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
