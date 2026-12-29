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
  DesktopGameState,
  DownloadProgressEvent,
  LauncherUpdateInfo,
} from './types/desktop';
import type {
  GameManifestEntry,
  GamePlayStats,
  GameRuntimeStatus,
  LauncherSettings,
  LaunchSourceMode,
} from './types/launcher';
import { AddGameModal } from './ui/AddGameModal';
import { AllGamesView } from './ui/AllGamesView';
import { type ActiveNavTab, DesktopChrome } from './ui/DesktopChrome';
import { GameDetailView } from './ui/GameDetailView';
import { GameStageOverlay } from './ui/GameStageOverlay';
import { PatchNotesView } from './ui/PatchNotesView';
import { SettingsModal } from './ui/SettingsModal';
import './style.css';

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app mount root');
}

appRoot.innerHTML = `
  <div class="bnet-shell" id="bnet-shell">
    <div class="bnet-chrome-root" id="chrome-root"></div>
    <main class="bnet-content" id="content-root"></main>
  </div>
  <div class="stage-root" id="stage-root" aria-hidden="true"></div>
  <div class="modal-root" id="settings-modal-root" aria-hidden="true"></div>
  <div class="modal-root" id="add-game-modal-root" aria-hidden="true"></div>
`;

const chromeRoot = document.getElementById('chrome-root')!;
const contentRoot = document.getElementById('content-root')!;
const stageRoot = document.getElementById('stage-root')!;
const settingsModalRoot = document.getElementById('settings-modal-root')!;
const addGameModalRoot = document.getElementById('add-game-modal-root')!;

const desktop = window.krakenDesktop;
const isDesktop = Boolean(desktop?.isDesktop);

let activeManifest = LAUNCHER_MANIFEST;
let games = getGames(activeManifest);
let activeTab: ActiveNavTab = 'game';
let selectedGameId = games[0]?.id ?? '';
let searchQuery = '';
let launcherVersion = '1.0.0';
let isMaximized = false;
let settings: LauncherSettings = loadLauncherSettings();
let playStats: Record<string, GamePlayStats> = loadAllPlayStats();
let statuses: Record<string, GameRuntimeStatus> = {};
let desktopStates: Record<string, DesktopGameState> = {};
let downloadProgressByGame: Record<string, DownloadProgressEvent | null> = {};
let launcherUpdate: LauncherUpdateInfo | null = null;
let launcherUpdateProgress: DownloadProgressEvent | null = null;
let discoveredGameIds: string[] = [];
let isProbing = !isDesktop;
let isCheckingUpdates = false;

const applyManifest = (next: typeof LAUNCHER_MANIFEST): void => {
  activeManifest = next;
  games = getGames(activeManifest);
  if (!getGameById(selectedGameId, activeManifest) && games[0]) {
    selectedGameId = games[0].id;
  }
};

const openExternal = (url: string): void => {
  if (desktop) {
    void desktop.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
};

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

const handlePrimaryAction = async (game: GameManifestEntry): Promise<void> => {
  const mode = getEffectiveSourceMode(game.id, settings);

  if (desktop) {
    const state = desktopStates[game.id];
    if (state?.isPlaying) {
      return;
    }

    if (mode === 'custom' || mode === 'dev') {
      const target = resolveLaunchTarget(game, statuses[game.id], settings);
      if (!target.url) {
        settingsModal.open(games, settings, game.id);
        return;
      }
      await desktop.launchGameWindow(game.id, {
        customUrl: target.url,
        fullscreen: settings.autoFullscreen,
      });
      return;
    }

    if (!state?.installed || state.updateAvailable) {
      try {
        const updated = await desktop.installOrUpdateGame(game.id);
        desktopStates = { ...desktopStates, [game.id]: updated };
        downloadProgressByGame = { ...downloadProgressByGame, [game.id]: null };
        render();
      } catch {
        // Error state already emitted via onDownloadProgress
        render();
      }
      return;
    }

    await desktop.launchGameWindow(game.id, {
      fullscreen: settings.autoFullscreen,
    });
    return;
  }

  // Web preview fallback: launch inside embedded full-viewport Game Stage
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

const refreshChecks = async (specificGameId?: string): Promise<void> => {
  if (desktop) {
    isCheckingUpdates = true;
    render();
    try {
      const result = await desktop.checkUpdates();
      if (result.manifest) {
        applyManifest(result.manifest);
      }
      desktopStates = result.games;
      launcherUpdate = result.launcher;
    } finally {
      isCheckingUpdates = false;
      render();
    }
    return;
  }

  isProbing = true;
  isCheckingUpdates = true;
  render();
  const targetGames = specificGameId
    ? games.filter((g) => g.id === specificGameId)
    : games;
  const results = await Promise.all(
    targetGames.map((game) =>
      probeGameRuntime(game, fetch, {
        checkDevServer: getEffectiveSourceMode(game.id, settings) === 'dev',
      })
    )
  );
  const nextStatuses = { ...statuses };
  for (const status of results) {
    nextStatuses[status.gameId] = status;
  }
  statuses = nextStatuses;
  isProbing = false;
  isCheckingUpdates = false;
  render();
};

const handleLauncherSelfUpdate = async (): Promise<void> => {
  if (!desktop) {
    if (launcherUpdate?.downloadUrl) {
      openExternal(launcherUpdate.downloadUrl);
    }
    return;
  }
  try {
    await desktop.updateLauncher();
  } catch {
    if (launcherUpdate?.downloadUrl) {
      openExternal(launcherUpdate.downloadUrl);
    }
  }
};

const chrome = new DesktopChrome(chromeRoot, {
  onSelectTab: (tab) => {
    activeTab = tab;
    render();
  },
  onSelectGame: (gameId) => {
    selectedGameId = gameId;
    activeTab = 'game';
    render();
  },
  onCheckUpdates: () => {
    void refreshChecks();
  },
  onUpdateLauncher: () => {
    void handleLauncherSelfUpdate();
  },
  onOpenUpdaterLog: () => {
    void desktop?.openUpdaterLog();
  },
  onDismissDiscovery: () => {
    discoveredGameIds = [];
    render();
  },
  onOpenSettings: () => {
    settingsModal.open(games, settings);
  },
  onOpenAddGame: () => {
    addGameModal.open();
  },
  onOpenPortableRoot: () => {
    void desktop?.openPortableRoot();
  },
  onOpenExternal: (url) => {
    openExternal(url);
  },
  onWindowMinimize: () => {
    void desktop?.windowMinimize();
  },
  onWindowToggleMaximize: () => {
    void desktop?.windowToggleMaximize().then((max) => {
      isMaximized = max;
      render();
    });
  },
  onWindowClose: () => {
    void desktop?.windowClose();
  },
});

const detailView = new GameDetailView(contentRoot, {
  onPrimaryAction: (game) => {
    void handlePrimaryAction(game);
  },
  onCheckUpdates: (gameId) => {
    void refreshChecks(gameId);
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
    if (mode === 'dev' && !desktop) {
      void refreshChecks(gameId);
      return;
    }
    render();
  },
  onOpenGameSettings: (gameId) => {
    settingsModal.open(games, settings, gameId);
  },
  onOpenGameFolder: (gameId) => {
    void desktop?.openGameFolder(gameId);
  },
  onUninstallGame: (gameId) => {
    if (!desktop) {
      return;
    }
    void desktop.uninstallGame(gameId).then((updated) => {
      desktopStates = { ...desktopStates, [gameId]: updated };
      render();
    });
  },
  onOpenExternal: (url) => {
    openExternal(url);
  },
});

const allGamesView = new AllGamesView(contentRoot, {
  onSelectGame: (gameId) => {
    selectedGameId = gameId;
    activeTab = 'game';
    render();
  },
  onQuickPlayOrInstall: (game) => {
    selectedGameId = game.id;
    activeTab = 'game';
    render();
    void handlePrimaryAction(game);
  },
  onSearchChange: (query) => {
    searchQuery = query;
    render();
  },
  onOpenAddGame: () => {
    addGameModal.open();
  },
});

const patchNotesView = new PatchNotesView(contentRoot);

function render(): void {
  chrome.render({
    studioName: activeManifest.studio.name,
    studioGithubUrl: activeManifest.studio.githubUrl,
    launcherVersion,
    isDesktop,
    isMaximized,
    activeTab,
    games,
    selectedGameId,
    statuses,
    desktopStates,
    settings,
    launcherUpdate,
    launcherUpdateProgress,
    discoveredGameIds,
    isCheckingUpdates,
  });

  if (activeTab === 'all-games') {
    allGamesView.render({
      games,
      searchQuery,
      isDesktop,
      statuses,
      desktopStates,
      playStats,
      settings,
    });
    return;
  }

  if (activeTab === 'patch-notes') {
    patchNotesView.render(games, launcherVersion);
    return;
  }

  const activeGame = getGameById(selectedGameId, activeManifest) ?? games[0];
  if (activeGame) {
    detailView.render({
      game: activeGame,
      isDesktop,
      desktopState: desktopStates[activeGame.id],
      downloadProgress: downloadProgressByGame[activeGame.id] ?? null,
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
    activeTab = 'all-games';
    render();
    allGamesView.focusSearch();
  }
});

// Boot desktop IPC subscriptions when running inside KrakenLauncher.exe
if (desktop) {
  desktop.onMaximizeChange((max) => {
    isMaximized = max;
    render();
  });

  desktop.onDownloadProgress((event) => {
    if (event.gameId === '__launcher__') {
      launcherUpdateProgress = event.phase === 'error' ? null : event;
    } else {
      downloadProgressByGame = { ...downloadProgressByGame, [event.gameId]: event };
    }
    render();
  });

  desktop.onGameSessionEnded(({ gameId, elapsedSeconds }) => {
    playStats = recordGameSession(gameId, elapsedSeconds);
    render();
  });

  desktop.onGameStateChanged((states) => {
    desktopStates = states;
    render();
  });

  desktop.onManifestUpdated((nextManifest) => {
    applyManifest(nextManifest);
    render();
  });

  desktop.onLauncherUpdateChanged((nextInfo) => {
    launcherUpdate = nextInfo;
    render();
  });

  desktop.onGamesDiscovered((ids) => {
    if (ids.length > 0) {
      discoveredGameIds = Array.from(new Set([...discoveredGameIds, ...ids]));
      render();
    }
  });

  void Promise.all([
    desktop.getBootInfo(),
    desktop.windowIsMaximized(),
    desktop.getGameStates(),
  ]).then(([boot, max, states]) => {
    launcherVersion = boot.launcherVersion;
    if (boot.manifest) {
      applyManifest(boot.manifest);
    }
    isMaximized = max;
    desktopStates = states;
    render();
    // Run non-blocking background update check against GitHub Releases
    void refreshChecks();
  });
} else {
  render();
  void refreshChecks();
}
