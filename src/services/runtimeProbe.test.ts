import { describe, expect, it } from 'vitest';
import { getGameById } from '../registry/catalog';
import { probeGameRuntime, type FetchLike } from './runtimeProbe';

describe('runtimeProbe', () => {
  it('detects synced bundled builds and parses build metadata', async () => {
    const game = getGameById('project-black')!;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes('.launcher-build.json')) {
        return new Response(
          JSON.stringify({
            gameId: 'project-black',
            version: '0.1.0',
            branch: 'feat/testing-room-arpg',
            commit: 'abc1234',
            source: 'local-sibling',
            builtAt: '2026-12-28T17:00:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('games/project-black/index.html')) {
        return new Response('<!doctype html><title>PROJECT BLACK</title>', { status: 200 });
      }
      throw new Error('dev server offline');
    };

    const status = await probeGameRuntime(game, mockFetch);
    expect(status.bundledAvailable).toBe(true);
    expect(status.buildMetadata?.commit).toBe('abc1234');
    expect(status.devReachable).toBe(false);
  });

  it('rejects Vite SPA fallback HTML so unsynced games are not falsely marked ready', async () => {
    const game = getGameById('project-black')!;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes('localhost:5173')) {
        return new Response('', { status: 200 });
      }
      return new Response('<!doctype html><title>KRAKEN // Game Launcher</title>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };

    const status = await probeGameRuntime(game, mockFetch);
    expect(status.bundledAvailable).toBe(false);
    expect(status.buildMetadata).toBeNull();
    expect(status.devReachable).toBe(true);
  });
});
