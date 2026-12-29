import {
  formatPlaytime,
  getEffectiveSourceMode,
  resolveLaunchTarget,
} from '../registry/catalog';
import type { DesktopGameState, DownloadProgressEvent } from '../types/desktop';
import type {
  GameManifestEntry,
  GamePlayStats,
  GameRuntimeStatus,
  LauncherSettings,
  LaunchSourceMode,
} from '../types/launcher';
import { ICONS } from './icons';

export interface GameDetailViewProps {
  game: GameManifestEntry;
  isDesktop: boolean;
  desktopState: DesktopGameState | undefined;
  downloadProgress: DownloadProgressEvent | null;
  status: GameRuntimeStatus | undefined;
  stats: GamePlayStats;
  settings: LauncherSettings;
  isProbing: boolean;
}

export interface GameDetailViewCallbacks {
  onPrimaryAction: (game: GameManifestEntry) => void;
  onCheckUpdates: (gameId: string) => void;
  onQuickSourceChange: (gameId: string, mode: LaunchSourceMode) => void;
  onOpenGameSettings: (gameId: string) => void;
  onOpenGameFolder: (gameId: string) => void;
  onUninstallGame: (gameId: string) => void;
  onOpenExternal: (url: string) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDateLabel(iso: string | null): string {
  if (!iso) {
    return 'Never';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown';
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export class GameDetailView {
  private readonly container: HTMLElement;
  private readonly callbacks: GameDetailViewCallbacks;
  private menuOpen = false;
  private readonly onDocClick: (event: MouseEvent) => void;

  constructor(container: HTMLElement, callbacks: GameDetailViewCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.onDocClick = (event: MouseEvent) => {
      if (this.menuOpen && !(event.target as HTMLElement).closest('.bnet-gear-wrap')) {
        this.menuOpen = false;
        this.container.querySelector('.bnet-gear-menu')?.classList.remove('is-open');
        this.container.querySelector('#btn-game-options')?.setAttribute('aria-expanded', 'false');
      }
    };
    document.addEventListener('click', this.onDocClick);
  }

  public render(props: GameDetailViewProps): void {
    const { game, isDesktop, desktopState, downloadProgress, status, stats, settings, isProbing } =
      props;
    const activeMode = getEffectiveSourceMode(game.id, settings);
    const webTarget = resolveLaunchTarget(game, status, settings);
    const buildMeta = status?.buildMetadata ?? null;

    const isDownloading =
      downloadProgress !== null &&
      (downloadProgress.phase === 'downloading' || downloadProgress.phase === 'extracting');
    const isPlaying = Boolean(desktopState?.isPlaying);
    const isInstalled = isDesktop ? Boolean(desktopState?.installed) : webTarget.ready;
    const updateAvailable = isDesktop && Boolean(desktopState?.updateAvailable);

    const displayVersion =
      desktopState?.installedVersion ?? buildMeta?.version ?? game.version;
    const trackedBranch =
      desktopState?.installedBranch ?? buildMeta?.branch ?? game.repository.branch;
    const trackedCommit =
      desktopState?.installedCommit ?? buildMeta?.commit ?? (isInstalled ? 'release' : 'Not installed');

    let primaryLabel = 'PLAY';
    let primaryIcon: string = ICONS.play;
    let primaryClass = 'bnet-play-btn';
    let primaryDisabled = false;

    if (isDownloading) {
      primaryLabel =
        downloadProgress.phase === 'extracting' ? 'INSTALLING…' : `UPDATING ${downloadProgress.percent}%`;
      primaryIcon = ICONS.download;
      primaryClass = 'bnet-play-btn is-busy';
      primaryDisabled = true;
    } else if (isPlaying) {
      primaryLabel = 'PLAYING NOW';
      primaryIcon = ICONS.play;
      primaryClass = 'bnet-play-btn is-playing';
      primaryDisabled = true;
    } else if (isDesktop && (activeMode === 'auto' || activeMode === 'bundled') && !isInstalled) {
      if (desktopState && !desktopState.releaseAvailable) {
        primaryLabel = 'NO RELEASE YET';
        primaryIcon = ICONS.github;
        primaryClass = 'bnet-play-btn is-busy';
        primaryDisabled = true;
      } else {
        primaryLabel = 'INSTALL';
        primaryIcon = ICONS.download;
      }
    } else if (updateAvailable && (activeMode === 'auto' || activeMode === 'bundled')) {
      primaryLabel = `UPDATE v${desktopState?.latestVersion ?? ''}`;
      primaryIcon = ICONS.download;
      primaryClass = 'bnet-play-btn is-update';
    } else if (!isDesktop && !webTarget.ready) {
      primaryLabel = 'LAUNCH';
      primaryClass = 'bnet-play-btn is-unready';
    }

    const statusDotClass = isPlaying
      ? 'is-playing'
      : isDownloading || (isProbing && !status && !desktopState)
        ? 'is-checking'
        : updateAvailable
          ? 'is-update'
          : isInstalled
            ? 'is-ready'
            : 'is-offline';

    const statusLine = isPlaying
      ? 'Running in native game window'
      : isDownloading
        ? downloadProgress.message ??
          `Downloading ${downloadProgress.percent}%${
            downloadProgress.bytesPerSecond > 0
              ? ` · ${formatBytes(downloadProgress.bytesPerSecond)}/s`
              : ''
          }`
        : downloadProgress?.phase === 'error'
          ? `Install error: ${downloadProgress.message ?? 'Download failed'}`
          : updateAvailable
            ? `Update v${desktopState?.latestVersion} available on GitHub`
            : isInstalled
              ? isDesktop
                ? `Installed · v${displayVersion} · Games/${game.id}`
                : `Ready · ${webTarget.sourceLabel}`
              : isDesktop
                ? desktopState && !desktopState.releaseAvailable
                  ? `Detected on GitHub · Publish a release on ${game.repository.owner}/${game.repository.repo} to install`
                  : `Ready to download · Click INSTALL to get v${desktopState?.latestVersion ?? displayVersion}`
                : 'Local build not synced yet';

    const controlsHtml = game.controls
      .map(
        (binding) => `
          <div class="control-row">
            <kbd class="control-key">${escapeHtml(binding.keys)}</kbd>
            <span class="control-action">${escapeHtml(binding.action)}</span>
          </div>
        `
      )
      .join('');

    const notesHtml = game.releaseNotes
      .map(
        (note) => `
          <article class="bnet-news-card">
            <div class="release-entry-head">
              <span class="release-version">v${escapeHtml(note.version)}</span>
              <span class="release-date">${escapeHtml(note.date)}</span>
            </div>
            <h3 class="release-headline">${escapeHtml(note.headline)}</h3>
            <ul class="release-list">
              ${note.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
            </ul>
          </article>
        `
      )
      .join('');

    this.container.innerHTML = `
      <div class="detail-scroll">
        <section class="bnet-hero" aria-label="${escapeHtml(game.title)} showcase">
          <div
            class="hero-backdrop"
            style="background-image: url('${escapeHtml(game.artwork.hero)}')"
            role="img"
            aria-label="${escapeHtml(game.title)} key art"
          ></div>
          <div class="hero-scrim" aria-hidden="true"></div>

          <div class="bnet-hero-body">
            <div class="bnet-hero-copy">
              <div class="hero-meta-line">
                <span>${escapeHtml(game.stage.toUpperCase())}</span>
                <span class="meta-dot">·</span>
                <span>${escapeHtml(game.genres.join(' / '))}</span>
                <span class="meta-dot">·</span>
                <span>${escapeHtml(game.players)}</span>
              </div>
              <h1 class="hero-title">${escapeHtml(game.title)}</h1>
              <p class="hero-tagline">${escapeHtml(game.tagline)}</p>
            </div>

            <div class="bnet-launch-footer">
              <div class="bnet-launch-dock">
                <div class="bnet-version-row">
                  <label class="bnet-version-label" for="select-launch-source">GAME VERSION</label>
                  <select id="select-launch-source" class="bnet-source-select" aria-label="Game version and launch source">
                    <option value="auto" ${activeMode === 'auto' ? 'selected' : ''}>
                      ${isInstalled ? `${game.title} (v${escapeHtml(displayVersion)})` : `${game.title} (Auto)`}
                    </option>
                    <option value="bundled" ${activeMode === 'bundled' ? 'selected' : ''}>Installed Build (Games/${escapeHtml(game.id)})</option>
                    <option value="dev" ${activeMode === 'dev' ? 'selected' : ''}>Live Dev Server (:5173)</option>
                    <option value="custom" ${activeMode === 'custom' ? 'selected' : ''}>Custom URL</option>
                  </select>
                </div>

                <div class="bnet-play-row">
                  <button
                    type="button"
                    id="btn-play-game"
                    class="${primaryClass}"
                    ${primaryDisabled ? 'disabled' : ''}
                  >
                    ${primaryIcon}
                    <span>${escapeHtml(primaryLabel)}</span>
                  </button>

                  <div class="bnet-gear-wrap">
                    <button
                      type="button"
                      id="btn-game-options"
                      class="bnet-gear-btn"
                      title="Game options"
                      aria-label="Game options"
                      aria-haspopup="menu"
                      aria-expanded="${this.menuOpen ? 'true' : 'false'}"
                    >
                      ${ICONS.settings}
                    </button>

                    <div class="bnet-gear-menu ${this.menuOpen ? 'is-open' : ''}" role="menu">
                      <button type="button" id="menu-check-updates" class="gear-menu-item" role="menuitem">
                        ${ICONS.refresh}
                        <span>Check for Updates</span>
                      </button>
                      ${
                        isDesktop
                          ? `
                            <button type="button" id="menu-open-folder" class="gear-menu-item" role="menuitem">
                              ${ICONS.folder}
                              <span>Show in Explorer</span>
                            </button>
                          `
                          : ''
                      }
                      <button type="button" id="menu-configure" class="gear-menu-item" role="menuitem">
                        ${ICONS.sliders}
                        <span>Game Settings &amp; URL</span>
                      </button>
                      <button type="button" id="menu-open-repo" class="gear-menu-item" role="menuitem">
                        ${ICONS.github}
                        <span>Game Page on GitHub</span>
                      </button>
                      ${
                        isDesktop && isInstalled
                          ? `
                            <div class="gear-menu-sep" role="separator"></div>
                            <button type="button" id="menu-uninstall" class="gear-menu-item is-danger" role="menuitem">
                              ${ICONS.trash}
                              <span>Uninstall ${escapeHtml(game.title)}</span>
                            </button>
                          `
                          : ''
                      }
                    </div>
                  </div>
                </div>

                ${
                  isDownloading
                    ? `
                      <div class="bnet-progress-wrap" role="progressbar" aria-valuenow="${downloadProgress.percent}" aria-valuemin="0" aria-valuemax="100">
                        <div class="bnet-progress-track">
                          <div class="bnet-progress-fill" style="width: ${downloadProgress.percent}%"></div>
                        </div>
                      </div>
                    `
                    : ''
                }

                <div class="runtime-strip">
                  <span class="status-dot ${statusDotClass}" aria-hidden="true"></span>
                  <span class="runtime-strip-label">${escapeHtml(statusLine)}</span>
                </div>
              </div>

              <div class="bnet-hero-stats">
                <div class="hero-stat-pill">
                  <span class="hero-stat-k">PLAYTIME</span>
                  <span class="hero-stat-v">${escapeHtml(formatPlaytime(stats.totalSeconds))}</span>
                </div>
                <div class="hero-stat-pill">
                  <span class="hero-stat-k">VERSION</span>
                  <span class="hero-stat-v">v${escapeHtml(displayVersion)}</span>
                </div>
                <div class="hero-stat-pill">
                  <span class="hero-stat-k">SESSIONS</span>
                  <span class="hero-stat-v">${stats.sessions}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="detail-body">
          <div class="detail-primary">
            <section class="editorial-block">
              <h2 class="section-heading">Overview</h2>
              <p class="overview-copy">${escapeHtml(game.description)}</p>
            </section>

            <section class="editorial-block">
              <h2 class="section-heading">Latest Patch Notes</h2>
              <div class="bnet-news-grid">
                ${notesHtml}
              </div>
            </section>

            <section class="editorial-block">
              <h2 class="section-heading">Controls &amp; Combat Reference</h2>
              <div class="controls-grid">
                ${controlsHtml}
              </div>
            </section>
          </div>

          <aside class="detail-sidebar" aria-label="Install details and telemetry">
            <section class="spec-sheet">
              <h2 class="section-heading">Play Session</h2>
              <dl class="spec-list">
                <div class="spec-row">
                  <dt>Total Playtime</dt>
                  <dd class="spec-mono">${escapeHtml(formatPlaytime(stats.totalSeconds))}</dd>
                </div>
                <div class="spec-row">
                  <dt>Sessions</dt>
                  <dd class="spec-mono">${stats.sessions}</dd>
                </div>
                <div class="spec-row">
                  <dt>Last Played</dt>
                  <dd>${escapeHtml(formatDateLabel(stats.lastPlayedAt))}</dd>
                </div>
              </dl>
            </section>

            <section class="spec-sheet">
              <h2 class="section-heading">Install &amp; Build</h2>
              <dl class="spec-list">
                <div class="spec-row">
                  <dt>Version</dt>
                  <dd class="spec-mono">v${escapeHtml(displayVersion)}</dd>
                </div>
                <div class="spec-row">
                  <dt>Engine</dt>
                  <dd>${escapeHtml(game.engine)}</dd>
                </div>
                <div class="spec-row">
                  <dt>Install Folder</dt>
                  <dd class="spec-mono">Games/${escapeHtml(game.id)}</dd>
                </div>
                <div class="spec-row">
                  <dt>Branch / Commit</dt>
                  <dd class="spec-mono">${escapeHtml(trackedBranch)}@${escapeHtml(trackedCommit)}</dd>
                </div>
                <div class="spec-row">
                  <dt>Repository</dt>
                  <dd>
                    <a
                      id="link-spec-repo"
                      class="spec-link"
                      href="${escapeHtml(game.repository.url)}"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ${escapeHtml(game.repository.owner)}/${escapeHtml(game.repository.repo)}
                    </a>
                  </dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      </div>
    `;

    this.container.querySelector('#btn-play-game')?.addEventListener('click', () => {
      this.callbacks.onPrimaryAction(game);
    });

    const sourceSelect = this.container.querySelector<HTMLSelectElement>('#select-launch-source');
    sourceSelect?.addEventListener('change', () => {
      this.callbacks.onQuickSourceChange(game.id, sourceSelect.value as LaunchSourceMode);
    });

    const gearBtn = this.container.querySelector<HTMLButtonElement>('#btn-game-options');
    const gearMenu = this.container.querySelector<HTMLElement>('.bnet-gear-menu');
    gearBtn?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.menuOpen = !this.menuOpen;
      gearMenu?.classList.toggle('is-open', this.menuOpen);
      gearBtn.setAttribute('aria-expanded', this.menuOpen ? 'true' : 'false');
    });

    this.container.querySelector('#menu-check-updates')?.addEventListener('click', () => {
      this.menuOpen = false;
      this.callbacks.onCheckUpdates(game.id);
    });

    this.container.querySelector('#menu-open-folder')?.addEventListener('click', () => {
      this.menuOpen = false;
      this.callbacks.onOpenGameFolder(game.id);
    });

    this.container.querySelector('#menu-configure')?.addEventListener('click', () => {
      this.menuOpen = false;
      this.callbacks.onOpenGameSettings(game.id);
    });

    this.container.querySelector('#menu-open-repo')?.addEventListener('click', () => {
      this.menuOpen = false;
      this.callbacks.onOpenExternal(game.repository.url);
    });

    this.container.querySelector('#menu-uninstall')?.addEventListener('click', () => {
      this.menuOpen = false;
      this.callbacks.onUninstallGame(game.id);
    });
  }
}
