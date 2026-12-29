import {
  formatPlaytime,
  getEffectiveSourceMode,
  resolveLaunchTarget,
} from '../registry/catalog';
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
  status: GameRuntimeStatus | undefined;
  stats: GamePlayStats;
  settings: LauncherSettings;
  isProbing: boolean;
}

export interface GameDetailViewCallbacks {
  onLaunchGame: (game: GameManifestEntry) => void;
  onRefreshProbe: (gameId: string) => void;
  onQuickSourceChange: (gameId: string, mode: LaunchSourceMode) => void;
  onOpenGameSettings: (gameId: string) => void;
  onToggleMobileMenu: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

  constructor(container: HTMLElement, callbacks: GameDetailViewCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public render(props: GameDetailViewProps): void {
    const { game, status, stats, settings, isProbing } = props;
    const target = resolveLaunchTarget(game, status, settings);
    const activeMode = getEffectiveSourceMode(game.id, settings);
    const buildMeta = status?.buildMetadata ?? null;
    const displayVersion = buildMeta?.version ?? game.version;
    const syncCmd = `npm run sync:games -- --game ${game.id}`;

    const statusSummary = isProbing && !status
      ? 'Checking build…'
      : target.ready
        ? `Ready · ${target.sourceLabel}`
        : 'Sync required';

    const statusToneClass = isProbing && !status
      ? 'is-checking'
      : target.ready
        ? 'is-ready'
        : 'is-offline';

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
          <article class="release-entry">
            <header class="release-entry-head">
              <span class="release-version">v${escapeHtml(note.version)}</span>
              <span class="release-date">${escapeHtml(note.date)}</span>
            </header>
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
        <section class="hero-stage" aria-label="${escapeHtml(game.title)} showcase">
          <div
            class="hero-backdrop"
            style="background-image: url('${escapeHtml(game.artwork.hero)}')"
            role="img"
            aria-label="${escapeHtml(game.title)} key art"
          ></div>
          <div class="hero-scrim" aria-hidden="true"></div>

          <div class="hero-topbar">
            <button
              type="button"
              id="btn-mobile-menu"
              class="icon-btn mobile-only"
              aria-label="Open game library"
            >
              ${ICONS.menu}
            </button>
            <div class="hero-repo-crumb">
              <span>${escapeHtml(game.repository.owner)}</span>
              <span class="crumb-sep">/</span>
              <span>${escapeHtml(game.repository.repo)}</span>
            </div>
            <div class="hero-topbar-actions">
              <button
                type="button"
                id="btn-refresh-status"
                class="ghost-btn ${isProbing ? 'is-spinning' : ''}"
                title="Re-check local build & dev server"
              >
                ${ICONS.refresh}
                <span>Refresh</span>
              </button>
              <a
                id="link-game-repo"
                class="ghost-btn"
                href="${escapeHtml(game.repository.url)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                ${ICONS.github}
                <span>Repository</span>
              </a>
            </div>
          </div>

          <div class="hero-content">
            <div class="hero-meta-line">
              <span>${escapeHtml(game.stage.toUpperCase())}</span>
              <span class="meta-dot">·</span>
              <span>${escapeHtml(game.genres.join(' / '))}</span>
              <span class="meta-dot">·</span>
              <span>${escapeHtml(game.players)}</span>
            </div>

            <h1 class="hero-title">${escapeHtml(game.title)}</h1>
            <p class="hero-tagline">${escapeHtml(game.tagline)}</p>

            <div class="action-bar">
              <button
                type="button"
                id="btn-play-game"
                class="play-btn ${target.ready ? '' : 'is-unready'}"
                data-ready="${target.ready ? 'true' : 'false'}"
              >
                ${ICONS.play}
                <span>${target.ready ? 'PLAY' : 'LAUNCH ANYWAY'}</span>
              </button>

              <div class="source-select-wrap">
                <label class="sr-only" for="select-launch-source">Launch source</label>
                <select id="select-launch-source" class="source-select" aria-label="Launch source">
                  <option value="auto" ${activeMode === 'auto' ? 'selected' : ''}>Auto (Bundled → Dev)</option>
                  <option value="bundled" ${activeMode === 'bundled' ? 'selected' : ''}>Bundled Build</option>
                  <option value="dev" ${activeMode === 'dev' ? 'selected' : ''}>Dev Server (:5173)</option>
                  <option value="custom" ${activeMode === 'custom' ? 'selected' : ''}>Custom URL</option>
                </select>
              </div>

              ${
                target.ready
                  ? `
                    <a
                      id="link-open-standalone"
                      class="secondary-btn"
                      href="${escapeHtml(target.url)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in a standalone browser tab"
                    >
                      ${ICONS.external}
                      <span>Standalone</span>
                    </a>
                  `
                  : ''
              }

              <button
                type="button"
                id="btn-game-config"
                class="secondary-btn"
                title="Configure launch URL and runtime overrides"
              >
                ${ICONS.sliders}
                <span>Configure</span>
              </button>
            </div>

            <div class="runtime-strip">
              <span class="status-dot ${statusToneClass}" aria-hidden="true"></span>
              <span class="runtime-strip-label">${escapeHtml(statusSummary)}</span>
              ${
                buildMeta
                  ? `<span class="runtime-strip-commit">${escapeHtml(buildMeta.branch)}@${escapeHtml(buildMeta.commit)}</span>`
                  : ''
              }
            </div>
          </div>
        </section>

        ${
          !target.ready && target.reason
            ? `
              <section class="sync-notice" aria-label="Game sync instructions">
                <div class="sync-notice-copy">
                  <strong>Build not ready for ${escapeHtml(game.title)}</strong>
                  <p>${escapeHtml(target.reason)}</p>
                </div>
                <div class="sync-notice-cmd">
                  <code>${escapeHtml(syncCmd)}</code>
                  <button type="button" id="btn-copy-sync-cmd" class="copy-btn" data-copy="${escapeHtml(syncCmd)}">
                    ${ICONS.copy}
                    <span>Copy</span>
                  </button>
                </div>
              </section>
            `
            : ''
        }

        <div class="detail-body">
          <div class="detail-primary">
            <section class="editorial-block">
              <h2 class="section-heading">Overview</h2>
              <p class="overview-copy">${escapeHtml(game.description)}</p>
            </section>

            <section class="editorial-block">
              <h2 class="section-heading">Controls &amp; Combat Reference</h2>
              <div class="controls-grid">
                ${controlsHtml}
              </div>
            </section>

            <section class="editorial-block">
              <h2 class="section-heading">Build Log</h2>
              <div class="release-feed">
                ${notesHtml}
              </div>
            </section>
          </div>

          <aside class="detail-sidebar" aria-label="Technical specifications and play history">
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
              <h2 class="section-heading">Build &amp; Source</h2>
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
                  <dt>Tracked Branch</dt>
                  <dd class="spec-mono">${escapeHtml(buildMeta?.branch ?? game.repository.branch)}</dd>
                </div>
                <div class="spec-row">
                  <dt>Bundled Commit</dt>
                  <dd class="spec-mono">${escapeHtml(buildMeta ? buildMeta.commit : 'Not synced')}</dd>
                </div>
                <div class="spec-row">
                  <dt>Synced At</dt>
                  <dd>${escapeHtml(formatDateLabel(buildMeta?.builtAt ?? null))}</dd>
                </div>
                <div class="spec-row">
                  <dt>Dev Endpoint</dt>
                  <dd class="spec-mono">${escapeHtml(game.launch.devUrl)}</dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      </div>
    `;

    this.container.querySelector('#btn-mobile-menu')?.addEventListener('click', () => {
      this.callbacks.onToggleMobileMenu();
    });

    this.container.querySelector('#btn-play-game')?.addEventListener('click', () => {
      this.callbacks.onLaunchGame(game);
    });

    this.container.querySelector('#btn-refresh-status')?.addEventListener('click', () => {
      this.callbacks.onRefreshProbe(game.id);
    });

    this.container.querySelector('#btn-game-config')?.addEventListener('click', () => {
      this.callbacks.onOpenGameSettings(game.id);
    });

    const sourceSelect = this.container.querySelector<HTMLSelectElement>('#select-launch-source');
    sourceSelect?.addEventListener('change', () => {
      this.callbacks.onQuickSourceChange(game.id, sourceSelect.value as LaunchSourceMode);
    });

    const copyBtn = this.container.querySelector<HTMLButtonElement>('#btn-copy-sync-cmd');
    copyBtn?.addEventListener('click', async () => {
      const text = copyBtn.dataset.copy ?? '';
      try {
        await navigator.clipboard.writeText(text);
        const span = copyBtn.querySelector('span');
        if (span) {
          span.textContent = 'Copied';
          setTimeout(() => {
            span.textContent = 'Copy';
          }, 1600);
        }
      } catch {
        // Fallback silently if clipboard permission unavailable
      }
    });
  }
}
