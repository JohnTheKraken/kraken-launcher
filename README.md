<div align="center">

# KRAKEN LAUNCHER

### **Kraken Games Studio**

The official multi-game launcher hub for **Kraken Games Studio** (`JohnTheKraken`) — starting with **Project Black**.

[![Games](https://img.shields.io/badge/Games-1_Wired_(Project_Black)-e8c547?style=for-the-badge)](#studio-game-catalog)
[![Stack](https://img.shields.io/badge/Stack-TypeScript_%C2%B7_Vite_%C2%B7_Vitest-1b222e?style=for-the-badge)](#scripts)
[![Status](https://img.shields.io/badge/Studio-Early_Access_v0.1.0-34d399?style=for-the-badge)](#download-kraken-launcher)

[Download Launcher](#download-kraken-launcher) · [Setup & Launch Guide](#installation--launch-instructions) · [Studio Game Catalog](#studio-game-catalog) · [Developer Guide](#wiring-future-studio-games)

<br />

![Kraken Games Studio — Project Black](public/art/project-black-hero.jpg)

</div>

---

## Welcome to Kraken Games Studio

**Kraken Launcher** is the unified front door for every title built by **Kraken Games Studio**. Built on the same lightweight **TypeScript + Vite** foundation as our games, it gives players a clean desktop-class library to browse studio titles, keep local game builds synced, track playtime, and jump straight into full-viewport play.

---

## Download Kraken Launcher

Choose whichever download method is easiest for you:

| Download Option | Link / Command | Best For |
| :--- | :--- | :--- |
| **Direct ZIP Download** | **[Download Kraken Launcher (.zip)](https://github.com/JohnTheKraken/kraken-launcher/archive/refs/heads/main.zip)** | Fastest download on Windows & macOS (no Git required) |
| **Direct Tarball Download** | **[Download Kraken Launcher (.tar.gz)](https://github.com/JohnTheKraken/kraken-launcher/archive/refs/heads/main.tar.gz)** | macOS & Linux terminal users |
| **GitHub Releases** | **[Browse All Releases](https://github.com/JohnTheKraken/kraken-launcher/releases)** | Tagged studio milestones & changelogs |
| **GitHub CLI (Recommended)** | `gh repo clone JohnTheKraken/kraken-launcher` | Easiest setup while studio repos are private |
| **Git Clone (HTTPS)** | `git clone https://github.com/JohnTheKraken/kraken-launcher.git` | Developers syncing updates with `git pull` |

> **Private Repository Note:** While Kraken Games Studio repositories are private during early development, make sure you are signed into GitHub in your browser for direct ZIP downloads, or authenticated with `gh auth login` when cloning from the terminal.

---

## Installation & Launch Instructions

### Prerequisites

- **[Node.js 20+](https://nodejs.org/)** (includes `npm`)
- **[Git](https://git-scm.com/)** and optionally **[GitHub CLI (`gh`)](https://cli.github.com/)** (recommended so `npm run sync:games` can automatically pull private studio games)

### Step-by-Step Setup (Windows, macOS & Linux)

1. **Download and open the folder**
   - **If you downloaded the ZIP:** Extract `kraken-launcher-main.zip` and open a terminal inside the extracted folder.
   - **If you prefer the terminal:**
     ```bash
     gh repo clone JohnTheKraken/kraken-launcher
     cd kraken-launcher
     ```

2. **Install launcher dependencies**
   ```bash
   npm install
   ```

3. **Sync and bundle studio games (including Project Black)**
   ```bash
   npm run sync:games
   ```
   This automatically builds every title in `games.manifest.json` (using a local sibling checkout like `../project-black` if present, or cloning from `JohnTheKraken` via `gh`/`git`) and bundles them into `public/games/`.

4. **Start Kraken Launcher**
   ```bash
   npm run dev
   ```
   Open **[http://localhost:5174](http://localhost:5174)** in your browser, select **Project Black**, and click **PLAY**.

### Running Side-by-Side in Live Dev Mode

Working on **Project Black** directly and want instant hot-reload inside the launcher?

1. Start `project-black` in one terminal (`http://localhost:5173`):
   ```bash
   cd ../project-black && npm run dev
   ```
2. Start `kraken-launcher` in a second terminal (`http://localhost:5174`):
   ```bash
   cd ../kraken-launcher && npm run dev
   ```
3. In Kraken Launcher, switch the launch source dropdown next to **PLAY** to **Dev Server (`:5173`)** (or leave it on **Auto**).

---

## Studio Game Catalog

| Title | Genre | Stage | Engine | Repository |
| :--- | :--- | :--- | :--- | :--- |
| **Project Black** | Isometric 3D Sci-Fi ARPG | Prototype (`v0.1.0`) | Three.js · Vite · TypeScript | [`JohnTheKraken/project-black`](https://github.com/JohnTheKraken/project-black) |
| *Next Studio Title* | *In Development* | *Planned* | *TBA* | *Coming soon to Kraken Games Studio* |

> **Project Black Branch Note:** Project Black's playable combat testing room currently lives on `feat/testing-room-arpg` (open PR #2). `games.manifest.json` tracks `feat/testing-room-arpg` out of the box; once merged into `main`, update `repository.branch` in `games.manifest.json` to `"main"`.

### Controls & Launcher Shortcuts

- **In Kraken Launcher:** Press `/` to filter your library, `ESC` to close dialogs, and `Alt+L` while in-game to reveal or hide the top-center **KRAKEN** return bar.
- **In Project Black:** `WASD` or Click-to-Move · `LMB` Mono-Edge Slash · `RMB` Arc Rail · `Q` Pulse Nova · `E` Phase Strike · `Space` Phase Dash · `1`/`2` Flasks · `T` Spawn Skeleton · `R` Reset Spawn · `ESC` Settings & Pause.

---

## Key Features

- **Manifest-Driven Library (`games.manifest.json`)** — Single source of truth powering the sidebar, hero showcase, controls sheet, build log, and automated game bundler.
- **Automated Game Sync (`npm run sync:games`)** — Pulls and builds registered games with relative asset paths (`--base=./`) and records commit/branch metadata in `.launcher-build.json`.
- **Flexible Launch Sources** — Switch per game between **Auto (Bundled → Dev)**, **Bundled Build**, **Dev Server (`:5173`)**, or any **Custom URL**.
- **Full-Viewport Game Stage** — Unobstructed 100vw × 100vh play with automatic focus, fullscreen toggle, reload, live session timer, and local playtime history.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Kraken Launcher dev server on port `5174` |
| `npm run sync:games` | Build & bundle all games declared in `games.manifest.json` into `public/games/` |
| `npm run sync:games:local` | Sync only from local sibling checkouts (no GitHub clone) |
| `npm run build` | Type-check and build the launcher for production (`dist/`) |
| `npm run preview` | Preview the production build on port `4174` |
| `npm run typecheck` | Run strict TypeScript checking (`tsc --noEmit`) |
| `npm test` | Run the Vitest unit test suite |

---

## Wiring Future Studio Games

Every new Kraken Games Studio title plugs in cleanly without changing launcher code:

1. Add a new game entry to the `games` array in `games.manifest.json` (click **+ Wire Next Game** inside the launcher for a copyable JSON template).
2. Add its widescreen hero art (`16:9`) and library cover art (`3:4`) under `public/art/`.
3. Run `npm run sync:games` — the new title appears in your library ready to play.

---

<div align="center">
  <sub>Built by <strong>Kraken Games Studio</strong> · <a href="https://github.com/JohnTheKraken">github.com/JohnTheKraken</a></sub>
</div>
