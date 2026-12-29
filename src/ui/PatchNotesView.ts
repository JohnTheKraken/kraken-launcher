import type { GameManifestEntry } from '../types/launcher';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class PatchNotesView {
  private readonly container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public render(games: GameManifestEntry[], launcherVersion: string): void {
    const entriesHtml = games
      .flatMap((game) =>
        game.releaseNotes.map(
          (note) => `
            <article class="patch-card">
              <div class="patch-card-meta">
                <span class="patch-game-tag">${escapeHtml(game.title)}</span>
                <span class="release-version">v${escapeHtml(note.version)}</span>
                <span class="release-date">${escapeHtml(note.date)}</span>
              </div>
              <h2 class="patch-card-title">${escapeHtml(note.headline)}</h2>
              <ul class="release-list">
                ${note.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
              </ul>
            </article>
          `
        )
      )
      .join('');

    this.container.innerHTML = `
      <div class="detail-scroll">
        <div class="catalog-view">
          <header class="catalog-header">
            <div>
              <h1 class="catalog-title">Studio Patch Notes</h1>
              <p class="catalog-subtitle">Kraken Launcher v${escapeHtml(launcherVersion)} &amp; Kraken Games Studio build history.</p>
            </div>
          </header>

          <div class="patch-feed">
            <article class="patch-card">
              <div class="patch-card-meta">
                <span class="patch-game-tag">Kraken Launcher</span>
                <span class="release-version">v${escapeHtml(launcherVersion)}</span>
                <span class="release-date">Desktop Client</span>
              </div>
              <h2 class="patch-card-title">Standalone Desktop Client &amp; Native Game Window</h2>
              <ul class="release-list">
                <li>Standalone Battle.net-inspired desktop launcher (KrakenLauncher.exe) with custom frameless window chrome and top game favorites shelf.</li>
                <li>One-click Install, Update, Uninstall, and Show in Explorer backed by GitHub Releases (update.json) and portable Games/, Data/, and BUILDS/ folders.</li>
                <li>Launches Project Black in its own dedicated native 3D game window with automatic session playtime tracking.</li>
              </ul>
            </article>
            ${entriesHtml}
          </div>
        </div>
      </div>
    `;
  }
}
