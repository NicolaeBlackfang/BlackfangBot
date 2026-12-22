import { contextBridge, ipcRenderer } from 'electron';
import type { ManagerApi } from '../shared/types';

const api: ManagerApi = {
  getBootstrap: () => ipcRenderer.invoke('app:getBootstrap'),
  saveConfig: (settings) => ipcRenderer.invoke('app:saveConfig', settings),
  validate: (settings) => ipcRenderer.invoke('app:validate', settings),
  generateNames: (length, count, existing) => ipcRenderer.invoke('app:generateNames', length, count, existing),
  startRun: (request) => ipcRenderer.invoke('app:startRun', request),
  stopAll: () => ipcRenderer.invoke('app:stopAll'),
  restart: () => ipcRenderer.invoke('app:restart'),
  sendChat: (message) => ipcRenderer.invoke('app:sendChat', message),
  scanMods: () => ipcRenderer.invoke('app:scanMods'),
  uploadMods: (paths) => ipcRenderer.invoke('app:uploadMods', paths),
  pickModFiles: () => ipcRenderer.invoke('app:pickModFiles'),
  preflight: (settings) => ipcRenderer.invoke('app:preflight', settings),
  authorizeHost: (host) => ipcRenderer.invoke('app:authorizeHost', host),
  revokeHost: (host) => ipcRenderer.invoke('app:revokeHost', host),
  saveProfile: (name, settings) => ipcRenderer.invoke('app:saveProfile', name, settings),
  deleteProfile: (id) => ipcRenderer.invoke('app:deleteProfile', id),
  applyProfile: (id) => ipcRenderer.invoke('app:applyProfile', id),
  botAction: (name, action) => ipcRenderer.invoke('app:botAction', name, action),
  runSelfTest: () => ipcRenderer.invoke('app:runSelfTest'),
  onStatus: (cb) => {
    const handler = (_: unknown, payload: any) => cb(payload);
    ipcRenderer.on('bot-status', handler);
    return () => ipcRenderer.removeListener('bot-status', handler);
  },
  onLog: (cb) => {
    const handler = (_: unknown, payload: any) => cb(payload);
    ipcRenderer.on('bot-log', handler);
    return () => ipcRenderer.removeListener('bot-log', handler);
  },
  onMods: (cb) => {
    const handler = (_: unknown, payload: any) => cb(payload);
    ipcRenderer.on('mods-updated', handler);
    return () => ipcRenderer.removeListener('mods-updated', handler);
  },
  onToast: (cb) => {
    const handler = (_: unknown, payload: any) => cb(payload);
    ipcRenderer.on('toast', handler);
    return () => ipcRenderer.removeListener('toast', handler);
  },
};

contextBridge.exposeInMainWorld('modbot', api);
