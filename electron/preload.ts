import { contextBridge, ipcRenderer } from 'electron';
import type {
  DesktopGameState,
  DownloadProgressEvent,
  GameSessionEndedEvent,
  KrakenDesktopApi,
  LauncherUpdateInfo,
} from '../src/types/desktop';

const api: KrakenDesktopApi = {
  isDesktop: true,
  platform: process.platform,
  getBootInfo: () => ipcRenderer.invoke('kraken:get-boot-info'),

  windowMinimize: () => ipcRenderer.invoke('kraken:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('kraken:window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('kraken:window-close'),
  windowIsMaximized: () => ipcRenderer.invoke('kraken:window-is-maximized'),
  onMaximizeChange: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('kraken:maximize-changed', handler);
    return () => ipcRenderer.removeListener('kraken:maximize-changed', handler);
  },

  getGameStates: () =>
    ipcRenderer.invoke('kraken:get-game-states') as Promise<Record<string, DesktopGameState>>,
  checkUpdates: () =>
    ipcRenderer.invoke('kraken:check-updates') as Promise<{
      games: Record<string, DesktopGameState>;
      launcher: LauncherUpdateInfo;
    }>,
  installOrUpdateGame: (gameId) =>
    ipcRenderer.invoke('kraken:install-or-update', gameId) as Promise<DesktopGameState>,
  uninstallGame: (gameId) =>
    ipcRenderer.invoke('kraken:uninstall-game', gameId) as Promise<DesktopGameState>,
  openGameFolder: (gameId) => ipcRenderer.invoke('kraken:open-game-folder', gameId),
  openPortableRoot: () => ipcRenderer.invoke('kraken:open-portable-root'),
  launchGameWindow: (gameId, options) =>
    ipcRenderer.invoke('kraken:launch-game-window', gameId, options),
  openExternal: (url) => ipcRenderer.invoke('kraken:open-external', url),

  onDownloadProgress: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, data: DownloadProgressEvent) => cb(data);
    ipcRenderer.on('kraken:download-progress', handler);
    return () => ipcRenderer.removeListener('kraken:download-progress', handler);
  },
  onGameSessionEnded: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, data: GameSessionEndedEvent) => cb(data);
    ipcRenderer.on('kraken:game-session-ended', handler);
    return () => ipcRenderer.removeListener('kraken:game-session-ended', handler);
  },
  onGameStateChanged: (cb) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: Record<string, DesktopGameState>
    ) => cb(data);
    ipcRenderer.on('kraken:game-state-changed', handler);
    return () => ipcRenderer.removeListener('kraken:game-state-changed', handler);
  },
};

contextBridge.exposeInMainWorld('krakenDesktop', api);
