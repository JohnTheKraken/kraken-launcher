import { describe, expect, it } from 'vitest';
import {
  clearAllPlayStats,
  createDefaultSettings,
  loadAllPlayStats,
  loadLauncherSettings,
  recordGameSession,
  saveLauncherSettings,
  type StorageLike,
} from './launcherStore';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('launcherStore', () => {
  it('persists and sanitizes launcher settings', () => {
    const store = createMemoryStorage();
    expect(loadLauncherSettings(store)).toEqual(createDefaultSettings());

    const custom = {
      defaultSourceMode: 'dev' as const,
      autoFullscreen: true,
      showStageBarHint: false,
      perGameOverrides: {
        'project-black': {
          sourceMode: 'custom' as const,
          customUrl: 'http://localhost:5173',
        },
      },
    };
    saveLauncherSettings(custom, store);
    expect(loadLauncherSettings(store)).toEqual(custom);
  });

  it('falls back to defaults on corrupted storage JSON', () => {
    const store = createMemoryStorage();
    store.setItem('kraken-launcher:settings:v1', '{not-valid-json');
    expect(loadLauncherSettings(store)).toEqual(createDefaultSettings());
  });

  it('accumulates playtime sessions and clears cleanly', () => {
    const store = createMemoryStorage();
    recordGameSession('project-black', 120, '2026-12-28T10:00:00.000Z', store);
    const updated = recordGameSession('project-black', 245, '2026-12-28T12:30:00.000Z', store);

    expect(updated['project-black']).toEqual({
      totalSeconds: 365,
      sessions: 2,
      lastPlayedAt: '2026-12-28T12:30:00.000Z',
    });

    clearAllPlayStats(store);
    expect(loadAllPlayStats(store)).toEqual({});
  });
});
