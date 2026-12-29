# KRAKEN

One standalone desktop launcher for **Kraken Games Studio**. Install, play, and update studio games from one place.

![The Kraken Launcher](launcher.png)

## [Download for Windows](https://github.com/JohnTheKraken/kraken-launcher/releases/latest/download/KrakenLauncher-Windows.zip)

1. Unpack the whole ZIP into a new folder.
2. Start `KrakenLauncher.exe`. There is nothing to install and no browser tab or extra runtime required.
3. Pick a game and press **PLAY** (or **INSTALL** / **UPDATE** to pull new builds straight from GitHub). **Project Black** comes pre-installed and opens in its own dedicated game window.

**Windows says it protected your PC?** The launcher is not signed by a company Windows knows. If you trust it, choose **More info**, then **Run anyway**.

Looking for older versions or release manifests (`update.json`, `games-online.json`)? See **[All Releases](https://github.com/JohnTheKraken/kraken-launcher/releases)**.

## Games

- **Project Black**: isometric 3D sci-fi ARPG combat testing room — slash with a Mono-Edge blade, fire piercing Arc Rails, and fight articulated Chrome Skeletons. [Game page](https://github.com/JohnTheKraken/project-black)
- **ENCORE**: disco-synth rhythm survivors roguelite — play as a futuristic Bard whose drafted instrument skills layer into a live procedural soundtrack unique to every run. [Game page](https://github.com/JohnTheKraken/encore)

These are early studio builds. Everything stays in the folder you unpack the launcher in: games in `Games`, settings and playtime in `Data`, and downloaded updates in `BUILDS`. To remove a game, open the gear menu next to **PLAY** and choose **Uninstall** (or delete its folder in `Games`).

The launcher asks GitHub only for new versions (`update.json`). It sends nothing about you or your PC.

<details>
<summary><strong>Building from Source &amp; Wiring New Studio Games</strong></summary>

### Quick Start (Developers)

```bash
git clone https://github.com/JohnTheKraken/kraken-launcher.git
cd kraken-launcher
npm install
npm run sync:games
npm run dev
```

### Scripts

- `npm run dev` — Start the Vite UI dev server (`:5174`)
- `npm run sync:games` — Build & bundle all games declared in `games.manifest.json` into `public/games/`
- `npm run build:desktop` — Build both the Vite UI (`dist/`) and Electron desktop main/preload (`dist-electron/`)
- `npm run dist:win` — Package unpacked Windows desktop build (`release-desktop/win-unpacked/KrakenLauncher.exe`)
- `npm run typecheck` — Run strict TypeScript checking for UI and Electron processes
- `npm test` — Run the Vitest unit test suite

### Adding Game #2+ to Kraken Games Studio

1. Add a new game entry to `games.manifest.json` (or click **+ Add Game** inside the launcher for a copyable JSON template).
2. Add its hero (`16:9`) and cover (`3:4`) art under `public/art/`.
3. Push a new version tag (`v0.3.0`, etc.) to automatically build and publish `KrakenLauncher-Windows.zip` via GitHub Actions.

</details>
