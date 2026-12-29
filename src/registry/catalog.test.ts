import { describe, expect, it } from 'vitest';
import {
  filterGames,
  formatPlaytime,
  formatSessionClock,
  getGameById,
  getGames,
  isValidCustomUrl,
  resolveLaunchTarget,
} from './catalog';
import { createDefaultSettings } from '../storage/launcherStore';
import type { GameRuntimeStatus } from '../types/launcher';

describe('catalog registry', () => {
  it('registers project-black as the first game under JohnTheKraken', () => {
    const games = getGames();
    expect(games.length).toBeGreaterThanOrEqual(1);
    const projectBlack = getGameById('project-black');
    expect(projectBlack).toBeDefined();
    expect(projectBlack?.repository.owner).toBe('JohnTheKraken');
    expect(projectBlack?.repository.repo).toBe('project-black');
    expect(projectBlack?.launch.bundledPath).toBe('./games/project-black/index.html');

    const encore = getGameById('encore');
    expect(encore).toBeDefined();
    expect(encore?.repository.owner).toBe('JohnTheKraken');
    expect(encore?.repository.repo).toBe('encore');
    expect(encore?.launch.bundledPath).toBe('./games/encore/index.html');
  });

  it('filters games by title, genre, engine, and repository slug', () => {
    const games = getGames();
    expect(filterGames(games, '')).toHaveLength(games.length);
    expect(filterGames(games, 'three.js').map((g) => g.id)).toContain('project-black');
    expect(filterGames(games, 'Action RPG').map((g) => g.id)).toContain('project-black');
    expect(filterGames(games, 'JohnTheKraken/project-black')).toHaveLength(1);
    expect(filterGames(games, 'Rhythm')).toHaveLength(1);
    expect(filterGames(games, 'JohnTheKraken/encore')).toHaveLength(1);
    expect(filterGames(games, 'JohnTheKraken/pinky-promise')).toHaveLength(1);
    expect(filterGames(games, 'nonexistent-title')).toHaveLength(0);
  });

  it('resolves bundled build first in auto mode and falls back to dev server', () => {
    const game = getGameById('project-black')!;
    const settings = createDefaultSettings();

    const bothReady: GameRuntimeStatus = {
      gameId: game.id,
      bundledAvailable: true,
      buildMetadata: null,
      devReachable: true,
      checkedAt: new Date().toISOString(),
    };
    expect(resolveLaunchTarget(game, bothReady, settings)).toMatchObject({
      mode: 'bundled',
      ready: true,
      url: './games/project-black/index.html',
    });

    const devOnly: GameRuntimeStatus = {
      ...bothReady,
      bundledAvailable: false,
      devReachable: true,
    };
    expect(resolveLaunchTarget(game, devOnly, settings)).toMatchObject({
      mode: 'dev',
      ready: true,
      url: 'http://localhost:5173',
    });

    const neitherReady: GameRuntimeStatus = {
      ...bothReady,
      bundledAvailable: false,
      devReachable: false,
    };
    const resolved = resolveLaunchTarget(game, neitherReady, settings);
    expect(resolved.ready).toBe(false);
    expect(resolved.reason).toContain('npm run sync:games');
  });

  it('honors per-game custom URL overrides and validates URLs', () => {
    const game = getGameById('project-black')!;
    const settings = createDefaultSettings();
    settings.perGameOverrides[game.id] = {
      sourceMode: 'custom',
      customUrl: 'https://play.example.com/project-black',
    };

    expect(isValidCustomUrl('https://play.example.com')).toBe(true);
    expect(isValidCustomUrl('./games/project-black/index.html')).toBe(true);
    expect(isValidCustomUrl('javascript:alert(1)')).toBe(false);
    expect(isValidCustomUrl('')).toBe(false);

    const target = resolveLaunchTarget(game, undefined, settings);
    expect(target.ready).toBe(true);
    expect(target.mode).toBe('custom');
    expect(target.url).toBe('https://play.example.com/project-black');
  });

  it('formats playtime and session clocks cleanly', () => {
    expect(formatPlaytime(0)).toBe('Unplayed');
    expect(formatPlaytime(45)).toBe('< 1m');
    expect(formatPlaytime(600)).toBe('10m');
    expect(formatPlaytime(5400)).toBe('1h 30m');

    expect(formatSessionClock(9)).toBe('00:09');
    expect(formatSessionClock(125)).toBe('02:05');
    expect(formatSessionClock(3661)).toBe('01:01:01');
  });
});
