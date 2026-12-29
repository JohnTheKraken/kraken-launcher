import { isValidCustomUrl } from '../registry/catalog';
import type {
  GameManifestEntry,
  LauncherSettings,
  LaunchSourceMode,
} from '../types/launcher';
import { ICONS } from './icons';

export interface SettingsModalCallbacks {
  onSave: (next: LauncherSettings) => void;
  onClearStats: () => void;
  onClose: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class SettingsModal {
  private readonly container: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private openState = false;

  constructor(container: HTMLElement, callbacks: SettingsModalCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(
    games: GameManifestEntry[],
    settings: LauncherSettings,
    focusGameId?: string
  ): void {
    this.openState = true;
    const draft: LauncherSettings = {
      ...settings,
      perGameOverrides: { ...settings.perGameOverrides },
    };

    const renderBody = (): void => {
      const gameRows = games
        .map((game) => {
          const override = draft.perGameOverrides[game.id] ?? {
            sourceMode: 'auto' as LaunchSourceMode,
            customUrl: '',
          };
          const showCustom = override.sourceMode === 'custom';
          const invalidCustom =
            showCustom && override.customUrl.trim() !== '' && !isValidCustomUrl(override.customUrl);

          return `
            <div class="settings-game-card ${focusGameId === game.id ? 'is-focused' : ''}">
              <div class="settings-game-head">
                <strong>${escapeHtml(game.title)}</strong>
                <span class="settings-game-repo">${escapeHtml(game.repository.owner)}/${escapeHtml(game.repository.repo)}</span>
              </div>
              <div class="settings-field-row">
                <label for="override-mode-${escapeHtml(game.id)}">Launch source</label>
                <select
                  id="override-mode-${escapeHtml(game.id)}"
                  class="modal-select"
                  data-override-mode="${escapeHtml(game.id)}"
                >
                  <option value="auto" ${override.sourceMode === 'auto' ? 'selected' : ''}>Auto (Bundled → Dev)</option>
                  <option value="bundled" ${override.sourceMode === 'bundled' ? 'selected' : ''}>Bundled Build (${escapeHtml(game.launch.bundledPath)})</option>
                  <option value="dev" ${override.sourceMode === 'dev' ? 'selected' : ''}>Dev Server (${escapeHtml(game.launch.devUrl)})</option>
                  <option value="custom" ${override.sourceMode === 'custom' ? 'selected' : ''}>Custom URL</option>
                </select>
              </div>
              <div class="settings-field-row ${showCustom ? '' : 'is-hidden'}" data-custom-wrap="${escapeHtml(game.id)}">
                <label for="override-url-${escapeHtml(game.id)}">Custom URL</label>
                <div class="settings-input-stack">
                  <input
                    id="override-url-${escapeHtml(game.id)}"
                    type="url"
                    class="modal-input ${invalidCustom ? 'is-invalid' : ''}"
                    data-override-url="${escapeHtml(game.id)}"
                    value="${escapeHtml(override.customUrl)}"
                    placeholder="https://... or http://localhost:5173"
                  />
                  ${
                    invalidCustom
                      ? '<span class="field-error">Use an http://, https://, or relative URL.</span>'
                      : ''
                  }
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      this.container.classList.add('is-open');
      this.container.setAttribute('aria-hidden', 'false');
      this.container.innerHTML = `
        <div class="modal-backdrop" data-close-modal="true">
          <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
            <header class="modal-header">
              <div>
                <h2 id="settings-modal-title">Launcher Settings</h2>
                <p class="modal-subtitle">Configure default launch resolution, stage behavior, and per-game endpoints.</p>
              </div>
              <button type="button" id="btn-close-settings" class="icon-btn" aria-label="Close settings">
                ${ICONS.close}
              </button>
            </header>

            <div class="modal-body">
              <section class="modal-section">
                <h3 class="modal-section-title">General</h3>

                <div class="settings-field-row">
                  <label for="setting-default-source">Default launch mode</label>
                  <select id="setting-default-source" class="modal-select">
                    <option value="auto" ${draft.defaultSourceMode === 'auto' ? 'selected' : ''}>Auto — Prefer Bundled, fallback to Dev</option>
                    <option value="bundled" ${draft.defaultSourceMode === 'bundled' ? 'selected' : ''}>Bundled Build Only</option>
                    <option value="dev" ${draft.defaultSourceMode === 'dev' ? 'selected' : ''}>Local Dev Server Only</option>
                  </select>
                </div>

                <label class="toggle-row" for="setting-auto-fullscreen">
                  <span>
                    <strong>Enter fullscreen on Play</strong>
                    <small>Automatically expands the game stage to fullscreen when launching a title.</small>
                  </span>
                  <input id="setting-auto-fullscreen" type="checkbox" ${draft.autoFullscreen ? 'checked' : ''} />
                </label>

                <label class="toggle-row" for="setting-stage-hint">
                  <span>
                    <strong>Briefly reveal Kraken bar on launch</strong>
                    <small>Shows the top-center Library return bar for 3 seconds, then hides it automatically (toggle anytime with Alt+L).</small>
                  </span>
                  <input id="setting-stage-hint" type="checkbox" ${draft.showStageBarHint ? 'checked' : ''} />
                </label>
              </section>

              <section class="modal-section">
                <h3 class="modal-section-title">Per-Game Endpoints</h3>
                <div class="settings-games-list">
                  ${gameRows}
                </div>
              </section>

              <section class="modal-section modal-danger-zone">
                <div>
                  <strong>Local Playtime History</strong>
                  <p>Reset stored playtime and session counters on this browser.</p>
                </div>
                <button type="button" id="btn-clear-stats" class="danger-ghost-btn">Reset History</button>
              </section>
            </div>

            <footer class="modal-footer">
              <button type="button" id="btn-cancel-settings" class="secondary-btn">Cancel</button>
              <button type="button" id="btn-save-settings" class="play-btn play-btn-sm">Save Changes</button>
            </footer>
          </div>
        </div>
      `;

      this.container.querySelector('.modal-backdrop')?.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).dataset.closeModal === 'true') {
          this.close();
        }
      });

      this.container.querySelector('#btn-close-settings')?.addEventListener('click', () => {
        this.close();
      });

      this.container.querySelector('#btn-cancel-settings')?.addEventListener('click', () => {
        this.close();
      });

      this.container.querySelector('#setting-default-source')?.addEventListener('change', (e) => {
        draft.defaultSourceMode = (e.target as HTMLSelectElement)
          .value as LauncherSettings['defaultSourceMode'];
      });

      this.container.querySelector('#setting-auto-fullscreen')?.addEventListener('change', (e) => {
        draft.autoFullscreen = (e.target as HTMLInputElement).checked;
      });

      this.container.querySelector('#setting-stage-hint')?.addEventListener('change', (e) => {
        draft.showStageBarHint = (e.target as HTMLInputElement).checked;
      });

      this.container
        .querySelectorAll<HTMLSelectElement>('[data-override-mode]')
        .forEach((select) => {
          select.addEventListener('change', () => {
            const gameId = select.dataset.overrideMode!;
            const existing = draft.perGameOverrides[gameId] ?? {
              sourceMode: 'auto' as LaunchSourceMode,
              customUrl: '',
            };
            draft.perGameOverrides[gameId] = {
              ...existing,
              sourceMode: select.value as LaunchSourceMode,
            };
            renderBody();
          });
        });

      this.container
        .querySelectorAll<HTMLInputElement>('[data-override-url]')
        .forEach((input) => {
          input.addEventListener('input', () => {
            const gameId = input.dataset.overrideUrl!;
            const existing = draft.perGameOverrides[gameId] ?? {
              sourceMode: 'custom' as LaunchSourceMode,
              customUrl: '',
            };
            draft.perGameOverrides[gameId] = {
              ...existing,
              customUrl: input.value,
            };
          });
        });

      const clearBtn = this.container.querySelector<HTMLButtonElement>('#btn-clear-stats');
      clearBtn?.addEventListener('click', () => {
        this.callbacks.onClearStats();
        clearBtn.textContent = 'History Cleared';
        clearBtn.disabled = true;
      });

      this.container.querySelector('#btn-save-settings')?.addEventListener('click', () => {
        this.callbacks.onSave(draft);
        this.close();
      });
    };

    renderBody();
  }

  public close(): void {
    if (!this.openState) {
      return;
    }
    this.openState = false;
    this.container.classList.remove('is-open');
    this.container.setAttribute('aria-hidden', 'true');
    this.container.innerHTML = '';
    this.callbacks.onClose();
  }
}
