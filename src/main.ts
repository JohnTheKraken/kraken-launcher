import {
  getEffectiveSourceMode,
  getGameById,
  getGames,
  LAUNCHER_MANIFEST,
  resolveLaunchTarget,
} from './registry/catalog';
import { probeGameRuntime } from './services/runtimeProbe';
import {
  clearAllPlayStats,
  createEmptyPlayStats,
  loadAllPlayStats,
  loadLauncherSettings,
  recordGameSession,
  saveLauncherSettings,
} from './storage/launcherStore';
import type {
  GameManifestEntry,
  GamePlayStats,
  GameRuntimeStatus,
  LauncherSettings,
  LaunchSourceMode,
} from './types/launcher';
import { AddGameModal } from './ui/AddGameModal';
import { GameDetailView } from './ui/GameDetailView';
import { GameStageOverlay } from './ui/GameStageOverlay';
import { LibrarySidebar } from './ui/LibrarySidebar';
import { SettingsModal } from './ui/SettingsModal';
import './style.css';

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app mount root');
}

appRoot.innerHTML = `
  <div class="launcher-shell" id="launcher-shell">
    <aside class="launcher-sidebar" id="sidebar-root" aria-label="Game Library"></aside>
    <div class="sidebar-scrim" id="sidebar-scrim" aria-hidden="true"></div>
    <main class="launcher-main" id="detail-root"></main>
  </div>
  <div class="stage-root" id="stage-root" aria-hidden="true"></div>
  <div class="modal-root" id="settings-modal-root" aria-hidden="true"></div>
  <div class="modal-root" id="add-game-modal-root" aria-hidden="true"></div>
`;

const shellEl = document.getElementById('launcher-shell')!;
const sidebarRoot = document.getElementById('sidebar-root')!;
const sidebarScrim = document.getElementById('sidebar-scrim')!;
const detailRoot = document.getElementById('detail-root')!;
const stageRoot = document.getElementById('stage-root')!;
const settingsModalRoot = document.getElementById('settings-modal-root')!;
const addGameModalRoot = document.getElementById('add-game-modal-root')!;

const games = getGames();
let selectedGameId = games[0]?.id ?? '';
let searchQuery = '';
let settings: LauncherSettings = loadLauncherSettings();
let playStats: Record<string, GamePlayStats> = loadAllPlayStats();
let statuses: Record<string, GameRuntimeStatus> = {};
let isProbing = true;

const setMobileDrawerOpen = (open: boolean): void => {
  shellEl.classList.toggle('is-drawer-open', open);
};

sidebarScrim.addEventListener('click', () => setMobileDrawerOpen(false));

const stageOverlay = new GameStageOverlay(stageRoot, {
  onExit: (gameId, elapsedSeconds) => {
    playStats = recordGameSession(gameId, elapsedSeconds);
    render();
  },
});

const addGameModal = new AddGameModal(addGameModalRoot);

const settingsModal = new SettingsModal(settingsModalRoot, {
  onSave: (next) => {
    settings = next;
    saveLauncherSettings(settings);
    render();
  },
  onClearStats: () => {
    clearAllPlayStats();
    playStats = {};
    render();
  },
  onClose: () => {
    render();
  },
});

const launchGame = (game: GameManifestEntry): void => {
  const target = resolveLaunchTarget(game, statuses[game.id], settings);
  if (!target.url) {
    settingsModal.open(games, settings, game.id);
    return;
  }
  stageOverlay.launch(game, target, {
    autoFullscreen: settings.autoFullscreen,
    showHint: settings.showStageBarHint,
  });
};

const probeOne = async (gameId: string): Promise<void> => {
  const game = getGameById(gameId);
  if (!game) {
    return;
  }
  isProbing = true;
  render();
  const checkDevServer = getEffectiveSourceMode(game.id, settings) === 'dev';
  const result = await probeGameRuntime(game, fetch, { checkDevServer });
  statuses = { ...statuses, [game.id]: result };
  isProbing = false;
  render();
};

const probeAll = async (): Promise<void> => {
  isProbing = true;
  render();
  const results = await Promise.all(
    games.map((game) =>
      probeGameRuntime(game, fetch, {
        checkDevServer: getEffectiveSourceMode(game.id, settings) === 'dev',
      })
    )
  );
  const nextStatuses: Record<string, GameRuntimeStatus> = {};
  for (const status of results) {
    nextStatuses[status.gameId] = status;
  }
  statuses = nextStatuses;
  isProbing = false;
  render();
};

const sidebar = new LibrarySidebar(sidebarRoot, {
  onSelectGame: (gameId) => {
    selectedGameId = gameId;
    setMobileDrawerOpen(false);
    render();
  },
  onSearchChange: (query) => {
    searchQuery = query;
    render();
  },
  onOpenSettings: () => {
    setMobileDrawerOpen(false);
    settingsModal.open(games, settings);
  },
  onOpenAddGame: () => {
    setMobileDrawerOpen(false);
    addGameModal.open();
  },
});

const detailView = new GameDetailView(detailRoot, {
  onLaunchGame: (game) => {
    launchGame(game);
  },
  onRefreshProbe: (gameId) => {
    void probeOne(gameId);
  },
  onQuickSourceChange: (gameId, mode: LaunchSourceMode) => {
    const existing = settings.perGameOverrides[gameId] ?? {
      sourceMode: 'auto' as LaunchSourceMode,
      customUrl: '',
    };
    settings = {
      ...settings,
      perGameOverrides: {
        ...settings.perGameOverrides,
        [gameId]: {
          ...existing,
          sourceMode: mode,
        },
      },
    };
    saveLauncherSettings(settings);
    if (mode === 'custom' && !existing.customUrl.trim()) {
      settingsModal.open(games, settings, gameId);
      return;
    }
    if (mode === 'dev') {
      void probeOne(gameId);
      return;
    }
    render();
  },
  onOpenGameSettings: (gameId) => {
    settingsModal.open(games, settings, gameId);
  },
  onToggleMobileMenu: () => {
    setMobileDrawerOpen(!shellEl.classList.contains('is-drawer-open'));
  },
});

function render(): void {
  sidebar.render({
    studioName: LAUNCHER_MANIFEST.studio.name,
    studioGithubUrl: LAUNCHER_MANIFEST.studio.githubUrl,
    games,
    selectedGameId,
    searchQuery,
    statuses,
    settings,
    isProbing,
  });

  const activeGame = getGameById(selectedGameId) ?? games[0];
  if (activeGame) {
    detailView.render({
      game: activeGame,
      status: statuses[activeGame.id],
      stats: playStats[activeGame.id] ?? createEmptyPlayStats(),
      settings,
      isProbing,
    });
  }
}

window.addEventListener('keydown', (event) => {
  if (event.altKey && event.key.toLowerCase() === 'l' && stageOverlay.isOpen()) {
    event.preventDefault();
    stageOverlay.toggleBarPinned();
    return;
  }

  if (event.key === 'Escape') {
    if (settingsModal.isOpen()) {
      event.preventDefault();
      settingsModal.close();
      return;
    }
    if (addGameModal.isOpen()) {
      event.preventDefault();
      addGameModal.close();
      return;
    }
    if (shellEl.classList.contains('is-drawer-open')) {
      event.preventDefault();
      setMobileDrawerOpen(false);
    }
    return;
  }

  const tag = (event.target as HTMLElement | null)?.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (
    event.key === '/' &&
    !isTyping &&
    !stageOverlay.isOpen() &&
    !settingsModal.isOpen() &&
    !addGameModal.isOpen()
  ) {
    event.preventDefault();
    sidebar.focusSearch();
  }
});

render();
void probeAll();
