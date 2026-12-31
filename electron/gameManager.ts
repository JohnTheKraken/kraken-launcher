import AdmZip from 'adm-zip';
import { spawn } from 'node:child_process';
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type { DesktopGameState, DownloadProgressEvent } from '../src/types/desktop';
import type {
  GameManifestEntry,
  LauncherManifest,
  SyncedBuildMetadata,
} from '../src/types/launcher';

export interface RemoteUpdateManifest {
  format?: number;
  id?: string;
  name?: string;
  version: string;
  runtime?: 'web' | 'native';
  entry?: string;
  engine?: string;
  date?: string;
  size?: number;
  notes?: string[];
  download?: string;
  hash?: string;
}

export interface InstalledGameEntry {
  runtime: 'web' | 'native';
  entryFile: string;
  entryRelPath: string;
}

const IGNORED_HELPER_EXE = /^(unins\d*|unitycrashhandler.*|crashreport.*|vc_redist.*|dxsetup.*|.*console.*)\.exe$/i;

function pickPreferredExe(dir: string, gameId?: string): string | null {
  if (!existsSync(dir)) {
    return null;
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  const topExes = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'))
    .map((e) => e.name)
    .filter((name) => !IGNORED_HELPER_EXE.test(name));

  if (topExes.length > 0) {
    if (gameId) {
      const normalizedId = gameId.toLowerCase().replace(/[^a-z0-9]/g, '');
      const match = topExes.find(
        (name) => name.replace(/\.exe$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedId
      );
      if (match) {
        return match;
      }
    }
    return topExes.sort()[0] ?? null;
  }

  // Fallback: check 1 directory level deep (e.g. Game/Crawl.exe or bin/Game.exe)
  for (const sub of entries) {
    if (!sub.isDirectory()) {
      continue;
    }
    const subDir = path.join(dir, sub.name);
    const subExes = readdirSync(subDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'))
      .map((e) => e.name)
      .filter((name) => !IGNORED_HELPER_EXE.test(name));
    if (subExes.length > 0) {
      return path.posix.join(sub.name, subExes.sort()[0]!);
    }
  }

  return null;
}

export function findInstalledGameEntry(
  installDir: string,
  preferredEntry?: string | null,
  gameId?: string
): InstalledGameEntry | null {
  if (!existsSync(installDir)) {
    return null;
  }

  // 1. Respect explicit preferred executable/entry when present inside installDir
  if (preferredEntry && preferredEntry.trim() !== '') {
    const cleanRel = preferredEntry.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    const candidate = path.resolve(installDir, cleanRel);
    if (
      candidate.startsWith(path.resolve(installDir) + path.sep) &&
      existsSync(candidate)
    ) {
      const isExe = cleanRel.toLowerCase().endsWith('.exe');
      return {
        runtime: isExe ? 'native' : 'web',
        entryFile: candidate,
        entryRelPath: cleanRel,
      };
    }
  }

  // 2. Web build (index.html)
  const indexFile = path.join(installDir, 'index.html');
  if (existsSync(indexFile)) {
    return {
      runtime: 'web',
      entryFile: indexFile,
      entryRelPath: 'index.html',
    };
  }

  // 3. Native Windows executable (*.exe)
  const detectedExe = pickPreferredExe(installDir, gameId);
  if (detectedExe) {
    return {
      runtime: 'native',
      entryFile: path.resolve(installDir, detectedExe),
      entryRelPath: detectedExe,
    };
  }

  return null;
}

export interface PortableDirs {
  root: string;
  games: string;
  data: string;
  builds: string;
}

export interface StagedLauncherUpdate {
  version: string;
  stageDir: string;
  scriptPath: string;
  zipPath: string;
  stagedAt: string;
}

interface GitHubRepoSummary {
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  default_branch: string;
  fork: boolean;
  archived: boolean;
  private: boolean;
  topics?: string[];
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
  const metaFile = path.join(installDir, '.launcher-build.json');

  let meta: Partial<SyncedBuildMetadata> | null = null;
  if (existsSync(metaFile)) {
    try {
      meta = JSON.parse(readFileSync(metaFile, 'utf8').replace(/^\uFEFF/, '')) as Partial<
        SyncedBuildMetadata
      >;
    } catch {
      meta = null;
    }
  }

  const preferredEntry = meta?.executable ?? remote?.entry ?? game.launch.executable ?? null;
  const entry = findInstalledGameEntry(installDir, preferredEntry, game.id);
  const installed = entry !== null;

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
    releaseAvailable: Boolean(remote?.download),
    updateNotes: remote?.notes ?? [],
    downloadUrl: remote?.download ?? null,
    downloadSize: remote?.size ?? null,
    isPlaying,
  };
}

export function seedBundledGames(bundledGamesDir: string, targetGamesDir: string): string[] {
  if (!existsSync(bundledGamesDir)) {
    return [];
  }
  mkdirSync(targetGamesDir, { recursive: true });
  const seeded: string[] = [];

  for (const entry of readdirSync(bundledGamesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const gameId = entry.name;
    const srcDir = path.join(bundledGamesDir, gameId);
    if (!findInstalledGameEntry(srcDir, null, gameId)) {
      continue;
    }
    const destDir = getSafeGameDir(targetGamesDir, gameId);

    let shouldCopy = !findInstalledGameEntry(destDir, null, gameId);
    if (!shouldCopy) {
      try {
        const srcMeta = JSON.parse(
          readFileSync(path.join(srcDir, '.launcher-build.json'), 'utf8').replace(/^\uFEFF/, '')
        ) as Partial<SyncedBuildMetadata>;
        const destMeta = JSON.parse(
          readFileSync(path.join(destDir, '.launcher-build.json'), 'utf8').replace(/^\uFEFF/, '')
        ) as Partial<SyncedBuildMetadata>;
        if (
          srcMeta.version &&
          destMeta.version &&
          compareSemver(srcMeta.version, destMeta.version) > 0
        ) {
          shouldCopy = true;
        }
      } catch {
        shouldCopy = false;
      }
    }

    if (shouldCopy) {
      rmSync(destDir, { recursive: true, force: true });
      cpSync(srcDir, destDir, { recursive: true });
      seeded.push(gameId);
    }
  }

  return seeded;
}

export async function fetchJsonWithRedirects<T>(
  url: string,
  maxRedirects = 5,
  timeoutMs = 10000
): Promise<T | null> {
  return new Promise((resolve) => {
    const requestUrl = (currentUrl: string, remaining: number): void => {
      const client = currentUrl.startsWith('https:') ? https : http;
      const req = client.get(
        currentUrl,
        {
          headers: {
            'User-Agent': 'KrakenLauncher/1.0.0',
            Accept: 'application/vnd.github+json, application/json',
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache',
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
              const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
              resolve(JSON.parse(text) as T);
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

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  assets?: Array<{
    name: string;
    size: number;
    browser_download_url: string;
  }>;
}

/**
 * Resolves the latest downloadable release for a game repository:
 *  1. Prefers the studio `update.json` manifest on `/releases/latest/download/update.json`.
 *  2. Falls back to GitHub's `/releases/latest` API and grabs the first `.zip` asset so
 *     games work even if they didn't publish `update.json`.
 */
export async function fetchRepoUpdateManifest(
  owner: string,
  repo: string
): Promise<RemoteUpdateManifest | null> {
  const url = `https://github.com/${owner}/${repo}/releases/latest/download/update.json?t=${Date.now()}`;
  const manifest = await fetchJsonWithRedirects<RemoteUpdateManifest>(url);
  if (manifest && typeof manifest.version === 'string' && manifest.download) {
    return manifest;
  }

  const release = await fetchJsonWithRedirects<GitHubLatestReleaseResponse>(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`
  );
  if (!release || !Array.isArray(release.assets)) {
    return manifest && typeof manifest.version === 'string' ? manifest : null;
  }

  const zipAsset = release.assets.find((a) => a.name.toLowerCase().endsWith('.zip'));
  if (!zipAsset) {
    return null;
  }

  const version = (release.tag_name ?? '0.1.0').replace(/^v/i, '');
  const notes = (release.body ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 4);

  return {
    format: 1,
    id: repo.toLowerCase(),
    name: release.name?.replace(/\s+v?\d+\.\d+\.\d+.*$/i, '').trim() || titleCaseFromRepo(repo),
    version,
    date: release.published_at ?? new Date().toISOString(),
    size: zipAsset.size,
    notes,
    download: zipAsset.browser_download_url,
  };
}

/**
 * Fetches games.manifest.json from GitHub Contents API first (zero CDN cache delay)
 * and falls back to raw.githubusercontent.com if the API is rate-limited.
 */
export async function fetchRemoteCatalogManifest(
  owner = 'JohnTheKraken',
  repo = 'kraken-launcher',
  branch = 'main'
): Promise<LauncherManifest | null> {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/games.manifest.json?ref=${encodeURIComponent(branch)}`;
  const apiPayload = await fetchJsonWithRedirects<{ content?: string; encoding?: string }>(apiUrl);
  if (apiPayload?.content && apiPayload.encoding === 'base64') {
    try {
      const decoded = Buffer.from(apiPayload.content, 'base64')
        .toString('utf8')
        .replace(/^\uFEFF/, '');
      const parsed = JSON.parse(decoded) as LauncherManifest;
      if (parsed && Array.isArray(parsed.games) && parsed.games.length > 0) {
        return parsed;
      }
    } catch {
      // Fall through to raw URL fallback
    }
  }

  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/games.manifest.json?t=${Date.now()}`;
  const remote = await fetchJsonWithRedirects<LauncherManifest>(rawUrl);
  if (!remote || !Array.isArray(remote.games) || remote.games.length === 0) {
    return null;
  }
  return remote;
}

function titleCaseFromRepo(repoName: string): string {
  return repoName
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function buildAutoDiscoveredGameEntry(
  owner: string,
  repo: {
    name: string;
    description: string | null;
    html_url: string;
    default_branch: string;
  },
  update: RemoteUpdateManifest | null,
  fallbackVersion = '0.1.0'
): GameManifestEntry {
  const id = repo.name.toLowerCase();
  const title = update?.name?.trim() || titleCaseFromRepo(repo.name);
  const tagline =
    repo.description?.trim() || `${title} — Kraken Games Studio title.`;
  const version = update?.version || fallbackVersion;
  const heroArt = update
    ? `https://github.com/${owner}/${repo.name}/releases/latest/download/${repo.name}.jpg`
    : './art/kraken-logo.png';

  return {
    id,
    title,
    subtitle: 'Kraken Games Studio',
    tagline,
    description: tagline,
    version,
    stage: update ? 'Release' : 'In Development',
    genres: ['Studio Game'],
    players: 'Single-Player',
    engine: 'Kraken Games Studio',
    repository: {
      owner,
      repo: repo.name,
      branch: repo.default_branch || 'main',
      url: repo.html_url || `https://github.com/${owner}/${repo.name}`,
      localSiblingPath: `../${repo.name}`,
    },
    launch: {
      bundledPath: `./games/${id}/index.html`,
      buildMetadataPath: `./games/${id}/.launcher-build.json`,
      devUrl: 'http://localhost:5173',
      buildCommand: 'npx vite build --base=./',
      distDir: 'dist',
    },
    artwork: {
      hero: heroArt,
      cover: heroArt,
      accentColor: '#e8c547',
    },
    controls: [],
    releaseNotes: [
      {
        version,
        date: update?.date ? update.date.slice(0, 10) : 'Repository Detected',
        headline: update ? `${title} v${version}` : `${title} — Awaiting First GitHub Release`,
        highlights:
          update?.notes && update.notes.length > 0
            ? update.notes
            : update
              ? ['Auto-discovered from Kraken Games Studio GitHub Releases.']
              : [
                  'Automatically discovered from github.com/JohnTheKraken.',
                  'Publish a GitHub Release with a portable ZIP (or push a v* tag) to enable 1-click Install.',
                ],
      },
    ],
  };
}

/**
 * Automatically discovers EVERY public game repository under the studio GitHub account:
 *  - Repos with a published GitHub Release (`update.json` or `.zip` asset) -> 1-click installable
 *  - Newly pushed web game repos with `package.json` (even before their first release!) ->
 *    immediately populated in the launcher library as "In Development" until their first release drops
 */
export async function discoverStudioGames(
  owner: string,
  knownRepoNames: Set<string>,
  launcherRepoName = 'kraken-launcher'
): Promise<GameManifestEntry[]> {
  const repos = await fetchJsonWithRedirects<GitHubRepoSummary[]>(
    `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&sort=updated`
  );
  if (!Array.isArray(repos)) {
    return [];
  }

  const candidates = repos.filter(
    (repo) =>
      !repo.fork &&
      !repo.archived &&
      !repo.private &&
      repo.name.toLowerCase() !== launcherRepoName.toLowerCase() &&
      !knownRepoNames.has(repo.name.toLowerCase())
  );

  const discovered = await Promise.all(
    candidates.map(async (repo): Promise<GameManifestEntry | null> => {
      const branch = repo.default_branch || 'main';
      const update = await fetchRepoUpdateManifest(owner, repo.name);

      let pkgVersion = '0.1.0';
      if (!update) {
        const pkg = await fetchJsonWithRedirects<{ name?: string; version?: string }>(
          `https://raw.githubusercontent.com/${owner}/${repo.name}/${branch}/package.json?t=${Date.now()}`
        );
        if (!pkg || typeof pkg.name !== 'string') {
          return null;
        }
        pkgVersion = pkg.version || '0.1.0';
      }

      // Optional rich studio metadata in repo root (`kraken-game.json`)
      const customMeta = await fetchJsonWithRedirects<Partial<GameManifestEntry>>(
        `https://raw.githubusercontent.com/${owner}/${repo.name}/${branch}/kraken-game.json?t=${Date.now()}`
      );
      const base = buildAutoDiscoveredGameEntry(owner, repo, update, pkgVersion);
      if (!customMeta || typeof customMeta !== 'object') {
        return base;
      }
      return {
        ...base,
        ...customMeta,
        id: base.id,
        repository: { ...base.repository, ...(customMeta.repository ?? {}) },
        launch: { ...base.launch, ...(customMeta.launch ?? {}) },
        artwork: { ...base.artwork, ...(customMeta.artwork ?? {}) },
      };
    })
  );

  return discovered.filter((item): item is GameManifestEntry => item !== null);
}

export function loadCachedCatalog(dataDir: string): LauncherManifest | null {
  const cachePath = path.join(dataDir, 'catalog-cache.json');
  if (!existsSync(cachePath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      readFileSync(cachePath, 'utf8').replace(/^\uFEFF/, '')
    ) as LauncherManifest;
    if (parsed && Array.isArray(parsed.games) && parsed.games.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore corrupt cache
  }
  return null;
}

export function saveCachedCatalog(dataDir: string, manifest: LauncherManifest): void {
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(dataDir, 'catalog-cache.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8'
    );
  } catch {
    // Ignore cache write failures
  }
}

/**
 * Merges a remotely fetched studio manifest and any auto-discovered GitHub studio games
 * with the locally bundled manifest so new Kraken Games Studio titles appear automatically
 * without waiting for a manual launcher reinstall.
 */
export function mergeManifests(
  localManifest: LauncherManifest,
  remoteManifest: LauncherManifest | null,
  distDir?: string,
  discoveredGames: GameManifestEntry[] = []
): LauncherManifest {
  const baseManifest =
    remoteManifest && Array.isArray(remoteManifest.games) && remoteManifest.games.length > 0
      ? remoteManifest
      : localManifest;

  const rawArtBase =
    'https://raw.githubusercontent.com/JohnTheKraken/kraken-launcher/main/public';

  const resolveArtUrl = (artPath: string): string => {
    if (!artPath || artPath.startsWith('http://') || artPath.startsWith('https://')) {
      return artPath;
    }
    const cleanRel = artPath.replace(/^\.\//, '');
    if (distDir && existsSync(path.join(distDir, cleanRel))) {
      return artPath;
    }
    return `${rawArtBase}/${cleanRel}`;
  };

  const mergedGames = baseManifest.games.map((game) => ({
    ...game,
    artwork: {
      ...game.artwork,
      hero: resolveArtUrl(game.artwork.hero),
      cover: resolveArtUrl(game.artwork.cover),
    },
  }));

  const seenIds = new Set(mergedGames.map((g) => g.id.toLowerCase()));
  const seenRepos = new Set(mergedGames.map((g) => g.repository.repo.toLowerCase()));

  // Preserve any locally bundled games not present in remote
  for (const localGame of localManifest.games) {
    if (!seenIds.has(localGame.id.toLowerCase())) {
      mergedGames.push(localGame);
      seenIds.add(localGame.id.toLowerCase());
      seenRepos.add(localGame.repository.repo.toLowerCase());
    }
  }

  // Append newly auto-discovered studio repos that aren't in games.manifest.json yet
  for (const discovered of discoveredGames) {
    if (
      !seenIds.has(discovered.id.toLowerCase()) &&
      !seenRepos.has(discovered.repository.repo.toLowerCase())
    ) {
      mergedGames.push(discovered);
      seenIds.add(discovered.id.toLowerCase());
      seenRepos.add(discovered.repository.repo.toLowerCase());
    }
  }

  return {
    schemaVersion: baseManifest.schemaVersion ?? localManifest.schemaVersion,
    studio: baseManifest.studio ?? localManifest.studio,
    games: mergedGames,
  };
}

export async function downloadFileWithProgress(
  url: string,
  destPath: string,
  gameId: string,
  onProgress: (event: DownloadProgressEvent) => void,
  maxRedirects = 6,
  retries = 1
): Promise<void> {
  mkdirSync(path.dirname(destPath), { recursive: true });

  const attemptOnce = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const startDownload = (currentUrl: string, remaining: number): void => {
        const client = currentUrl.startsWith('https:') ? https : http;
        const req = client.get(
          currentUrl,
          {
            headers: {
              'User-Agent': 'KrakenLauncher/0.5.0',
            },
            timeout: 30000,
          },
          (res) => {
            const status = res.statusCode ?? 0;
            if (
              [301, 302, 303, 307, 308].includes(status) &&
              res.headers.location &&
              remaining > 0
            ) {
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
                  totalBytes > 0
                    ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100))
                    : 50;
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

            res.on('error', (err) => {
              out.destroy();
              rmSync(destPath, { force: true });
              reject(err);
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

        req.on('timeout', () => {
          req.destroy(new Error('Download timed out while waiting for GitHub'));
        });

        req.on('error', (err) => {
          rmSync(destPath, { force: true });
          reject(err);
        });
      };

      startDownload(url, maxRedirects);
    });

  let lastErr: unknown;
  for (let i = 0; i <= retries; i += 1) {
    try {
      await attemptOnce();
      return;
    } catch (err) {
      lastErr = err;
      rmSync(destPath, { force: true });
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function extractGameArchive(
  zipPath: string,
  gamesDir: string,
  game: GameManifestEntry,
  version: string,
  source = 'github-release',
  preferredEntry?: string | null
): void {
  const targetDir = getSafeGameDir(gamesDir, game.id);
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();

  // Detect whether the portable ZIP nests game files inside a top-level "Game/" directory
  const hasGamePrefix = entries.some((entry) => {
    const normalized = entry.entryName.replace(/\\/g, '/');
    return normalized === 'Game/index.html' || /^Game\/[^/]+\.exe$/i.test(normalized);
  });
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

    const detected = findInstalledGameEntry(
      tempExtractDir,
      preferredEntry ?? game.launch.executable ?? null,
      game.id
    );
    if (!detected) {
      throw new Error(
        `Archive for "${game.title}" does not contain index.html or a Windows .exe executable`
      );
    }

    const metadata: SyncedBuildMetadata = {
      gameId: game.id,
      version,
      branch: game.repository.branch,
      commit: 'release',
      source,
      builtAt: new Date().toISOString(),
      runtime: detected.runtime,
      executable: detected.runtime === 'native' ? detected.entryRelPath : undefined,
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

function runSpawnAsync(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    const stderrChunks: Buffer[] = [];
    child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        const msg = Buffer.concat(stderrChunks).toString('utf8').trim();
        reject(new Error(`${command} exited with code ${code}${msg ? `: ${msg}` : ''}`));
      }
    });
  });
}

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

/**
 * Extracts a large launcher ZIP off the main Electron thread on Windows using native
 * tar.exe (fast, low-memory) with PowerShell Expand-Archive fallback, and AdmZip
 * on non-Windows environments.
 */
export async function extractLauncherArchiveAsync(zipPath: string, stageDir: string): Promise<void> {
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });

  if (process.platform === 'win32') {
    try {
      await runSpawnAsync('tar.exe', ['-xf', zipPath, '-C', stageDir]);
      return;
    } catch {
      const psZip = escapePowerShellSingleQuoted(zipPath);
      const psStage = escapePowerShellSingleQuoted(stageDir);
      await runSpawnAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${psZip}' -DestinationPath '${psStage}' -Force`,
      ]);
      return;
    }
  }

  const zip = new AdmZip(zipPath);
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) {
      continue;
    }
    const relName = entry.entryName.replace(/\\/g, '/');
    if (!relName || relName.endsWith('/')) {
      continue;
    }
    const normalized = path.posix.normalize(relName).replace(/^(\.\.\/)+/, '');
    const destFile = path.resolve(stageDir, normalized);
    if (!destFile.startsWith(path.resolve(stageDir) + path.sep)) {
      continue;
    }
    mkdirSync(path.dirname(destFile), { recursive: true });
    writeFileSync(destFile, entry.getData());
  }
}

export function buildWindowsUpdaterScript(
  stageDir: string,
  portableDirs: PortableDirs,
  currentPid: number,
  targetVersion: string
): string {
  const rootNoTrail = portableDirs.root.replace(/[\\/]+$/, '');
  const stageNoTrail = stageDir.replace(/[\\/]+$/, '');
  const logFile = path.join(portableDirs.data, 'updater.log');
  const markerFile = path.join(portableDirs.builds, '_staged_update.json');

  const psRoot = escapePowerShellSingleQuoted(rootNoTrail);
  const psStage = escapePowerShellSingleQuoted(stageNoTrail);
  const psLog = escapePowerShellSingleQuoted(logFile);
  const psMarker = escapePowerShellSingleQuoted(markerFile);
  const psVersion = escapePowerShellSingleQuoted(targetVersion);

  return [
    "$ErrorActionPreference = 'Continue'",
    `$TargetPid = ${currentPid}`,
    `$RootDir = '${psRoot}'`,
    `$StageDir = '${psStage}'`,
    `$LogFile = '${psLog}'`,
    `$MarkerFile = '${psMarker}'`,
    `$TargetVersion = '${psVersion}'`,
    '',
    'function Write-Log([string]$Msg) {',
    '  $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")',
    '  try { Add-Content -LiteralPath $LogFile -Value "[$ts] $Msg" -Encoding UTF8 } catch {}',
    '}',
    '',
    'Write-Log "=== Starting Kraken Launcher self-update to v$TargetVersion (PID $TargetPid) ==="',
    'Write-Log "RootDir: $RootDir"',
    'Write-Log "StageDir: $StageDir"',
    '',
    '# Wait for main process and all KrakenLauncher child processes in this folder to exit',
    '$deadline = (Get-Date).AddSeconds(20)',
    '$killAt = (Get-Date).AddSeconds(8)',
    'while ((Get-Date) -lt $deadline) {',
    '  $alive = @()',
    '  try {',
    '    $mainProc = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue',
    '    if ($mainProc) { $alive += $mainProc }',
    '  } catch {}',
    '  try {',
    '    $siblings = Get-Process -Name "KrakenLauncher" -ErrorAction SilentlyContinue | Where-Object {',
    '      try { $_.Path -and $_.Path.StartsWith($RootDir, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }',
    '    }',
    '    if ($siblings) { $alive += $siblings }',
    '  } catch {}',
    '  $alive = $alive | Sort-Object Id -Unique',
    '  if (-not $alive -or $alive.Count -eq 0) { break }',
    '  if ((Get-Date) -gt $killAt) {',
    '    Write-Log "Stopping lingering KrakenLauncher helper processes: $(($alive | ForEach-Object Id) -join \", \")"',
    '    foreach ($p in $alive) { try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {} }',
    '  }',
    '  Start-Sleep -Milliseconds 350',
    '}',
    'Start-Sleep -Milliseconds 600',
    '',
    '# 1. Overlay launcher binaries while preserving Data/, BUILDS/, and Games/',
    'Write-Log "Running robocopy for launcher binaries..."',
    '& robocopy $StageDir $RootDir /E /R:12 /W:1 /NFL /NDL /NJH /NJS /XD Data BUILDS Games | Out-Null',
    '$rc = $LASTEXITCODE',
    'Write-Log "Launcher robocopy exit code: $rc"',
    'if ($rc -ge 8) {',
    '  Write-Log "ERROR: robocopy failed with code $rc. Retrying once after 2s..."',
    '  Start-Sleep -Seconds 2',
    '  & robocopy $StageDir $RootDir /E /R:10 /W:1 /NFL /NDL /NJH /NJS /XD Data BUILDS Games | Out-Null',
    '  $rc = $LASTEXITCODE',
    '  Write-Log "Retry robocopy exit code: $rc"',
    '}',
    '',
    '# 2. Install any newly bundled games without downgrading existing user-updated games',
    '$stagedGames = Join-Path $StageDir "Games"',
    '$destGames = Join-Path $RootDir "Games"',
    'if (Test-Path -LiteralPath $stagedGames) {',
    '  New-Item -ItemType Directory -Force -Path $destGames | Out-Null',
    '  Get-ChildItem -LiteralPath $stagedGames -Directory | ForEach-Object {',
    '    $gId = $_.Name',
    '    $destGameDir = Join-Path $destGames $gId',
    '    $destIndex = Join-Path $destGameDir "index.html"',
    '    $destHasExe = (Test-Path -LiteralPath $destGameDir) -and (@(Get-ChildItem -LiteralPath $destGameDir -Filter "*.exe" -File -ErrorAction SilentlyContinue).Count -gt 0)',
    '    if ((-not (Test-Path -LiteralPath $destIndex)) -and (-not $destHasExe)) {',
    '      Write-Log "Installing newly bundled game: $gId"',
    '      & robocopy $_.FullName $destGameDir /E /R:6 /W:1 /NFL /NDL /NJH /NJS | Out-Null',
    '    } else {',
    '      Write-Log "Preserving existing installed game: $gId"',
    '    }',
    '  }',
    '}',
    '',
    '# Clean up marker & staging directory before relaunch',
    'try { if (Test-Path -LiteralPath $MarkerFile) { Remove-Item -LiteralPath $MarkerFile -Force -ErrorAction SilentlyContinue } } catch {}',
    'try { if (Test-Path -LiteralPath $StageDir) { Remove-Item -LiteralPath $StageDir -Recurse -Force -ErrorAction SilentlyContinue } } catch {}',
    '',
    '$exePath = Join-Path $RootDir "KrakenLauncher.exe"',
    'Write-Log "Relaunching $exePath"',
    'if (Test-Path -LiteralPath $exePath) {',
    '  Start-Process -FilePath $exePath -WorkingDirectory $RootDir',
    '} else {',
    '  Write-Log "ERROR: KrakenLauncher.exe not found at $exePath"',
    '}',
    'Write-Log "=== Self-update script complete ==="',
    '',
  ].join('\r\n');
}

export function getStagedMarkerPath(portableDirs: PortableDirs): string {
  return path.join(portableDirs.builds, '_staged_update.json');
}

export function loadStagedLauncherUpdate(portableDirs: PortableDirs): StagedLauncherUpdate | null {
  const markerPath = getStagedMarkerPath(portableDirs);
  if (!existsSync(markerPath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      readFileSync(markerPath, 'utf8').replace(/^\uFEFF/, '')
    ) as StagedLauncherUpdate;
    if (
      parsed &&
      typeof parsed.version === 'string' &&
      typeof parsed.stageDir === 'string' &&
      typeof parsed.scriptPath === 'string' &&
      existsSync(path.join(parsed.stageDir, 'KrakenLauncher.exe')) &&
      existsSync(parsed.scriptPath)
    ) {
      return parsed;
    }
  } catch {
    // Ignore invalid marker
  }
  return null;
}

/**
 * Extracts a downloaded Kraken Launcher release ZIP asynchronously into BUILDS/_launcher_update
 * and writes a PowerShell handoff script (apply-launcher-update.ps1) that handles spaces in paths,
 * waits for all KrakenLauncher processes to exit, overlays binaries safely while preserving
 * Data/, BUILDS/, and existing updated Games/, logs to Data/updater.log, and relaunches.
 */
export async function stageLauncherSelfUpdate(
  zipPath: string,
  portableDirs: PortableDirs,
  currentPid: number,
  targetVersion = 'latest'
): Promise<StagedLauncherUpdate> {
  const stageDir = path.join(portableDirs.builds, '_launcher_update');
  await extractLauncherArchiveAsync(zipPath, stageDir);

  if (!existsSync(path.join(stageDir, 'KrakenLauncher.exe'))) {
    rmSync(stageDir, { recursive: true, force: true });
    throw new Error('Downloaded launcher archive does not contain KrakenLauncher.exe');
  }

  const scriptPath = path.join(portableDirs.builds, 'apply-launcher-update.ps1');
  const scriptContent = buildWindowsUpdaterScript(stageDir, portableDirs, currentPid, targetVersion);
  writeFileSync(scriptPath, scriptContent, 'utf8');

  const staged: StagedLauncherUpdate = {
    version: targetVersion,
    stageDir,
    scriptPath,
    zipPath,
    stagedAt: new Date().toISOString(),
  };
  writeFileSync(getStagedMarkerPath(portableDirs), `${JSON.stringify(staged, null, 2)}\n`, 'utf8');
  return staged;
}
