import { formatSessionClock } from '../registry/catalog';
import type {
  GameManifestEntry,
  ResolvedLaunchTarget,
} from '../types/launcher';
import { ICONS } from './icons';

export interface GameStageCallbacks {
  onExit: (gameId: string, elapsedSeconds: number) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class GameStageOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: GameStageCallbacks;
  private activeGame: GameManifestEntry | null = null;
  private activeTarget: ResolvedLaunchTarget | null = null;
  private startedAtMs = 0;
  private clockTimer: number | null = null;
  private barPinned = false;

  constructor(container: HTMLElement, callbacks: GameStageCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public isOpen(): boolean {
    return this.activeGame !== null;
  }

  public toggleBarPinned(): void {
    if (!this.activeGame) {
      return;
    }
    this.barPinned = !this.barPinned;
    const dock = this.container.querySelector('.stage-dock');
    dock?.classList.toggle('is-pinned', this.barPinned);
  }

  public launch(
    game: GameManifestEntry,
    target: ResolvedLaunchTarget,
    options: { autoFullscreen: boolean; showHint: boolean }
  ): void {
    this.stopClock();
    this.activeGame = game;
    this.activeTarget = target;
    this.startedAtMs = Date.now();
    this.barPinned = options.showHint;

    this.container.classList.add('is-active');
    this.container.setAttribute('aria-hidden', 'false');

    this.container.innerHTML = `
      <div class="stage-shell" role="dialog" aria-label="Playing ${escapeHtml(game.title)}">
        <div class="stage-dock ${this.barPinned ? 'is-pinned' : ''}">
          <div class="stage-bar">
            <button type="button" id="btn-stage-exit" class="stage-exit-btn">
              ${ICONS.arrowLeft}
              <span>Library</span>
            </button>
            <div class="stage-divider" aria-hidden="true"></div>
            <div class="stage-identity">
              <span class="stage-title">${escapeHtml(game.title)}</span>
              <span class="stage-source">${escapeHtml(target.sourceLabel)}</span>
            </div>
            <span id="stage-clock" class="stage-clock">00:00</span>
            <div class="stage-divider" aria-hidden="true"></div>
            <div class="stage-tools">
              <button type="button" id="btn-stage-reload" class="stage-icon-btn" title="Reload game">
                ${ICONS.refresh}
              </button>
              <button type="button" id="btn-stage-fullscreen" class="stage-icon-btn" title="Toggle fullscreen">
                ${ICONS.fullscreen}
              </button>
              <a
                id="link-stage-standalone"
                class="stage-icon-btn"
                href="${escapeHtml(target.url)}"
                target="_blank"
                rel="noopener noreferrer"
                title="Open in standalone tab"
              >
                ${ICONS.external}
              </a>
            </div>
          </div>
          <button type="button" id="btn-stage-handle" class="stage-handle" title="Toggle Kraken Launcher bar (Alt+L)">
            <span>KRAKEN</span>
          </button>
        </div>

        <iframe
          id="game-stage-frame"
          class="stage-frame"
          src="${escapeHtml(target.url)}"
          title="${escapeHtml(game.title)}"
          allow="fullscreen; pointer-lock; autoplay; gamepad"
          allowfullscreen
        ></iframe>
      </div>
    `;

    // Unpin hint bar automatically after a short welcome window so the game viewport stays unobstructed
    if (options.showHint) {
      window.setTimeout(() => {
        if (this.activeGame?.id === game.id) {
          this.barPinned = false;
          this.container.querySelector('.stage-dock')?.classList.remove('is-pinned');
        }
      }, 3200);
    }

    const iframe = this.container.querySelector<HTMLIFrameElement>('#game-stage-frame');
    iframe?.addEventListener('load', () => {
      try {
        iframe.contentWindow?.focus();
      } catch {
        // Cross-origin dev servers still accept user clicks normally
      }
    });

    this.container.querySelector('#btn-stage-exit')?.addEventListener('click', () => {
      this.close();
    });

    this.container.querySelector('#btn-stage-handle')?.addEventListener('click', () => {
      this.toggleBarPinned();
    });

    this.container.querySelector('#btn-stage-reload')?.addEventListener('click', () => {
      if (iframe && this.activeTarget) {
        iframe.src = this.activeTarget.url;
      }
    });

    this.container.querySelector('#btn-stage-fullscreen')?.addEventListener('click', () => {
      void this.toggleFullscreen();
    });

    this.clockTimer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - this.startedAtMs) / 1000);
      const clockEl = this.container.querySelector('#stage-clock');
      if (clockEl) {
        clockEl.textContent = formatSessionClock(elapsed);
      }
    }, 1000);

    if (options.autoFullscreen) {
      void this.enterFullscreen();
    }
  }

  public close(): void {
    if (!this.activeGame) {
      return;
    }
    const gameId = this.activeGame.id;
    const elapsedSeconds = Math.max(1, Math.floor((Date.now() - this.startedAtMs) / 1000));

    this.stopClock();
    this.activeGame = null;
    this.activeTarget = null;
    this.barPinned = false;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }

    this.container.classList.remove('is-active');
    this.container.setAttribute('aria-hidden', 'true');
    this.container.innerHTML = '';

    this.callbacks.onExit(gameId, elapsedSeconds);
  }

  private stopClock(): void {
    if (this.clockTimer !== null) {
      window.clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
  }

  private async enterFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await this.container.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked outside direct user gesture
    }
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await this.container.requestFullscreen();
      }
    } catch {
      // Ignore browser fullscreen restrictions
    }
  }
}
