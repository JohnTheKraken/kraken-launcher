#!/usr/bin/env node
/**
 * Syncs and builds all games declared in games.manifest.json into public/games/<id>/.
 *
 * Resolution order per game:
 *   1. Local sibling checkout (repository.localSiblingPath) if present on disk
 *   2. Cached GitHub clone in .cache/games/<id> (fetched via `gh repo clone` or `git clone`)
 *
 * Usage:
 *   npm run sync:games              # Sync all games
 *   npm run sync:games -- --game project-black
 *   npm run sync:games -- --local-only
 */

import { execSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const manifestPath = path.join(rootDir, 'games.manifest.json');
const cacheRoot = path.join(rootDir, '.cache', 'games');
const publicGamesRoot = path.join(rootDir, 'public', 'games');

const args = process.argv.slice(2);
const localOnly = args.includes('--local-only');
const gameFlagIdx = args.indexOf('--game');
const filterGameId = gameFlagIdx !== -1 ? args[gameFlagIdx + 1] : null;

function run(command, cwd) {
  console.log(`  $ ${command}`);
  execSync(command, { cwd, stdio: 'inherit' });
}

function tryExec(command, cwd) {
  try {
    return execSync(command, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function hasGhAuth() {
  return tryExec('gh auth status', rootDir) !== null;
}

function resolveSourceDir(game) {
  const siblingRel = game.repository.localSiblingPath;
  if (siblingRel) {
    const siblingAbs = path.resolve(rootDir, siblingRel);
    if (existsSync(path.join(siblingAbs, 'package.json'))) {
      console.log(`  Using local sibling checkout: ${siblingAbs}`);
      return { dir: siblingAbs, source: 'local-sibling' };
    }
  }

  if (localOnly) {
    throw new Error(
      `Local checkout with package.json not found for "${game.id}" (checked ${siblingRel ?? 'none'}). ` +
        `Check out branch "${game.repository.branch}" or omit --local-only to clone from GitHub.`
    );
  }

  mkdirSync(cacheRoot, { recursive: true });
  const cachedDir = path.join(cacheRoot, game.id);
  const slug = `${game.repository.owner}/${game.repository.repo}`;
  const branch = game.repository.branch || 'main';

  if (!existsSync(cachedDir)) {
    console.log(`  Cloning ${slug} (${branch}) into ${cachedDir}...`);
    if (hasGhAuth()) {
      run(`gh repo clone ${slug} "${cachedDir}" -- --depth=1 --branch "${branch}"`, rootDir);
    } else {
      run(
        `git clone --depth=1 --branch "${branch}" "${game.repository.url}.git" "${cachedDir}"`,
        rootDir
      );
    }
  } else {
    console.log(`  Updating cached checkout ${cachedDir} (${branch})...`);
    run(`git fetch origin "${branch}" --depth=1`, cachedDir);
    run(`git checkout -B "${branch}" FETCH_HEAD`, cachedDir);
  }

  return { dir: cachedDir, source: 'github-cache' };
}

function syncGame(game) {
  console.log(`\n[kraken-launcher] Syncing ${game.title} (${game.id})`);
  if (game.launch?.runtime === 'native') {
    console.log(
      `  ↷ Skipping Vite bundle for native executable game (${game.launch.executable ?? '.exe'}) — installed on demand from GitHub Releases.`
    );
    return;
  }
  const { dir: sourceDir, source } = resolveSourceDir(game);

  if (!existsSync(path.join(sourceDir, 'package.json'))) {
    console.log(
      `  ↷ No package.json in ${sourceDir} (likely a native engine build) — skipping Vite bundle.`
    );
    return;
  }

  if (!existsSync(path.join(sourceDir, 'node_modules'))) {
    const hasLock = existsSync(path.join(sourceDir, 'package-lock.json'));
    run(hasLock ? 'npm ci' : 'npm install', sourceDir);
  }

  const buildCommand = game.launch.buildCommand || 'npx vite build --base=./';
  run(buildCommand, sourceDir);

  const distDir = path.join(sourceDir, game.launch.distDir || 'dist');
  if (!existsSync(distDir)) {
    throw new Error(`Expected build output directory not found: ${distDir}`);
  }

  const targetDir = path.join(publicGamesRoot, game.id);
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  cpSync(distDir, targetDir, { recursive: true });

  const pkg = JSON.parse(readFileSync(path.join(sourceDir, 'package.json'), 'utf8'));
  const commit = tryExec('git rev-parse --short HEAD', sourceDir) ?? 'unknown';
  const branch = tryExec('git rev-parse --abbrev-ref HEAD', sourceDir) ?? game.repository.branch;

  const metadata = {
    gameId: game.id,
    version: pkg.version ?? game.version,
    branch,
    commit,
    source,
    builtAt: new Date().toISOString(),
  };

  writeFileSync(
    path.join(targetDir, '.launcher-build.json'),
    `${JSON.stringify(metadata, null, 2)}\n`,
    'utf8'
  );

  console.log(
    `  ✓ Synced ${game.title} v${metadata.version} (${metadata.branch}@${metadata.commit}) -> public/games/${game.id}`
  );
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const games = filterGameId
  ? manifest.games.filter((g) => g.id === filterGameId)
  : manifest.games;

if (games.length === 0) {
  console.error(
    filterGameId
      ? `No game with id "${filterGameId}" found in games.manifest.json.`
      : 'No games declared in games.manifest.json.'
  );
  process.exit(1);
}

for (const game of games) {
  syncGame(game);
}

console.log('\n[kraken-launcher] All requested games synced successfully.');
