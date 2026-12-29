import type {
  GameManifestEntry,
  GameRuntimeStatus,
  SyncedBuildMetadata,
} from '../types/launcher';

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

function isValidBuildMetadata(value: unknown): value is SyncedBuildMetadata {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.gameId === 'string' &&
    typeof candidate.version === 'string' &&
    typeof candidate.branch === 'string' &&
    typeof candidate.commit === 'string' &&
    typeof candidate.builtAt === 'string'
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchFn: FetchLike
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function probeBundledBuild(
  game: GameManifestEntry,
  fetchFn: FetchLike
): Promise<{ available: boolean; metadata: SyncedBuildMetadata | null }> {
  let metadata: SyncedBuildMetadata | null = null;

  try {
    const metaRes = await fetchWithTimeout(
      `${game.launch.buildMetadataPath}?t=${Date.now()}`,
      { cache: 'no-store' },
      2500,
      fetchFn
    );
    if (metaRes.ok) {
      const contentType = metaRes.headers.get('content-type') ?? '';
      if (contentType.includes('application/json') || contentType === '') {
        const parsed: unknown = await metaRes.json();
        if (isValidBuildMetadata(parsed) && parsed.gameId === game.id) {
          metadata = parsed;
        }
      }
    }
  } catch {
    metadata = null;
  }

  try {
    const htmlRes = await fetchWithTimeout(
      `${game.launch.bundledPath}?t=${Date.now()}`,
      { cache: 'no-store' },
      2500,
      fetchFn
    );
    if (!htmlRes.ok) {
      return { available: false, metadata: null };
    }
    // Guard against Vite SPA fallback returning the launcher's own index.html
    const htmlText = await htmlRes.text();
    const isLauncherFallback = htmlText.includes('KRAKEN // Game Launcher');
    if (isLauncherFallback) {
      return { available: false, metadata: null };
    }
    return { available: true, metadata };
  } catch {
    return { available: false, metadata: null };
  }
}

async function probeDevServer(game: GameManifestEntry, fetchFn: FetchLike): Promise<boolean> {
  const devUrl = game.launch.devUrl;
  if (!devUrl) {
    return false;
  }

  // Only probe localhost dev URLs when running on localhost/loopback to avoid mixed-content noise
  try {
    const parsedDev = new URL(devUrl);
    if (typeof window !== 'undefined' && window.location) {
      const pageHost = window.location.hostname;
      const isLocalPage =
        pageHost === 'localhost' || pageHost === '127.0.0.1' || pageHost === '::1';
      const isLocalTarget =
        parsedDev.hostname === 'localhost' || parsedDev.hostname === '127.0.0.1';
      if (isLocalTarget && !isLocalPage) {
        return false;
      }
    }
  } catch {
    return false;
  }

  try {
    // Use no-cors so a running Vite dev server on another port resolves without CORS rejection
    await fetchWithTimeout(devUrl, { mode: 'no-cors', cache: 'no-store' }, 900, fetchFn);
    return true;
  } catch {
    return false;
  }
}

export interface ProbeRuntimeOptions {
  checkDevServer?: boolean;
}

export async function probeGameRuntime(
  game: GameManifestEntry,
  fetchFn: FetchLike = fetch,
  options: ProbeRuntimeOptions = {}
): Promise<GameRuntimeStatus> {
  const bundled = await probeBundledBuild(game, fetchFn);
  const shouldProbeDev = Boolean(options.checkDevServer) || !bundled.available;
  const devReachable = shouldProbeDev ? await probeDevServer(game, fetchFn) : false;

  return {
    gameId: game.id,
    bundledAvailable: bundled.available,
    buildMetadata: bundled.metadata,
    devReachable,
    checkedAt: new Date().toISOString(),
  };
}
