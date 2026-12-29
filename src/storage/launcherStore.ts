import type {
  GamePlayStats,
  GameUserOverride,
  LauncherSettings,
} from '../types/launcher';

const SETTINGS_KEY = 'kraken-launcher:settings:v1';
const STATS_KEY = 'kraken-launcher:stats:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createDefaultSettings(): LauncherSettings {
  return {
    defaultSourceMode: 'auto',
    autoFullscreen: false,
    showStageBarHint: true,
    perGameOverrides: {},
  };
}

export function createEmptyPlayStats(): GamePlayStats {
  return {
    totalSeconds: 0,
    sessions: 0,
    lastPlayedAt: null,
  };
}

function getSafeStorage(storage?: StorageLike): StorageLike | null {
  if (storage) {
    return storage;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadLauncherSettings(storage?: StorageLike): LauncherSettings {
  const store = getSafeStorage(storage);
  const defaults = createDefaultSettings();
  if (!store) {
    return defaults;
  }

  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<LauncherSettings>;
    const validModes = new Set(['auto', 'bundled', 'dev']);
    const defaultSourceMode =
      parsed.defaultSourceMode && validModes.has(parsed.defaultSourceMode)
        ? parsed.defaultSourceMode
        : defaults.defaultSourceMode;

    const sanitizedOverrides: Record<string, GameUserOverride> = {};
    if (parsed.perGameOverrides && typeof parsed.perGameOverrides === 'object') {
      const validPerGameModes = new Set(['auto', 'bundled', 'dev', 'custom']);
      for (const [gameId, entry] of Object.entries(parsed.perGameOverrides)) {
        if (entry && typeof entry === 'object') {
          const sourceMode = validPerGameModes.has(entry.sourceMode) ? entry.sourceMode : 'auto';
          const customUrl = typeof entry.customUrl === 'string' ? entry.customUrl : '';
          sanitizedOverrides[gameId] = { sourceMode, customUrl };
        }
      }
    }

    return {
      defaultSourceMode,
      autoFullscreen:
        typeof parsed.autoFullscreen === 'boolean'
          ? parsed.autoFullscreen
          : defaults.autoFullscreen,
      showStageBarHint:
        typeof parsed.showStageBarHint === 'boolean'
          ? parsed.showStageBarHint
          : defaults.showStageBarHint,
      perGameOverrides: sanitizedOverrides,
    };
  } catch {
    return defaults;
  }
}

export function saveLauncherSettings(settings: LauncherSettings, storage?: StorageLike): void {
  const store = getSafeStorage(storage);
  if (!store) {
    return;
  }
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota or private-browsing errors
  }
}

export function loadAllPlayStats(storage?: StorageLike): Record<string, GamePlayStats> {
  const store = getSafeStorage(storage);
  if (!store) {
    return {};
  }

  try {
    const raw = store.getItem(STATS_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, Partial<GamePlayStats>>;
    const result: Record<string, GamePlayStats> = {};
    for (const [gameId, entry] of Object.entries(parsed)) {
      if (entry && typeof entry === 'object') {
        result[gameId] = {
          totalSeconds:
            typeof entry.totalSeconds === 'number' && Number.isFinite(entry.totalSeconds)
              ? Math.max(0, Math.floor(entry.totalSeconds))
              : 0,
          sessions:
            typeof entry.sessions === 'number' && Number.isFinite(entry.sessions)
              ? Math.max(0, Math.floor(entry.sessions))
              : 0,
          lastPlayedAt: typeof entry.lastPlayedAt === 'string' ? entry.lastPlayedAt : null,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordGameSession(
  gameId: string,
  durationSeconds: number,
  playedAtIso: string = new Date().toISOString(),
  storage?: StorageLike
): Record<string, GamePlayStats> {
  const all = loadAllPlayStats(storage);
  const current = all[gameId] ?? createEmptyPlayStats();
  const safeDuration = Math.max(0, Math.floor(durationSeconds));

  const next: Record<string, GamePlayStats> = {
    ...all,
    [gameId]: {
      totalSeconds: current.totalSeconds + safeDuration,
      sessions: current.sessions + 1,
      lastPlayedAt: playedAtIso,
    },
  };

  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(STATS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  }
  return next;
}

export function clearAllPlayStats(storage?: StorageLike): void {
  const store = getSafeStorage(storage);
  if (!store) {
    return;
  }
  try {
    store.removeItem(STATS_KEY);
  } catch {
    // Ignore storage errors
  }
}
