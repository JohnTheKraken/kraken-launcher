import { resolveLaunchTarget } from '../registry/catalog';
import type {
  DesktopGameState,
  DownloadProgressEvent,
  LauncherUpdateInfo,
} from '../types/desktop';
import type {
  GameManifestEntry,
  GameRuntimeStatus,
  LauncherSettings,
} from '../types/launcher';
import { ICONS } from './icons';

export type ActiveNavTab = 'game' | 'all-games' | 'patch-notes';

export interface DesktopChromeProps {
  studioName: string;
  studioGithubUrl: string;
  launcherVersion: string;
  isDesktop: boolean;
  isMaximized: boolean;
  activeTab: ActiveNavTab;
  games: GameManifestEntry[];
  selectedGameId: string;
  statuses: Record<string, GameRuntimeStatus>;
  desktopStates: Record<string, DesktopGameState>;
  settings: LauncherSettings;
  launcherUpdate: LauncherUpdateInfo | null;
  launcherUpdateProgress: DownloadProgressEvent | null;
  discoveredGameIds: string[];
  isCheckingUpdates: boolean;
}

export interface DesktopChromeCallbacks {
  onSelectTab: (tab: ActiveNavTab) => void;
  onSelectGame: (gameId: string) => void;
  onCheckUpdates: () => void;
  onUpdateLauncher: () => void;
  onOpenUpdaterLog: () => void;
  onDismissDiscovery: () => void;
  onOpenSettings: () => void;
  onOpenAddGame: () => void;
  onOpenPortableRoot: () => void;
  onOpenExternal: (url: string) => void;
  onWindowMinimize: () => void;
  onWindowToggleMaximize: () => void;
  onWindowClose: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSpeed(bytesPerSec: number | undefined): string {
  if (!bytesPerSec || bytesPerSec <= 0) {
    return '';
  }
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) {
    return ` · ${mb.toFixed(1)} MB/s`;
  }
  return ` · ${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export class DesktopChrome {
  private readonly container: HTMLElement;
  private readonly callbacks: DesktopChromeCallbacks;

  constructor(container: HTMLElement, callbacks: DesktopChromeCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public render(props: DesktopChromeProps): void {
    const favoritesHtml = props.games
      .map((game) => {
        const isActive = props.activeTab === 'game' && game.id === props.selectedGameId;
        const dState = props.desktopStates[game.id];
        const webTarget = resolveLaunchTarget(game, props.statuses[game.id], props.settings);
        const ready = props.isDesktop ? Boolean(dState?.installed) : webTarget.ready;
        const hasUpdate = Boolean(dState?.updateAvailable);
        const isPlaying = Boolean(dState?.isPlaying);
        const dotClass = isPlaying
          ? 'is-playing'
          : hasUpdate
            ? 'is-update'
            : ready
              ? 'is-ready'
              : 'is-offline';

        return `
          <button
            type="button"
            id="fav-game-${escapeHtml(game.id)}"
            class="bnet-fav-tile ${isActive ? 'is-active' : ''}"
            data-game-id="${escapeHtml(game.id)}"
            title="${escapeHtml(game.title)}"
          >
            <img
              class="bnet-fav-icon"
              src="${escapeHtml(game.artwork.cover)}"
              alt="${escapeHtml(game.title)}"
              onerror="this.onerror=null;this.src='./art/kraken-logo.png';"
            />
            <span class="bnet-fav-label">${escapeHtml(game.title)}</span>
            <span class="status-dot ${dotClass}" aria-hidden="true"></span>
          </button>
        `;
      })
      .join('');

    let bannerHtml = '';
    const upd = props.launcherUpdate;
    if (upd?.updateAvailable) {
      const phase = upd.phase ?? 'available';
      const pct = upd.percent ?? props.launcherUpdateProgress?.percent ?? 0;
      const ver = upd.latestVersion ?? '';
      if (phase === 'downloading' || phase === 'staging') {
        const speedText =
          phase === 'downloading'
            ? formatSpeed(upd.bytesPerSecond ?? props.launcherUpdateProgress?.bytesPerSecond)
            : '';
        const text =
          phase === 'staging'
            ? `Preparing Kraken Launcher v${ver}…`
            : `Downloading Kraken Launcher v${ver} (${pct}%${speedText})`;
        bannerHtml = `
          <div class="bnet-status-banner is-info" role="status">
            <div class="bnet-banner-copy">
              <span>${escapeHtml(text)}</span>
              <div class="bnet-banner-progress"><div style="width:${Math.max(4, pct)}%"></div></div>
            </div>
          </div>
        `;
      } else if (phase === 'ready') {
        bannerHtml = `
          <div class="bnet-status-banner is-ready" role="status">
            <span>Kraken Launcher <strong>v${escapeHtml(ver)}</strong> is downloaded and ready. Your Games/ and Data/ folders are preserved.</span>
            <button type="button" id="btn-banner-restart" class="bnet-banner-btn is-gold">
              ${ICONS.refresh}
              <span>Restart to Update</span>
            </button>
          </div>
        `;
      } else if (phase === 'error') {
        bannerHtml = `
          <div class="bnet-status-banner is-error" role="alert">
            <span>Launcher update to v${escapeHtml(ver)} failed: ${escapeHtml(upd.errorMessage || 'Network or file error')}</span>
            <div class="bnet-banner-actions">
              <button type="button" id="btn-banner-retry" class="bnet-banner-btn">Retry Update</button>
              ${
                props.isDesktop
                  ? '<button type="button" id="btn-banner-log" class="bnet-banner-btn">Open Log</button>'
                  : ''
              }
            </div>
          </div>
        `;
      }
    } else if (props.discoveredGameIds.length > 0) {
      const discoveredTitles = props.discoveredGameIds
        .map((id) => props.games.find((g) => g.id === id)?.title ?? id)
        .join(', ');
      const firstId = props.discoveredGameIds[0];
      bannerHtml = `
        <div class="bnet-status-banner is-ready" role="status">
          <span>New Kraken Games Studio title added automatically: <strong>${escapeHtml(discoveredTitles)}</strong></span>
          <div class="bnet-banner-actions">
            <button type="button" id="btn-banner-view-game" class="bnet-banner-btn is-gold" data-game-id="${escapeHtml(firstId)}">
              View Game
            </button>
            <button type="button" id="btn-banner-dismiss" class="bnet-banner-btn" aria-label="Dismiss notice">
              ${ICONS.close}
            </button>
          </div>
        </div>
      `;
    }

    this.container.innerHTML = `
      <header class="bnet-titlebar">
        <div class="bnet-titlebar-left">
          <button type="button" id="btn-brand-home" class="bnet-brand" title="${escapeHtml(props.studioName)}">
            <img class="bnet-brand-logo" src="./art/kraken-logo.png" alt="Kraken Games Studio" />
            <span class="bnet-brand-name">KRAKEN</span>
          </button>

          <nav class="bnet-nav" aria-label="Primary navigation">
            <button
              type="button"
              id="nav-tab-game"
              class="bnet-nav-tab ${props.activeTab === 'game' ? 'is-active' : ''}"
            >
              Games
            </button>
            <button
              type="button"
              id="nav-tab-all"
              class="bnet-nav-tab ${props.activeTab === 'all-games' ? 'is-active' : ''}"
            >
              All Games
            </button>
            <button
              type="button"
              id="nav-tab-notes"
              class="bnet-nav-tab ${props.activeTab === 'patch-notes' ? 'is-active' : ''}"
            >
              Patch Notes
            </button>
          </nav>
        </div>

        <div class="bnet-titlebar-right">
          ${
            props.launcherUpdate?.updateAvailable
              ? (() => {
                  const info = props.launcherUpdate;
                  const phase = info.phase ?? 'available';
                  const pct = info.percent ?? props.launcherUpdateProgress?.percent ?? 0;
                  const busy =
                    phase === 'downloading' || phase === 'staging' || phase === 'restarting';
                  const ready = phase === 'ready';
                  const ver = info.latestVersion ?? '';
                  const label =
                    phase === 'downloading'
                      ? `Downloading v${ver}… ${pct}%`
                      : phase === 'staging'
                        ? `Preparing v${ver}…`
                        : phase === 'ready'
                          ? `Restart to Update (v${ver})`
                          : phase === 'restarting'
                            ? 'Restarting…'
                            : phase === 'error'
                              ? `Retry Update v${ver}`
                              : `Update to v${ver}`;
                  const title = ready
                    ? `Kraken Launcher v${ver} is downloaded and ready. Click to restart and apply update.`
                    : `Download & install Kraken Launcher v${ver} inside the launcher`;
                  return `
                    <button
                      type="button"
                      id="btn-launcher-update"
                      class="bnet-update-chip ${ready ? 'is-ready' : ''}"
                      title="${escapeHtml(title)}"
                      ${busy ? 'disabled' : ''}
                    >
                      ${ready ? ICONS.refresh : ICONS.download}
                      <span>${escapeHtml(label)}</span>
                    </button>
                  `;
                })()
              : ''
          }

          <button
            type="button"
            id="btn-check-updates"
            class="bnet-chrome-btn ${props.isCheckingUpdates ? 'is-spinning' : ''}"
            title="Sync new studio games & check for updates"
            aria-label="Check for updates"
          >
            ${ICONS.refresh}
          </button>

          ${
            props.isDesktop
              ? `
                <button
                  type="button"
                  id="btn-open-root-folder"
                  class="bnet-chrome-btn"
                  title="Open Kraken Launcher folder (Games / Data / BUILDS)"
                  aria-label="Open launcher folder"
                >
                  ${ICONS.folder}
                </button>
              `
              : ''
          }

          <button
            type="button"
            id="btn-launcher-settings"
            class="bnet-chrome-btn"
            title="Launcher Settings"
            aria-label="Launcher Settings"
          >
            ${ICONS.settings}
          </button>

          <a
            id="link-studio-github"
            class="bnet-chrome-btn"
            href="${escapeHtml(props.studioGithubUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            title="${escapeHtml(props.studioName)} on GitHub"
            aria-label="Open ${escapeHtml(props.studioName)} on GitHub"
          >
            ${ICONS.github}
          </a>

          <span class="bnet-version-tag">v${escapeHtml(props.launcherVersion)}</span>

          ${
            props.isDesktop
              ? `
                <div class="bnet-win-controls" aria-label="Window controls">
                  <button type="button" id="btn-win-min" class="win-btn" aria-label="Minimize">
                    ${ICONS.winMinimize}
                  </button>
                  <button type="button" id="btn-win-max" class="win-btn" aria-label="${props.isMaximized ? 'Restore' : 'Maximize'}">
                    ${props.isMaximized ? ICONS.winRestore : ICONS.winMaximize}
                  </button>
                  <button type="button" id="btn-win-close" class="win-btn win-btn-close" aria-label="Close">
                    ${ICONS.winClose}
                  </button>
                </div>
              `
              : ''
          }
        </div>
      </header>

      <div class="bnet-favbar" role="region" aria-label="Game quick switcher">
        <button
          type="button"
          id="btn-fav-all-games"
          class="bnet-fav-all ${props.activeTab === 'all-games' ? 'is-active' : ''}"
          title="All Games"
        >
          ${ICONS.grid}
          <span>All Games</span>
        </button>

        <div class="bnet-fav-divider" aria-hidden="true"></div>

        <div class="bnet-fav-list">
          ${favoritesHtml}
          <button
            type="button"
            id="btn-register-game"
            class="bnet-fav-add"
            title="Wire next Kraken Games Studio title"
          >
            ${ICONS.plus}
            <span>Add Game</span>
          </button>
        </div>

        <div class="bnet-studio-badge">${escapeHtml(props.studioName)}</div>
      </div>

      ${bannerHtml}
    `;

    this.container.querySelector('#btn-brand-home')?.addEventListener('click', () => {
      this.callbacks.onSelectTab('game');
    });
    this.container.querySelector('#nav-tab-game')?.addEventListener('click', () => {
      this.callbacks.onSelectTab('game');
    });
    this.container.querySelector('#nav-tab-all')?.addEventListener('click', () => {
      this.callbacks.onSelectTab('all-games');
    });
    this.container.querySelector('#nav-tab-notes')?.addEventListener('click', () => {
      this.callbacks.onSelectTab('patch-notes');
    });
    this.container.querySelector('#btn-fav-all-games')?.addEventListener('click', () => {
      this.callbacks.onSelectTab('all-games');
    });

    this.container.querySelectorAll<HTMLButtonElement>('.bnet-fav-tile').forEach((btn) => {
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
    this.container.querySelector('#btn-check-updates')?.addEventListener('click', () => {
      this.callbacks.onCheckUpdates();
    });
    this.container.querySelector('#btn-launcher-settings')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings();
    });
    this.container.querySelector('#btn-open-root-folder')?.addEventListener('click', () => {
      this.callbacks.onOpenPortableRoot();
    });

    this.container.querySelector('#btn-launcher-update')?.addEventListener('click', () => {
      this.callbacks.onUpdateLauncher();
    });
    this.container.querySelector('#btn-banner-restart')?.addEventListener('click', () => {
      this.callbacks.onUpdateLauncher();
    });
    this.container.querySelector('#btn-banner-retry')?.addEventListener('click', () => {
      this.callbacks.onUpdateLauncher();
    });
    this.container.querySelector('#btn-banner-log')?.addEventListener('click', () => {
      this.callbacks.onOpenUpdaterLog();
    });

    const viewDiscoveredBtn =
      this.container.querySelector<HTMLButtonElement>('#btn-banner-view-game');
    viewDiscoveredBtn?.addEventListener('click', () => {
      const gameId = viewDiscoveredBtn.dataset.gameId;
      this.callbacks.onDismissDiscovery();
      if (gameId) {
        this.callbacks.onSelectGame(gameId);
      }
    });
    this.container.querySelector('#btn-banner-dismiss')?.addEventListener('click', () => {
      this.callbacks.onDismissDiscovery();
    });

    this.container.querySelector('#btn-win-min')?.addEventListener('click', () => {
      this.callbacks.onWindowMinimize();
    });
    this.container.querySelector('#btn-win-max')?.addEventListener('click', () => {
      this.callbacks.onWindowToggleMaximize();
    });
    this.container.querySelector('#btn-win-close')?.addEventListener('click', () => {
      this.callbacks.onWindowClose();
    });
  }
}
