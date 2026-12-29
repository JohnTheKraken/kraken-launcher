import rawManifest from '../../games.manifest.json';
import type {
  GameManifestEntry,
  GameRuntimeStatus,
  LauncherManifest,
  LauncherSettings,
  LaunchSourceMode,
  ResolvedLaunchTarget,
} from '../types/launcher';

export const LAUNCHER_MANIFEST: LauncherManifest = rawManifest as LauncherManifest;

export function getGames(manifest: LauncherManifest = LAUNCHER_MANIFEST): GameManifestEntry[] {
  return manifest.games;
}

export function getGameById(
  id: string,
  manifest: LauncherManifest = LAUNCHER_MANIFEST
): GameManifestEntry | undefined {
  return manifest.games.find((game) => game.id === id);
}

export function filterGames(games: GameManifestEntry[], query: string): GameManifestEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return games;
  }

  return games.filter((game) => {
    const searchable = [
      game.title,
      game.subtitle,
      game.tagline,
      game.engine,
      game.stage,
      ...game.genres,
      `${game.repository.owner}/${game.repository.repo}`,
    ]
      .join(' ')
      .toLowerCase();

    return searchable.includes(normalized);
  });
}

export function getEffectiveSourceMode(
  gameId: string,
  settings: LauncherSettings
): LaunchSourceMode {
  const override = settings.perGameOverrides[gameId];
  if (override) {
    return override.sourceMode;
  }
  return settings.defaultSourceMode;
}

export function isValidCustomUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('./') || trimmed.startsWith('/')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function resolveLaunchTarget(
  game: GameManifestEntry,
  status: GameRuntimeStatus | undefined,
  settings: LauncherSettings
): ResolvedLaunchTarget {
  const override = settings.perGameOverrides[game.id];
  const mode = getEffectiveSourceMode(game.id, settings);

  if (mode === 'custom') {
    const customUrl = override?.customUrl.trim() ?? '';
    if (isValidCustomUrl(customUrl)) {
      return {
        url: customUrl,
        sourceLabel: 'Custom URL',
        mode: 'custom',
        ready: true,
      };
    }
    return {
      url: customUrl,
      sourceLabel: 'Custom URL',
      mode: 'custom',
      ready: false,
      reason: 'Enter a valid http(s):// or relative URL in Launch Settings.',
    };
  }

  if (mode === 'dev') {
    const devReachable = status?.devReachable ?? false;
    return {
      url: game.launch.devUrl,
      sourceLabel: `Dev Server (${game.launch.devUrl})`,
      mode: 'dev',
      ready: devReachable,
      reason: devReachable
        ? undefined
        : `Dev server not responding at ${game.launch.devUrl}. Start ${game.repository.repo} with "npm run dev" or switch to Bundled Build.`,
    };
  }

  if (mode === 'bundled') {
    const bundledAvailable = status?.bundledAvailable ?? false;
    return {
      url: game.launch.bundledPath,
      sourceLabel: 'Bundled Build',
      mode: 'bundled',
      ready: bundledAvailable,
      reason: bundledAvailable
        ? undefined
        : `Local build not synced yet. Run "npm run sync:games" inside kraken-launcher to bundle ${game.title}.`,
    };
  }

  // 'auto' mode: prefer synced bundled build, then fall back to live dev server
  if (status?.bundledAvailable) {
    return {
      url: game.launch.bundledPath,
      sourceLabel: 'Bundled Build',
      mode: 'bundled',
      ready: true,
    };
  }

  if (status?.devReachable) {
    return {
      url: game.launch.devUrl,
      sourceLabel: `Dev Server (${game.launch.devUrl})`,
      mode: 'dev',
      ready: true,
    };
  }

  return {
    url: game.launch.bundledPath,
    sourceLabel: 'Not Synced',
    mode: 'bundled',
    ready: false,
    reason: `Run "npm run sync:games" to bundle ${game.title}, or start its dev server at ${game.launch.devUrl}.`,
  };
}

export function formatPlaytime(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  if (safeSeconds < 60) {
    return safeSeconds === 0 ? 'Unplayed' : '< 1m';
  }
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  if (hours === 0) {
    return `${minutes}m`;
  }
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

export function formatSessionClock(elapsedSeconds: number): string {
  const safe = Math.max(0, Math.floor(elapsedSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
