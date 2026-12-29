import AdmZip from 'adm-zip';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getGameById } from '../src/registry/catalog';
import {
  compareSemver,
  ensurePortableDirs,
  extractGameArchive,
  inspectInstalledGame,
  uninstallGameDir,
} from './gameManager';

describe('electron gameManager', () => {
  it('compares semantic versions accurately', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.2.0')).toBeLessThan(0);
  });

  it('creates portable Games, Data, and BUILDS directories', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'kraken-gm-'));
    try {
      const dirs = ensurePortableDirs(tmp);
      expect(existsSync(dirs.games)).toBe(true);
      expect(existsSync(dirs.data)).toBe(true);
      expect(existsSync(dirs.builds)).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('extracts a Game/-nested portable ZIP, detects update availability, and uninstalls cleanly', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'kraken-zip-'));
    try {
      const dirs = ensurePortableDirs(tmp);
      const game = getGameById('project-black')!;

      const zip = new AdmZip();
      zip.addFile('Start-ProjectBlack.bat', Buffer.from('@echo off'));
      zip.addFile('Game/index.html', Buffer.from('<!doctype html><title>PROJECT BLACK</title>'));
      zip.addFile('Game/assets/app.js', Buffer.from('console.log("ok");'));
      const zipPath = path.join(dirs.builds, 'ProjectBlack-Portable.zip');
      zip.writeZip(zipPath);

      extractGameArchive(zipPath, dirs.games, game, '0.1.0');

      const installedState = inspectInstalledGame(dirs.games, game, {
        version: '0.2.0',
        notes: ['New boss arena'],
        download: 'https://example.com/ProjectBlack-Portable.zip',
        size: 12345,
      });

      expect(installedState.installed).toBe(true);
      expect(installedState.installedVersion).toBe('0.1.0');
      expect(installedState.latestVersion).toBe('0.2.0');
      expect(installedState.updateAvailable).toBe(true);
      expect(existsSync(path.join(installedState.installDir, 'assets', 'app.js'))).toBe(true);
      expect(readFileSync(path.join(installedState.installDir, 'index.html'), 'utf8')).toContain(
        'PROJECT BLACK'
      );

      uninstallGameDir(dirs.games, game.id);
      const afterUninstall = inspectInstalledGame(dirs.games, game, null);
      expect(afterUninstall.installed).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
