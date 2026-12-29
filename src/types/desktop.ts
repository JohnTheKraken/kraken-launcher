import type { LauncherManifest } from './launcher';

export interface DesktopGameState {
  gameId: string;
  installed: boolean;
  installedVersion: string | null;
  installedBranch: string | null;
  installedCommit: string | null;
  installedAt: string | null;
  installDir: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseAvailable: boolean;
  updateNotes: string[];
  downloadUrl: string | null;
  downloadSize: number | null;
  isPlaying: boolean;
}

export interface DownloadProgressEvent {
  gameId: string;
  phase: 'downloading' | 'extracting' | 'complete' | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  message?: string;
}

export interface GameSessionEndedEvent {
  gameId: string;
  elapsedSeconds: number;
}

export type LauncherUpdatePhase =
  | 'idle'
  | 'available'
  | 'downloading'
  | 'staging'
  | 'ready'
  | 'restarting'
  | 'error';

export interface LauncherUpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  downloadUrl: string;
  notes: string[];
  phase?: LauncherUpdatePhase;
  percent?: number;
  bytesPerSecond?: number;
  errorMessage?: string | null;
}

export interface DesktopBootInfo {
  platform: string;
  launcherVersion: string;
  portableRoot: string;
  updateMode: 'nsis' | 'portable' | 'dev';
  manifest: LauncherManifest;
}

export interface KrakenDesktopApi {
  readonly isDesktop: true;
  readonly platform: string;
  getBootInfo: () => Promise<DesktopBootInfo>;

  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  onMaximizeChange: (cb: (maximized: boolean) => void) => () => void;

  getGameStates: () => Promise<Record<string, DesktopGameState>>;
  checkUpdates: () => Promise<{
    games: Record<string, DesktopGameState>;
    launcher: LauncherUpdateInfo;
    manifest: LauncherManifest;
    newlyAddedGameIds: string[];
  }>;
  updateLauncher: () => Promise<void>;
  installOrUpdateGame: (gameId: string) => Promise<DesktopGameState>;
  uninstallGame: (gameId: string) => Promise<DesktopGameState>;
  openGameFolder: (gameId: string) => Promise<void>;
  openPortableRoot: () => Promise<void>;
  openUpdaterLog: () => Promise<void>;
  launchGameWindow: (
    gameId: string,
    options?: { customUrl?: string; fullscreen?: boolean }
  ) => Promise<void>;
  openExternal: (url: string) => Promise<void>;

  onDownloadProgress: (cb: (event: DownloadProgressEvent) => void) => () => void;
  onGameSessionEnded: (cb: (event: GameSessionEndedEvent) => void) => () => void;
  onGameStateChanged: (cb: (states: Record<string, DesktopGameState>) => void) => () => void;
  onManifestUpdated: (cb: (manifest: LauncherManifest) => void) => () => void;
  onLauncherUpdateChanged: (cb: (info: LauncherUpdateInfo) => void) => () => void;
  onGamesDiscovered: (cb: (gameIds: string[]) => void) => () => void;
}

declare global {
  interface Window {
    krakenDesktop?: KrakenDesktopApi;
  }
}
