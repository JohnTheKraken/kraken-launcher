import AdmZip from 'adm-zip';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getGameById, LAUNCHER_MANIFEST } from '../src/registry/catalog';
import {
  buildAutoDiscoveredGameEntry,
  compareSemver,
  ensurePortableDirs,
  extractGameArchive,
  inspectInstalledGame,
  loadCachedCatalog,
  loadStagedLauncherUpdate,
  mergeManifests,
  saveCachedCatalog,
  stageLauncherSelfUpdate,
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

  it('merges remote catalog manifests with auto-discovered studio games and caches to Data/', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'kraken-cat-'));
    try {
      const dirs = ensurePortableDirs(tmp);
      const discovered = buildAutoDiscoveredGameEntry(
        'JohnTheKraken',
        {
          name: 'starlight-drifter',
          description: 'Stylized orbital racing roguelite.',
          html_url: 'https://github.com/JohnTheKraken/starlight-drifter',
          default_branch: 'main',
        },
        {
          version: '0.1.0',
          notes: ['Initial racing prototype'],
          download: 'https://github.com/JohnTheKraken/starlight-drifter/releases/download/v0.1.0/StarlightDrifter-Portable.zip',
        }
      );

      const merged = mergeManifests(LAUNCHER_MANIFEST, LAUNCHER_MANIFEST, undefined, [discovered]);
      expect(merged.games.map((g) => g.id)).toContain('starlight-drifter');
      const starlight = merged.games.find((g) => g.id === 'starlight-drifter')!;
      expect(starlight.title).toBe('Starlight Drifter');
      expect(starlight.artwork.hero).toContain('/starlight-drifter/releases/latest/download/starlight-drifter.jpg');

      saveCachedCatalog(dirs.data, merged);
      const reloaded = loadCachedCatalog(dirs.data);
      expect(reloaded?.games.map((g) => g.id)).toContain('starlight-drifter');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stages a launcher self-update asynchronously with PowerShell handoff script and persisted marker', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'kraken self update '));
    try {
      const dirs = ensurePortableDirs(tmp);
      const zip = new AdmZip();
      zip.addFile('KrakenLauncher.exe', Buffer.from('MZ-dummy-exe'));
      zip.addFile('resources/app.asar', Buffer.from('asar-data'));
      const zipPath = path.join(dirs.builds, 'KrakenLauncher-Windows-v0.5.0.zip');
      zip.writeZip(zipPath);

      const staged = await stageLauncherSelfUpdate(zipPath, dirs, 12345, '0.5.0');
      expect(existsSync(path.join(staged.stageDir, 'KrakenLauncher.exe'))).toBe(true);
      expect(existsSync(staged.scriptPath)).toBe(true);
      expect(staged.scriptPath.endsWith('apply-launcher-update.ps1')).toBe(true);

      const script = readFileSync(staged.scriptPath, 'utf8');
      expect(script).toContain('$TargetPid = 12345');
      expect(script).toContain('/XD Data BUILDS Games');
      expect(script).toContain('updater.log');
      expect(script).toContain('Start-Process -FilePath $exePath');

      const reloaded = loadStagedLauncherUpdate(dirs);
      expect(reloaded?.version).toBe('0.5.0');
      expect(reloaded?.scriptPath).toBe(staged.scriptPath);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('auto-discovers pre-release studio repos without a GitHub Release yet', () => {
    const entry = buildAutoDiscoveredGameEntry(
      'JohnTheKraken',
      {
        name: 'new-game-proto',
        description: 'Brand new prototype repo.',
        html_url: 'https://github.com/JohnTheKraken/new-game-proto',
        default_branch: 'main',
      },
      null,
      '0.1.0'
    );
    expect(entry.id).toBe('new-game-proto');
    expect(entry.title).toBe('New Game Proto');
    expect(entry.stage).toBe('In Development');
    expect(entry.artwork.cover).toBe('./art/kraken-logo.png');
  });

  it('extracts and detects native Windows .exe archives (e.g. Godot Game/Crawl.exe + Crawl.pck)', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'kraken-exe-'));
    try {
      const dirs = ensurePortableDirs(tmp);
      const crawl = getGameById('crawl')!;

      const zip = new AdmZip();
      zip.addFile('Game/Crawl.exe', Buffer.from('MZ-godot-native-binary'));
      zip.addFile('Game/Crawl.pck', Buffer.from('GDPC-pack-data'));
      const zipPath = path.join(dirs.builds, 'Crawl-Portable.zip');
      zip.writeZip(zipPath);

      extractGameArchive(zipPath, dirs.games, crawl, '1.0.0', 'github-release', 'Crawl.exe');

      const state = inspectInstalledGame(dirs.games, crawl, {
        version: '1.0.0',
        runtime: 'native',
        entry: 'Crawl.exe',
        download: 'https://example.com/Crawl-Portable.zip',
      });

      expect(state.installed).toBe(true);
      expect(state.installedVersion).toBe('1.0.0');
      expect(state.updateAvailable).toBe(false);
      expect(existsSync(path.join(state.installDir, 'Crawl.exe'))).toBe(true);
      expect(existsSync(path.join(state.installDir, 'Crawl.pck'))).toBe(true);

      const meta = JSON.parse(
        readFileSync(path.join(state.installDir, '.launcher-build.json'), 'utf8')
      ) as { runtime?: string; executable?: string };
      expect(meta.runtime).toBe('native');
      expect(meta.executable).toBe('Crawl.exe');

      // Reject archive with neither index.html nor .exe
      const badZip = new AdmZip();
      badZip.addFile('README.txt', Buffer.from('nothing runnable'));
      const badZipPath = path.join(dirs.builds, 'Bad.zip');
      badZip.writeZip(badZipPath);
      expect(() => extractGameArchive(badZipPath, dirs.games, crawl, '1.0.1')).toThrow(
        /index\.html or a Windows \.exe/
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
