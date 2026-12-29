import AdmZip from 'adm-zip';
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type { DesktopGameState, DownloadProgressEvent } from '../src/types/desktop';
import type { GameManifestEntry, SyncedBuildMetadata } from '../src/types/launcher';

export interface RemoteUpdateManifest {
  format?: number;
  id?: string;
  name?: string;
  version: string;
  date?: string;
  size?: number;
  notes?: string[];
  download?: string;
  hash?: string;
}

export interface PortableDirs {
  root: string;
  games: string;
  data: string;
  builds: string;
}

export function ensurePortableDirs(rootDir: string): PortableDirs {
  const dirs: PortableDirs = {
    root: path.resolve(rootDir),
    games: path.resolve(rootDir, 'Games'),
    data: path.resolve(rootDir, 'Data'),
    builds: path.resolve(rootDir, 'BUILDS'),
  };
  mkdirSync(dirs.games, { recursive: true });
  mkdirSync(dirs.data, { recursive: true });
  mkdirSync(dirs.builds, { recursive: true });
  return dirs;
}

export function parseSemver(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0] ?? '0.0.0';
  const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

/** Returns > 0 if a > b, < 0 if a < b, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

export function getSafeGameDir(gamesDir: string, gameId: string): string {
  if (!/^[a-z0-9][a-z0-9-_]*$/i.test(gameId)) {
    throw new Error(`Invalid gameId "${gameId}"`);
  }
  const resolved = path.resolve(gamesDir, gameId);
  if (!resolved.startsWith(path.resolve(gamesDir) + path.sep)) {
    throw new Error(`Unsafe game directory path for "${gameId}"`);
  }
  return resolved;
}

export function inspectInstalledGame(
  gamesDir: string,
  game: GameManifestEntry,
  remote?: RemoteUpdateManifest | null,
  isPlaying = false
): DesktopGameState {
  const installDir = getSafeGameDir(gamesDir, game.id);
  const indexFile = path.join(installDir, 'index.html');
  const metaFile = path.join(installDir, '.launcher-build.json');

  const installed = existsSync(indexFile);
  let meta: Partial<SyncedBuildMetadata> | null = null;
  if (installed && existsSync(metaFile)) {
    try {
      meta = JSON.parse(readFileSync(metaFile, 'utf8')) as Partial<SyncedBuildMetadata>;
    } catch {
      meta = null;
    }
  }

  const installedVersion = installed ? (meta?.version ?? game.version) : null;
  const latestVersion = remote?.version ?? null;
  const updateAvailable = Boolean(
    installed &&
      installedVersion &&
      latestVersion &&
      compareSemver(latestVersion, installedVersion) > 0
  );

  return {
    gameId: game.id,
    installed,
    installedVersion,
    installedBranch: meta?.branch ?? (installed ? game.repository.branch : null),
    installedCommit: meta?.commit ?? null,
    installedAt: meta?.builtAt ?? null,
    installDir,
    latestVersion,
    updateAvailable,
    updateNotes: remote?.notes ?? [],
    downloadUrl: remote?.download ?? null,
    downloadSize: remote?.size ?? null,
    isPlaying,
  };
}

export async function fetchJsonWithRedirects<T>(
  url: string,
  maxRedirects = 5,
  timeoutMs = 8000
): Promise<T | null> {
  return new Promise((resolve) => {
    const requestUrl = (currentUrl: string, remaining: number): void => {
      const client = currentUrl.startsWith('https:') ? https : http;
      const req = client.get(
        currentUrl,
        {
          headers: {
            'User-Agent': 'KrakenLauncher/0.2.0',
            Accept: 'application/json',
          },
          timeout: timeoutMs,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && remaining > 0) {
            res.resume();
            const next = new URL(res.headers.location, currentUrl).toString();
            requestUrl(next, remaining - 1);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
            } catch {
              resolve(null);
            }
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
    };

    requestUrl(url, maxRedirects);
  });
}

export async function fetchRepoUpdateManifest(
  owner: string,
  repo: string
): Promise<RemoteUpdateManifest | null> {
  const url = `https://github.com/${owner}/${repo}/releases/latest/download/update.json`;
  const manifest = await fetchJsonWithRedirects<RemoteUpdateManifest>(url);
  if (!manifest || typeof manifest.version !== 'string') {
    return null;
  }
  return manifest;
}

export async function downloadFileWithProgress(
  url: string,
  destPath: string,
  gameId: string,
  onProgress: (event: DownloadProgressEvent) => void,
  maxRedirects = 6
): Promise<void> {
  mkdirSync(path.dirname(destPath), { recursive: true });

  return new Promise((resolve, reject) => {
    const startDownload = (currentUrl: string, remaining: number): void => {
      const client = currentUrl.startsWith('https:') ? https : http;
      const req = client.get(
        currentUrl,
        {
          headers: {
            'User-Agent': 'KrakenLauncher/0.2.0',
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && remaining > 0) {
            res.resume();
            const next = new URL(res.headers.location, currentUrl).toString();
            startDownload(next, remaining - 1);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new Error(`Download failed with HTTP ${status}`));
            return;
          }

          const totalBytes = Number.parseInt(res.headers['content-length'] ?? '0', 10) || 0;
          let downloadedBytes = 0;
          const startedAt = Date.now();
          let lastEmit = 0;

          const out = createWriteStream(destPath);
          res.on('data', (chunk: Buffer) => {
            downloadedBytes += chunk.length;
            const now = Date.now();
            if (now - lastEmit >= 120 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
              lastEmit = now;
              const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
              const percent =
                totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 50;
              onProgress({
                gameId,
                phase: 'downloading',
                percent,
                downloadedBytes,
                totalBytes,
                bytesPerSecond: Math.round(downloadedBytes / elapsedSec),
              });
            }
          });

          res.pipe(out);
          out.on('finish', () => {
            out.close(() => resolve());
          });
          out.on('error', (err) => {
            rmSync(destPath, { force: true });
            reject(err);
          });
        }
      );

      req.on('error', (err) => {
        rmSync(destPath, { force: true });
        reject(err);
      });
    };

    startDownload(url, maxRedirects);
  });
}

export function extractGameArchive(
  zipPath: string,
  gamesDir: string,
  game: GameManifestEntry,
  version: string,
  source = 'github-release'
): void {
  const targetDir = getSafeGameDir(gamesDir, game.id);
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();

  // Detect whether the portable ZIP nests game files inside a top-level "Game/" directory
  const hasGamePrefix = entries.some((entry) => entry.entryName === 'Game/index.html');
  const tempExtractDir = `${targetDir}.__staging_${Date.now()}`;

  rmSync(tempExtractDir, { recursive: true, force: true });
  mkdirSync(tempExtractDir, { recursive: true });

  try {
    for (const entry of entries) {
      let relName = entry.entryName.replace(/\\/g, '/');
      if (hasGamePrefix) {
        if (!relName.startsWith('Game/')) {
          continue;
        }
        relName = relName.slice('Game/'.length);
      }
      if (!relName || relName.endsWith('/')) {
        continue;
      }

      const normalized = path.posix.normalize(relName).replace(/^(\.\.\/)+/, '');
      const destFile = path.resolve(tempExtractDir, normalized);
      if (!destFile.startsWith(path.resolve(tempExtractDir) + path.sep)) {
        continue;
      }
      mkdirSync(path.dirname(destFile), { recursive: true });
      writeFileSync(destFile, entry.getData());
    }

    if (!existsSync(path.join(tempExtractDir, 'index.html'))) {
      throw new Error(`Archive for "${game.title}" does not contain index.html`);
    }

    const metadata: SyncedBuildMetadata = {
      gameId: game.id,
      version,
      branch: game.repository.branch,
      commit: 'release',
      source,
      builtAt: new Date().toISOString(),
    };
    writeFileSync(
      path.join(tempExtractDir, '.launcher-build.json'),
      `${JSON.stringify(metadata, null, 2)}\n`,
      'utf8'
    );

    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(path.dirname(targetDir), { recursive: true });
    moveDirSync(tempExtractDir, targetDir);
  } catch (err) {
    rmSync(tempExtractDir, { recursive: true, force: true });
    throw err;
  }
}

function moveDirSync(fromDir: string, toDir: string): void {
  try {
    renameSync(fromDir, toDir);
  } catch {
    cpSync(fromDir, toDir, { recursive: true });
    rmSync(fromDir, { recursive: true, force: true });
  }
}

export function uninstallGameDir(gamesDir: string, gameId: string): void {
  const targetDir = getSafeGameDir(gamesDir, gameId);
  rmSync(targetDir, { recursive: true, force: true });
}
