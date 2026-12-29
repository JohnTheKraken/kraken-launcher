#!/usr/bin/env node
/**
 * Zero-dependency portable host for Kraken Launcher & standalone Kraken Games Studio titles.
 * Keeps everything inside the unpacked folder: Games/, Data/, and BUILDS/.
 */

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const standalone = args.includes('--standalone');
const portArgIdx = args.indexOf('--port');
const preferredPort =
  portArgIdx !== -1 && Number.isFinite(Number(args[portArgIdx + 1]))
    ? Number(args[portArgIdx + 1])
    : standalone
      ? 5173
      : 5174;

const appDir = path.join(__dirname, standalone ? 'Game' : 'app');
const gamesDir = path.join(__dirname, 'Games');
const dataDir = path.join(__dirname, 'Data');
const buildsDir = path.join(__dirname, 'BUILDS');

if (!standalone) {
  mkdirSync(gamesDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(buildsDir, { recursive: true });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function safeJoin(baseDir, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const normalized = path.posix.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(baseDir, normalized.replace(/^\/+/, ''));
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    return null;
  }
  return fullPath;
}

function resolveRequestFile(urlPathname) {
  if (!standalone && urlPathname.startsWith('/games/')) {
    const subPath = urlPathname.slice('/games/'.length);
    let candidate = safeJoin(gamesDir, subPath);
    if (!candidate) {
      return null;
    }
    if (existsSync(candidate) && statSync(candidate).isDirectory()) {
      candidate = path.join(candidate, 'index.html');
    }
    return existsSync(candidate) && statSync(candidate).isFile() ? candidate : null;
  }

  let candidate = safeJoin(appDir, urlPathname === '/' ? 'index.html' : urlPathname);
  if (!candidate) {
    return null;
  }
  if (existsSync(candidate) && statSync(candidate).isDirectory()) {
    candidate = path.join(candidate, 'index.html');
  }
  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }
  return null;
}

function openBrowser(url) {
  if (noOpen) {
    return;
  }
  const platform = process.platform;
  let cmd;
  let cmdArgs;
  if (platform === 'win32') {
    cmd = 'cmd';
    cmdArgs = ['/c', 'start', '', url];
  } else if (platform === 'darwin') {
    cmd = 'open';
    cmdArgs = [url];
  } else {
    cmd = 'xdg-open';
    cmdArgs = [url];
  }

  try {
    const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    // User can still open the printed URL manually
  }
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
  const filePath = resolveRequestFile(parsed.pathname);

  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.json' || ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  createReadStream(filePath).pipe(res);
});

function listenWithFallback(port, attemptsLeft = 10) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listenWithFallback(port + 1, attemptsLeft - 1);
      return;
    }
    console.error(`[Kraken Games Studio] Failed to start server: ${err.message}`);
    process.exit(1);
  });

  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/`;
    const title = standalone ? 'Project Black' : 'Kraken Launcher';
    console.log(`\n  KRAKEN GAMES STUDIO // ${title}`);
    console.log(`  Running locally at ${url}`);
    if (!standalone) {
      console.log(`  Portable folders: Games/ | Data/ | BUILDS/`);
    }
    console.log(`  Press Ctrl+C to close.\n`);
    openBrowser(url);
  });
}

listenWithFallback(preferredPort);
