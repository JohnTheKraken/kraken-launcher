export interface GameRepositoryInfo {
  owner: string;
  repo: string;
  branch: string;
  url: string;
  localSiblingPath?: string;
}

export interface GameLaunchConfig {
  bundledPath: string;
  buildMetadataPath: string;
  devUrl: string;
  buildCommand: string;
  distDir: string;
  runtime?: 'web' | 'native';
  executable?: string;
}

export interface GameArtwork {
  hero: string;
  cover: string;
  accentColor: string;
}

export interface GameControlBinding {
  keys: string;
  action: string;
}

export interface GameReleaseNote {
  version: string;
  date: string;
  headline: string;
  highlights: string[];
}

export interface GameManifestEntry {
  id: string;
  title: string;
  subtitle: string;
  tagline: string;
  description: string;
  version: string;
  stage: string;
  genres: string[];
  players: string;
  engine: string;
  repository: GameRepositoryInfo;
  launch: GameLaunchConfig;
  artwork: GameArtwork;
  controls: GameControlBinding[];
  releaseNotes: GameReleaseNote[];
}

export interface LauncherManifest {
  schemaVersion: number;
  studio: {
    name: string;
    githubUrl: string;
  };
  games: GameManifestEntry[];
}

export interface SyncedBuildMetadata {
  gameId: string;
  version: string;
  branch: string;
  commit: string;
  source: string;
  builtAt: string;
  runtime?: 'web' | 'native';
  executable?: string;
}

export type LaunchSourceMode = 'auto' | 'bundled' | 'dev' | 'custom';

export interface GameRuntimeStatus {
  gameId: string;
  bundledAvailable: boolean;
  buildMetadata: SyncedBuildMetadata | null;
  devReachable: boolean;
  checkedAt: string;
}

export interface GamePlayStats {
  totalSeconds: number;
  sessions: number;
  lastPlayedAt: string | null;
}

export interface GameUserOverride {
  sourceMode: LaunchSourceMode;
  customUrl: string;
}

export interface LauncherSettings {
  defaultSourceMode: Exclude<LaunchSourceMode, 'custom'>;
  autoFullscreen: boolean;
  showStageBarHint: boolean;
  perGameOverrides: Record<string, GameUserOverride>;
}

export interface ResolvedLaunchTarget {
  url: string;
  sourceLabel: string;
  mode: Exclude<LaunchSourceMode, 'auto'>;
  ready: boolean;
  reason?: string;
}
