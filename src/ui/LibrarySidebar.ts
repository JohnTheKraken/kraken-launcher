import { filterGames, resolveLaunchTarget } from '../registry/catalog';
import type {
  GameManifestEntry,
  GameRuntimeStatus,
  LauncherSettings,
} from '../types/launcher';
import { ICONS } from './icons';

export interface LibrarySidebarProps {
  studioName: string;
  studioGithubUrl: string;
  games: GameManifestEntry[];
  selectedGameId: string;
  searchQuery: string;
  statuses: Record<string, GameRuntimeStatus>;
  settings: LauncherSettings;
  isProbing: boolean;
}

export interface LibrarySidebarCallbacks {
  onSelectGame: (gameId: string) => void;
  onSearchChange: (query: string) => void;
  onOpenSettings: () => void;
  onOpenAddGame: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class LibrarySidebar {
  private readonly container: HTMLElement;
  private readonly callbacks: LibrarySidebarCallbacks;
  private searchInput: HTMLInputElement | null = null;

  constructor(container: HTMLElement, callbacks: LibrarySidebarCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public focusSearch(): void {
    this.searchInput?.focus();
    this.searchInput?.select();
  }

  public render(props: LibrarySidebarProps): void {
    const filtered = filterGames(props.games, props.searchQuery);
    const activeElementWasSearch =
      document.activeElement !== null && document.activeElement === this.searchInput;
    const selectionStart = this.searchInput?.selectionStart ?? props.searchQuery.length;

    const listMarkup =
      filtered.length === 0
        ? `<div class="sidebar-empty">No games matching "${escapeHtml(props.searchQuery)}"</div>`
        : filtered
            .map((game) => {
              const isSelected = game.id === props.selectedGameId;
              const status = props.statuses[game.id];
              const target = resolveLaunchTarget(game, status, props.settings);
              const stateClass = props.isProbing && !status
                ? 'is-checking'
                : target.ready
                  ? 'is-ready'
                  : 'is-offline';
              const versionLabel = status?.buildMetadata?.version ?? game.version;

              return `
                <button
                  type="button"
                  id="library-item-${escapeHtml(game.id)}"
                  class="library-item ${isSelected ? 'is-active' : ''}"
                  data-game-id="${escapeHtml(game.id)}"
                  aria-current="${isSelected ? 'page' : 'false'}"
                >
                  <img
                    class="library-item-cover"
                    src="${escapeHtml(game.artwork.cover)}"
                    alt="${escapeHtml(game.title)} cover art"
                    loading="lazy"
                  />
                  <span class="library-item-meta">
                    <span class="library-item-title">${escapeHtml(game.title)}</span>
                    <span class="library-item-sub">
                      <span class="status-dot ${stateClass}" aria-hidden="true"></span>
                      <span>v${escapeHtml(versionLabel)} · ${escapeHtml(
                        target.ready ? (target.mode === 'dev' ? 'Dev' : 'Ready') : 'Sync needed'
                      )}</span>
                    </span>
                  </span>
                </button>
              `;
            })
            .join('');

    this.container.innerHTML = `
      <div class="sidebar-inner">
        <div class="brand-header">
          <div class="brand-mark">${ICONS.krakenMark}</div>
          <div class="brand-copy">
            <span class="brand-title">KRAKEN</span>
            <span class="brand-studio">${escapeHtml(props.studioName)}</span>
          </div>
        </div>

        <div class="sidebar-search">
          <span class="sidebar-search-icon">${ICONS.search}</span>
          <input
            id="library-search-input"
            type="search"
            value="${escapeHtml(props.searchQuery)}"
            placeholder="Filter library"
            aria-label="Filter game library"
            autocomplete="off"
          />
          <kbd class="search-kbd">/</kbd>
        </div>

        <div class="sidebar-section-label">
          <span>LIBRARY</span>
          <span class="sidebar-count">${filtered.length}</span>
        </div>

        <nav class="library-list" aria-label="Installed and registered games">
          ${listMarkup}
        </nav>

        <div class="sidebar-add-wrap">
          <button type="button" id="btn-register-game" class="sidebar-add-btn">
            ${ICONS.plus}
            <span>Wire Next Game</span>
          </button>
        </div>

        <footer class="sidebar-footer">
          <button type="button" id="btn-launcher-settings" class="sidebar-footer-btn">
            ${ICONS.settings}
            <span>Settings</span>
          </button>
          <a
            id="link-studio-github"
            class="sidebar-footer-link"
            href="${escapeHtml(props.studioGithubUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            title="Open ${escapeHtml(props.studioName)} on GitHub"
            aria-label="Open ${escapeHtml(props.studioName)} on GitHub"
          >
            ${ICONS.github}
          </a>
        </footer>
      </div>
    `;

    this.searchInput = this.container.querySelector('#library-search-input');
    if (this.searchInput) {
      this.searchInput.addEventListener('input', (event) => {
        const value = (event.target as HTMLInputElement).value;
        this.callbacks.onSearchChange(value);
      });
      if (activeElementWasSearch) {
        this.searchInput.focus();
        this.searchInput.setSelectionRange(selectionStart, selectionStart);
      }
    }

    this.container.querySelectorAll<HTMLButtonElement>('.library-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gameId = btn.dataset.gameId;
        if (gameId) {
          this.callbacks.onSelectGame(gameId);
        }
      });
    });

    this.container.querySelector('#btn-register-game')?.addEventListener('click', () => {
      this.callbacks.onOpenAddGame();
    });

    this.container.querySelector('#btn-launcher-settings')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings();
    });
  }
}
