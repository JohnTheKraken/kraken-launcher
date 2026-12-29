import { ICONS } from './icons';

const MANIFEST_SNIPPET = `{
  "id": "my-next-game",
  "title": "My Next Game",
  "subtitle": "Vertical Slice",
  "tagline": "Short one-line pitch for the hero banner.",
  "description": "Full game overview shown in the Kraken Launcher detail view.",
  "version": "0.1.0",
  "stage": "Prototype",
  "genres": ["Action", "3D"],
  "players": "Single-Player",
  "engine": "Vite · TypeScript",
  "repository": {
    "owner": "JohnTheKraken",
    "repo": "my-next-game",
    "branch": "main",
    "url": "https://github.com/JohnTheKraken/my-next-game",
    "localSiblingPath": "../my-next-game"
  },
  "launch": {
    "bundledPath": "./games/my-next-game/index.html",
    "buildMetadataPath": "./games/my-next-game/.launcher-build.json",
    "devUrl": "http://localhost:5175",
    "buildCommand": "npx vite build --base=./",
    "distDir": "dist"
  },
  "artwork": {
    "hero": "./art/my-next-game-hero.jpg",
    "cover": "./art/my-next-game-cover.jpg",
    "accentColor": "#e8c547"
  },
  "controls": [],
  "releaseNotes": []
}`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class AddGameModal {
  private readonly container: HTMLElement;
  private openState = false;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(): void {
    this.openState = true;
    this.container.classList.add('is-open');
    this.container.setAttribute('aria-hidden', 'false');

    this.container.innerHTML = `
      <div class="modal-backdrop" data-close-modal="true">
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="add-game-title">
          <header class="modal-header">
            <div>
              <h2 id="add-game-title">Wire Your Next Game</h2>
              <p class="modal-subtitle">Kraken Launcher is manifest-driven — every game is a single entry in <code>games.manifest.json</code>.</p>
            </div>
            <button type="button" id="btn-close-add-game" class="icon-btn" aria-label="Close guide">
              ${ICONS.close}
            </button>
          </header>

          <div class="modal-body">
            <ol class="guide-steps">
              <li>
                <strong>1. Add an entry to <code>games.manifest.json</code></strong>
                <p>Drop your repository coordinates, artwork paths (under <code>public/art/</code>), and launch config into the <code>games</code> array.</p>
              </li>
              <li>
                <strong>2. Sync and bundle</strong>
                <p>Run <code>npm run sync:games</code> — it builds from a sibling checkout if present, or clones directly from <code>JohnTheKraken/&lt;repo&gt;</code>, and outputs into <code>public/games/&lt;id&gt;/</code>.</p>
              </li>
              <li>
                <strong>3. Launch directly from the sidebar</strong>
                <p>The new title appears automatically with live build telemetry, playtime tracking, and full-viewport play.</p>
              </li>
            </ol>

            <div class="snippet-header">
              <span>Manifest entry template</span>
              <button type="button" id="btn-copy-snippet" class="copy-btn">
                ${ICONS.copy}
                <span>Copy JSON</span>
              </button>
            </div>
            <pre class="code-snippet"><code>${escapeHtml(MANIFEST_SNIPPET)}</code></pre>
          </div>

          <footer class="modal-footer">
            <button type="button" id="btn-done-add-game" class="play-btn play-btn-sm">Done</button>
          </footer>
        </div>
      </div>
    `;

    this.container.querySelector('.modal-backdrop')?.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).dataset.closeModal === 'true') {
        this.close();
      }
    });

    this.container.querySelector('#btn-close-add-game')?.addEventListener('click', () => {
      this.close();
    });

    this.container.querySelector('#btn-done-add-game')?.addEventListener('click', () => {
      this.close();
    });

    const copyBtn = this.container.querySelector<HTMLButtonElement>('#btn-copy-snippet');
    copyBtn?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(MANIFEST_SNIPPET);
        const span = copyBtn.querySelector('span');
        if (span) {
          span.textContent = 'Copied';
          setTimeout(() => {
            span.textContent = 'Copy JSON';
          }, 1600);
        }
      } catch {
        // Ignore clipboard errors
      }
    });
  }

  public close(): void {
    if (!this.openState) {
      return;
    }
    this.openState = false;
    this.container.classList.remove('is-open');
    this.container.setAttribute('aria-hidden', 'true');
    this.container.innerHTML = '';
  }
}
