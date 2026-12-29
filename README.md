# KRAKEN

One standalone desktop launcher for **Kraken Games Studio**. Install, play, and get automatic launcher & game updates in one place.

![The Kraken Launcher](launcher.png)

## [Download for Windows](https://github.com/JohnTheKraken/kraken-launcher/releases/latest/download/KrakenLauncher-Setup.exe)

1. Run `KrakenLauncher-Setup.exe` — installs in one click with Desktop and Start Menu shortcuts.
2. Open **Kraken Launcher** — **Project Black**, **ENCORE**, and **Pinky Promise** come ready to play in their own native game windows.
3. Future launcher updates download automatically in the background (only changed blocks) and apply cleanly when you click **Restart to Update**. New Kraken Games Studio repos pushed to GitHub appear automatically in the library.

**Windows says it protected your PC?** The installer is not signed by a company Windows knows. If you trust it, choose **More info**, then **Run anyway**.

Prefer a no-install portable ZIP? Download **[KrakenLauncher-Windows.zip](https://github.com/JohnTheKraken/kraken-launcher/releases/latest/download/KrakenLauncher-Windows.zip)** or browse **[All Releases](https://github.com/JohnTheKraken/kraken-launcher/releases)**.

## Games

- **Project Black**: isometric 3D sci-fi ARPG combat testing room — slash with a Mono-Edge blade, fire piercing Arc Rails, collect gear drops, and fight Chrome Skeletons. [Game page](https://github.com/JohnTheKraken/project-black)
- **ENCORE**: disco-synth rhythm survivors roguelite where every drafted instrument layers live into a procedural track. [Game page](https://github.com/JohnTheKraken/encore)
- **Pinky Promise**: third-person over-the-shoulder 3D survival horror RPG set in a cursed small town and subterranean Promise Pal catacombs. [Game page](https://github.com/JohnTheKraken/pinky-promise)

Installed games and playtime stay in `%LocalAppData%\KrakenGamesStudio` (`Games/`, `Data/`, `BUILDS/`) so launcher updates never touch your games. To remove a game, open the gear menu next to **PLAY** and choose **Uninstall**.

The launcher asks GitHub only for new studio games and version updates. It sends nothing about you or your PC.

<details>
<summary><strong>Building from Source &amp; Publishing New Studio Games</strong></summary>

### Quick Start (Developers)

```bash
git clone https://github.com/JohnTheKraken/kraken-launcher.git
cd kraken-launcher
npm install
npm run sync:games
npm run dev
```

### Adding a New Kraken Games Studio Title (Automatic!)

1. Create a public repo under `JohnTheKraken` with your Vite/TypeScript game.
2. Add a 10-line `.github/workflows/release.yml` calling our reusable studio workflow:
   ```yaml
   name: Release Game
   on:
     push:
       tags: ['v*']
     workflow_dispatch:
       inputs:
         tag: { default: 'v0.1.0', required: true }
   permissions: { contents: write }
   jobs:
     release:
       uses: JohnTheKraken/kraken-launcher/.github/workflows/release-game.yml@main
       with:
         game_id: my-new-game
         game_title: My New Game
         zip_name: MyNewGame-Portable.zip
   ```
3. Push a `v0.1.0` tag (or run the workflow) — **Kraken Launcher automatically discovers and adds your new game** without needing a launcher rebuild! (Optionally add rich controls & artwork to `games.manifest.json` anytime.)

### Scripts

- `npm run dev` — Start the Vite UI dev server (`:5174`)
- `npm run sync:games` — Build & bundle all games declared in `games.manifest.json` into `public/games/`
- `npm run build:desktop` — Build both the Vite UI (`dist/`) and Electron desktop main/preload (`dist-electron/`)
- `npm run dist:win` — Build NSIS `KrakenLauncher-Setup.exe`, `latest.yml`, `.blockmap`, and unpacked desktop app
- `npm run typecheck` — Run strict TypeScript checking for UI and Electron processes
- `npm test` — Run the Vitest unit test suite

</details>
