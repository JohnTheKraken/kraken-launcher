# KRAKEN

One launcher for **Kraken Games Studio**. Unpack, play, and keep every studio game in one place.

![The Kraken Launcher](launcher.png)

## [Download Kraken Launcher](https://github.com/JohnTheKraken/kraken-launcher/releases/latest/download/KrakenLauncher-Portable.zip)

1. Unpack the whole ZIP into a new folder.
2. Start `Start-KrakenLauncher.bat` on Windows (or `./start-kraken-launcher.sh` on macOS and Linux). There is nothing to install.
3. Pick a game and press **PLAY**. **Project Black** comes pre-bundled and ready to launch.

**Need Node.js?** The portable launcher runs locally on [Node.js 20+](https://nodejs.org/) with zero external downloads or installers.

**Windows says it protected your PC?** The launcher is not signed by a company Windows knows. If you trust it, choose **More info**, then **Run anyway**.

Looking for older versions or release manifests (`update.json`, `games-online.json`)? See **[All Releases](https://github.com/JohnTheKraken/kraken-launcher/releases)**.

## Games

- **Project Black**: isometric 3D sci-fi ARPG combat testing room — slash with a Mono-Edge blade, fire piercing Arc Rails, and fight articulated Chrome Skeletons. [Game page](https://github.com/JohnTheKraken/project-black)

These are early studio builds. Everything stays in the folder you unpack the launcher in: games in `Games`, local data in `Data`, and future update staging in `BUILDS`. To remove a game, delete its folder inside `Games`. To remove the launcher, delete the folder.

The launcher runs locally on your machine. It sends nothing about you or your PC.

<details>
<summary><strong>Building from Source &amp; Wiring New Studio Games</strong></summary>

### Quick Start (Developers)

```bash
gh repo clone JohnTheKraken/kraken-launcher
cd kraken-launcher
npm install
npm run sync:games
npm run dev
```

Open `http://localhost:5174` (Project Black's own dev server runs on `http://localhost:5173` so both can run side-by-side).

### Scripts

- `npm run dev` — Start the launcher dev server (`:5174`)
- `npm run sync:games` — Build & bundle all games declared in `games.manifest.json` into `public/games/`
- `npm run sync:games:local` — Sync only from sibling local checkouts (`../project-black`, etc.)
- `npm run release:pack` — Package `KrakenLauncher-Portable.zip`, `ProjectBlack-Portable.zip`, `update.json`, and `games-online.json` into `release/`
- `npm run build` — Type-check and build the launcher (`dist/`)
- `npm run typecheck` — Run `tsc --noEmit`
- `npm test` — Run the Vitest unit test suite

### Adding Game #2+ to Kraken Games Studio

1. Add a new game entry to `games.manifest.json` (or click **+ Wire Next Game** in the launcher for a copyable JSON template).
2. Add its hero (`16:9`) and cover (`3:4`) art under `public/art/`.
3. Run `npm run sync:games` and `npm run release:pack`.

</details>
