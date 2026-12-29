import { filterGames, formatPlaytime, resolveLaunchTarget } from '../registry/catalog';
import type { DesktopGameState } from '../types/desktop';
import type {
  GameManifestEntry,
  GamePlayStats,
  GameRuntimeStatus,
  LauncherSettings,
} from '../types/launcher';
import { ICONS } from './icons';

export interface AllGamesViewProps {
  games: GameManifestEntry[];
  searchQuery: string;
  isDesktop: boolean;
  statuses: Record<string, GameRuntimeStatus>;
  desktopStates: Record<string, DesktopGameState>;
  playStats: Record<string, GamePlayStats>;
  settings: LauncherSettings;
}

export interface AllGamesViewCallbacks {
  onSelectGame: (gameId: string) => void;
  onQuickPlayOrInstall: (game: GameManifestEntry) => void;
  onSearchChange: (query: string) => void;
  onOpenAddGame: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class AllGamesView {
  private readonly container: HTMLElement;
  private readonly callbacks: AllGamesViewCallbacks;
  private searchInput: HTMLInputElement | null = null;

  constructor(container: HTMLElement, callbacks: AllGamesViewCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public focusSearch(): void {
    this.searchInput?.focus();
    this.searchInput?.select();
  }

  public render(props: AllGamesViewProps): void {
    const filtered = filterGames(props.games, props.searchQuery);
    const wasFocused = document.activeElement === this.searchInput;
    const caret = this.searchInput?.selectionStart ?? props.searchQuery.length;

    const cardsHtml = filtered
      .map((game) => {
        const dState = props.desktopStates[game.id];
        const webTarget = resolveLaunchTarget(game, props.statuses[game.id], props.settings);
        const ready = props.isDesktop ? Boolean(dState?.installed) : webTarget.ready;
        const stats = props.playStats[game.id];
        const version = dState?.installedVersion ?? props.statuses[game.id]?.buildMetadata?.version ?? game.version;

        return `
          <article class="library-card" data-open-game="${escapeHtml(game.id)}">
            <div class="library-card-art">
              <img
                src="${escapeHtml(game.artwork.cover)}"
                alt="${escapeHtml(game.title)} cover"
                onerror="this.onerror=null;this.src='./art/kraken-logo.png';"
              />
              <div class="library-card-overlay">
                <button
                  type="button"
                  class="play-btn play-btn-sm"
                  data-quick-action="${escapeHtml(game.id)}"
                >
                  ${ready ? ICONS.play : ICONS.download}
                  <span>${ready ? 'PLAY' : props.isDesktop ? 'INSTALL' : 'OPEN'}</span>
                </button>
              </div>
            </div>
            <div class="library-card-body">
              <div class="library-card-head">
                <h3>${escapeHtml(game.title)}</h3>
                <span class="status-dot ${ready ? 'is-ready' : 'is-offline'}" aria-hidden="true"></span>
              </div>
              <p class="library-card-meta">${escapeHtml(game.genres.join(' · '))}</p>
              <div class="library-card-foot">
                <span>v${escapeHtml(version)}</span>
                <span>${escapeHtml(formatPlaytime(stats?.totalSeconds ?? 0))}</span>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    this.container.innerHTML = `
      <div class="detail-scroll">
        <div class="catalog-view">
          <header class="catalog-header">
            <div>
              <h1 class="catalog-title">All Studio Games</h1>
              <p class="catalog-subtitle">Kraken Games Studio catalog — installed titles stay in your portable <code>Games/</code> folder.</p>
            </div>
            <div class="catalog-search">
              <span class="sidebar-search-icon">${ICONS.search}</span>
              <input
                id="all-games-search"
                type="search"
                value="${escapeHtml(props.searchQuery)}"
                placeholder="Search games..."
                aria-label="Search games"
              />
            </div>
          </header>

          <div class="library-grid">
            ${cardsHtml}
            <button type="button" id="btn-grid-add-game" class="library-card-add">
              ${ICONS.plus}
              <strong>Wire Next Studio Game</strong>
              <span>Add a manifest entry to expand Kraken Games Studio</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.searchInput = this.container.querySelector('#all-games-search');
    if (this.searchInput) {
      this.searchInput.addEventListener('input', (e) => {
        this.callbacks.onSearchChange((e.target as HTMLInputElement).value);
      });
      if (wasFocused) {
        this.searchInput.focus();
        this.searchInput.setSelectionRange(caret, caret);
      }
    }

    this.container.querySelectorAll<HTMLElement>('[data-open-game]').forEach((card) => {
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('[data-quick-action]')) {
          return;
        }
        const gameId = card.dataset.openGame;
        if (gameId) {
          this.callbacks.onSelectGame(gameId);
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-quick-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gameId = btn.dataset.quickAction;
        const game = props.games.find((g) => g.id === gameId);
        if (game) {
          this.callbacks.onQuickPlayOrInstall(game);
        }
      });
    });

    this.container.querySelector('#btn-grid-add-game')?.addEventListener('click', () => {
      this.callbacks.onOpenAddGame();
    });
  }
}
