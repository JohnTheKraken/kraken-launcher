#!/usr/bin/env node
/**
 * Packages portable release ZIPs and Lirik-style update/catalog manifests:
 *   - release/KrakenLauncher-Portable.zip
 *   - release/update.json
 *   - release/games-online.json
 *   - release/project-black.jpg
 *   - release/ProjectBlack-Portable.zip
 *   - release/project-black-update.json
 *
 * Usage:
 *   npm run release:pack
 */

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const releaseDir = path.join(rootDir, 'release');
const stagingLauncherDir = path.join(releaseDir, '_staging_launcher');
const stagingGameDir = path.join(releaseDir, '_staging_project_black');

function run(command, cwd = rootDir) {
  console.log(`  $ ${command}`);
  execSync(command, { cwd, stdio: 'inherit' });
}

function sha1File(filePath) {
  const hash = createHash('sha1');
  hash.update(readFileSync(filePath));
  return hash.digest('hex');
}

function zipFolder(sourceDir, outputZipPath) {
  rmSync(outputZipPath, { force: true });
  run(`zip -rq "${outputZipPath}" .`, sourceDir);
}

const allowMissingGames = process.argv.includes('--allow-missing-games');
const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(path.join(rootDir, 'games.manifest.json'), 'utf8'));
const projectBlack = manifest.games.find((g) => g.id === 'project-black');

if (!projectBlack) {
  throw new Error('project-black missing from games.manifest.json');
}

console.log(`\n[kraken-launcher] Packaging Kraken Games Studio release v${pkg.version}...`);

// 1. Sync games & build production launcher UI
try {
  run('npm run sync:games');
} catch (err) {
  if (!allowMissingGames) {
    throw err;
  }
  console.warn(
    '  ! Warning: could not sync one or more private game repos in this environment; continuing with launcher-only Games/ folder.'
  );
}
run('npm run build');

rmSync(releaseDir, { recursive: true, force: true });
mkdirSync(stagingLauncherDir, { recursive: true });
mkdirSync(stagingGameDir, { recursive: true });

// 2. Stage KrakenLauncher-Portable.zip
const launcherAppDir = path.join(stagingLauncherDir, 'app');
cpSync(path.join(rootDir, 'dist'), launcherAppDir, { recursive: true });
// Keep Games/ as the single source of game bundles (avoid duplicating dist/games/)
rmSync(path.join(launcherAppDir, 'games'), { recursive: true, force: true });

const portableGamesDir = path.join(stagingLauncherDir, 'Games');
mkdirSync(portableGamesDir, { recursive: true });
const publicGamesDir = path.join(rootDir, 'public', 'games');
if (existsSync(publicGamesDir)) {
  cpSync(publicGamesDir, portableGamesDir, { recursive: true });
} else {
  writeFileSync(path.join(portableGamesDir, '.keep'), '', 'utf8');
}

mkdirSync(path.join(stagingLauncherDir, 'Data'), { recursive: true });
mkdirSync(path.join(stagingLauncherDir, 'BUILDS'), { recursive: true });
writeFileSync(path.join(stagingLauncherDir, 'Data', '.keep'), '', 'utf8');
writeFileSync(path.join(stagingLauncherDir, 'BUILDS', '.keep'), '', 'utf8');

for (const file of [
  'launcher-server.mjs',
  'Start-KrakenLauncher.bat',
  'start-kraken-launcher.sh',
  'How to play.md',
]) {
  cpSync(path.join(rootDir, 'runtime', file), path.join(stagingLauncherDir, file));
}
chmodSync(path.join(stagingLauncherDir, 'start-kraken-launcher.sh'), 0o755);

const launcherZipPath = path.join(releaseDir, 'KrakenLauncher-Portable.zip');
zipFolder(stagingLauncherDir, launcherZipPath);

// 3. Stage ProjectBlack-Portable.zip when synced locally
const pbPublicDir = path.join(rootDir, 'public', 'games', 'project-black');
const projectBlackZipPath = path.join(releaseDir, 'ProjectBlack-Portable.zip');
const hasProjectBlackBundle = existsSync(path.join(pbPublicDir, 'index.html'));
if (hasProjectBlackBundle) {
  const pbGameDir = path.join(stagingGameDir, 'Game');
  cpSync(pbPublicDir, pbGameDir, { recursive: true });
  cpSync(
    path.join(rootDir, 'runtime', 'launcher-server.mjs'),
    path.join(stagingGameDir, 'launcher-server.mjs')
  );
  writeFileSync(
    path.join(stagingGameDir, 'Start-ProjectBlack.bat'),
    `@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul\r\nif errorlevel 1 (\r\n  echo.\r\n  echo  Project Black needs Node.js 20 or newer to run locally.\r\n  echo  Download it free from https://nodejs.org/ and run this file again.\r\n  echo.\r\n  pause\r\n  exit /b 1\r\n)\r\nnode launcher-server.mjs --standalone %*\r\n`,
    'utf8'
  );
  writeFileSync(
    path.join(stagingGameDir, 'start-project-black.sh'),
    `#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\nif ! command -v node >/dev/null 2>&1; then\n  echo "Project Black needs Node.js 20 or newer (https://nodejs.org/)."\n  exit 1\nfi\nexec node launcher-server.mjs --standalone "$@"\n`,
    'utf8'
  );
  chmodSync(path.join(stagingGameDir, 'start-project-black.sh'), 0o755);
  writeFileSync(
    path.join(stagingGameDir, 'How to play.md'),
    `# Project Black — Combat Testing Room\n\n1. Unpack the whole ZIP into a folder.\n2. Start \`Start-ProjectBlack.bat\` (Windows) or \`./start-project-black.sh\` (macOS/Linux).\n3. Your browser opens straight into the combat testing room.\n\n## Controls\n\n- \`WASD\` or Click — Move\n- \`LMB\` — 3-Hit Mono-Edge Slash\n- \`RMB\` — Piercing Arc Rail\n- \`Q\` — 360° Pulse Nova\n- \`E\` — Phase Strike Lunge\n- \`Space\` — Phase Dash (i-frames)\n- \`1\` / \`2\` — Nano-Stim & Synapse Flasks\n- \`T\` — Spawn Chrome Skeleton\n- \`R\` — Reset Spawn\n- \`ESC\` — Settings & Pause\n`,
    'utf8'
  );

  zipFolder(stagingGameDir, projectBlackZipPath);
}

// 4. Write Lirik-style update.json & games-online.json manifests
const nowIso = new Date().toISOString();
const launcherUpdate = {
  format: 1,
  id: 'launcher',
  name: 'Kraken Launcher',
  studio: manifest.studio.name,
  version: pkg.version,
  date: nowIso,
  size: statSync(launcherZipPath).size,
  notes: [
    'First release of Kraken Launcher for Kraken Games Studio',
    'Project Black comes pre-bundled and ready to play offline',
    'Everything stays in the launcher folder: Games, Data, and BUILDS',
  ],
  download: `https://github.com/JohnTheKraken/kraken-launcher/releases/download/v${pkg.version}/KrakenLauncher-Portable.zip`,
  hash: sha1File(launcherZipPath),
};

const gamesOnline = {
  games: manifest.games.map((game) => ({
    id: game.id,
    name: game.title,
    tagline: game.tagline,
    repo: game.repository.repo,
    version: game.version,
    date: nowIso.slice(0, 10),
    about: game.controls.slice(0, 4).map((c) => `${c.keys}: ${c.action}`),
  })),
};

writeFileSync(path.join(releaseDir, 'update.json'), `${JSON.stringify(launcherUpdate, null, 2)}\n`);
writeFileSync(
  path.join(releaseDir, 'games-online.json'),
  `${JSON.stringify(gamesOnline, null, 2)}\n`
);
cpSync(
  path.join(rootDir, 'public', 'art', 'project-black-hero.jpg'),
  path.join(releaseDir, 'project-black.jpg')
);

if (hasProjectBlackBundle) {
  const projectBlackMetaPath = path.join(pbPublicDir, '.launcher-build.json');
  const pbMeta = existsSync(projectBlackMetaPath)
    ? JSON.parse(readFileSync(projectBlackMetaPath, 'utf8'))
    : { version: projectBlack.version };

  const projectBlackUpdate = {
    format: 1,
    id: 'project-black',
    name: projectBlack.title,
    version: pbMeta.version ?? projectBlack.version,
    date: nowIso,
    size: statSync(projectBlackZipPath).size,
    notes: [
      'Open cyberpunk combat testing room with Carbon-Slate arena and range rings',
      'Articulated Cyber-Runner player rig and Chrome Skeleton AI with telegraphed strikes',
      'Full 4-tab QoL Settings modal (Audio, Graphics, Gameplay, Accessibility)',
    ],
    download: `https://github.com/JohnTheKraken/project-black/releases/download/v${pbMeta.version ?? projectBlack.version}/ProjectBlack-Portable.zip`,
    hash: sha1File(projectBlackZipPath),
  };

  writeFileSync(
    path.join(releaseDir, 'project-black-update.json'),
    `${JSON.stringify(projectBlackUpdate, null, 2)}\n`
  );
}

// Clean up staging folders
rmSync(stagingLauncherDir, { recursive: true, force: true });
rmSync(stagingGameDir, { recursive: true, force: true });

console.log('\n[kraken-launcher] Release artifacts ready in release/:');
console.log(`  - KrakenLauncher-Portable.zip (${(launcherUpdate.size / 1024).toFixed(1)} KB)`);
if (hasProjectBlackBundle) {
  console.log(
    `  - ProjectBlack-Portable.zip   (${(statSync(projectBlackZipPath).size / 1024).toFixed(1)} KB)`
  );
}
console.log(`  - update.json, games-online.json, project-black.jpg`);
