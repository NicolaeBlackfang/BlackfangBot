import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { Manager } from './manager';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

let manager: Manager;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#101215',
    icon: path.join(__dirname, '../../assets/modbot-manager.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.MODBOT_DEBUG) {
    win.webContents.on('console-message', (_e, _level, message, line, source) => {
      console.log(`[renderer] ${message} (${source}:${line})`);
    });
    win.webContents.on('did-fail-load', (_e, code, description, url) => {
      console.error(`[renderer] load failed ${code}: ${description} — ${url}`);
    });
  }

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
}

function registerIpc() {
  ipcMain.handle('app:getBootstrap', () => manager.bootstrap());
  ipcMain.handle('app:saveConfig', (_e, settings) => manager.saveConfig(settings));
  ipcMain.handle('app:validate', (_e, settings) => manager.validate(settings));
  ipcMain.handle('app:generateNames', (_e, length, count, existing) => manager.generateNamesAction(length, count, existing));
  ipcMain.handle('app:startRun', (_e, request) => manager.startRun(request));
  ipcMain.handle('app:stopAll', () => { manager.stopAll(); });
  ipcMain.handle('app:restart', () => { manager.restart(); });
  ipcMain.handle('app:sendChat', (_e, message) => manager.sendChat(message));
  ipcMain.handle('app:scanMods', async () => { await manager.scanModsAction(); });
  ipcMain.handle('app:uploadMods', async (_e, paths) => manager.uploadModsAction(paths));
  ipcMain.handle('app:pickModFiles', () => manager.pickModFiles());
  ipcMain.handle('app:preflight', (_e, settings) => manager.preflightAction(settings));
  ipcMain.handle('app:authorizeHost', (_e, host) => manager.authorizeHost(host));
  ipcMain.handle('app:revokeHost', (_e, host) => manager.revokeHost(host));
  ipcMain.handle('app:saveProfile', (_e, name, settings) => manager.saveProfile(name, settings));
  ipcMain.handle('app:deleteProfile', (_e, id) => manager.deleteProfile(id));
  ipcMain.handle('app:applyProfile', (_e, id) => manager.applyProfile(id));
  ipcMain.handle('app:botAction', (_e, name, action) => manager.botAction(name, action));
  ipcMain.handle('app:runSelfTest', () => manager.runSelfTest());
}

app.whenReady().then(() => {
  manager = new Manager();
  registerIpc();
  createWindow();
  manager.startTicker();
  // Run the offline ModBot checks shortly after the window appears so the
  // Start button is only enabled once the bot library is known to work.
  setTimeout(() => manager.runBehaviorCheck(), 800);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  try { manager.stopAll('App closing'); } catch { /* ignore */ }
});
