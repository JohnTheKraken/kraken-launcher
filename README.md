# Kraken Launcher

Multi-game launcher hub for **JohnTheKraken** web titles, built with **TypeScript**, **Vite**, and **Vitest** — starting with **[Project Black](https://github.com/JohnTheKraken/project-black)** wired in as its first game.

## Features

- **Manifest-Driven Library (`games.manifest.json`)** — Declarative registry powering the sidebar, hero showcase, combat keybind reference, build log, and automated game bundler.
- **Automated Game Sync (`npm run sync:games`)** — Builds each registered game from a sibling local checkout (e.g. `../project-black`) or clones directly from GitHub (`JohnTheKraken/<repo>`), bundling with relative asset paths (`--base=./`) into `public/games/<id>/` alongside `.launcher-build.json` commit/branch metadata.
- **Flexible Launch Sources** — Run games from their synced **Bundled Build**, a live **Local Dev Server** (e.g. `http://localhost:5173`), or any **Custom URL** per game.
- **Full-Viewport Game Stage** — Launches games inside an unobstructed 100vw × 100vh stage with automatic focus, fullscreen toggle, reload, live session timer, playtime persistence (`localStorage`), and a collapsible top-center `KRAKEN` control bar (`Alt+L`).

## Quick Start

```bash
npm install
npm run sync:games
npm run dev
```

Open the launcher at `http://localhost:5174` (intentionally offset from `project-black`'s default port `5173` so both can run side-by-side in dev mode).

> **Note on `project-black`:** Project Black's playable combat testing room currently lives on `feat/testing-room-arpg` (open PR #2). `games.manifest.json` tracks `feat/testing-room-arpg` by default; once merged into `main`, update `repository.branch` in `games.manifest.json` to `"main"`.

## Scripts

- `npm run dev` — Start the launcher Vite dev server (`:5174`)
- `npm run sync:games` — Build & bundle all games declared in `games.manifest.json` into `public/games/`
- `npm run sync:games:local` — Sync only from sibling local checkouts (no GitHub clone)
- `npm run build` — Type-check and build the launcher for production (`dist/`)
- `npm run preview` — Preview the production build (`:4174`)
- `npm run typecheck` — Run `tsc --noEmit`
- `npm test` — Run Vitest unit tests

## Wiring Your Next Game

1. Add a new game object to the `games` array in `games.manifest.json`.
2. Add its hero (`16:9`) and cover (`3:4`) artwork under `public/art/`.
3. Run `npm run sync:games` and launch it from the sidebar.
