const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const { store } = require('./lib/store.cjs');
const { RustApp } = require('./lib/rust-actions.cjs');
const updater = require('./lib/updater.cjs');

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const VERSION = app.getVersion();

app.setName('FNTune Rust');

let mainWindow = null;
const actions = new RustApp(store, { version: VERSION });

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 920,
    minWidth: 1040,
    minHeight: 700,
    frame: false,
    backgroundColor: '#0a0c12',
    title: 'FNTune Rust',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  if (isDev) mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

let watchTimer = null;
function startSettingsWatch() {
  if (watchTimer) return;
  let wasReset = false;
  try {
    const first = actions.watchStatus();
    wasReset = first.enabled && first.status === 'reset';
  } catch {
    wasReset = false;
  }
  watchTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const w = actions.watchStatus();
      const isReset = w.enabled && w.status === 'reset' && w.drifted.length > 0;
      if (isReset && !wasReset) {
        send('app:event', {
          type: 'watch',
          kind: 'warning',
          text: `Сторож настроек: слетело параметров — ${w.drifted.length}. Открой «Обзор», чтобы вернуть настройки.`,
        });
      }
      wasReset = isReset;
    } catch {
      // ignore
    }
  }, 30000);
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', () => actions.bootstrap());
  ipcMain.handle('state:save', (_e, patch) => actions.saveState(patch));

  ipcMain.handle('rust:preview-profile', (_e, id) => actions.previewProfile(String(id || '')));
  ipcMain.handle('rust:preview-build', (_e, id) => actions.previewBuild(String(id || '')));
  ipcMain.handle('rust:preview-settings', (_e, changes) => actions.previewChanges(changes || {}));
  ipcMain.handle('rust:preview-import', (_e, text) => actions.previewImport(String(text || '')));
  ipcMain.handle('rust:apply-profile', (_e, id) => actions.applyProfile(String(id || '')));
  ipcMain.handle('rust:apply-build', (_e, id) => actions.applyBuild(String(id || '')));
  ipcMain.handle('rust:apply-settings', (_e, input) => actions.applySettings(input || {}));
  ipcMain.handle('rust:import-cfg', (_e, text) => actions.applyImport(String(text || '')));
  ipcMain.handle('rust:rollback', (_e, target) => actions.rollback(target || {}));
  ipcMain.handle('win:apply-tweaks', (_e, ids, source) => actions.applyTweaks(Array.isArray(ids) ? ids : [], String(source || 'windows')));
  ipcMain.handle('lab:start', (_e, input) => actions.labStart(input || {}));
  ipcMain.handle('lab:apply', (_e, id) => actions.labApply(String(id || '')));
  ipcMain.handle('lab:record', (_e, id, input) => actions.labRecord(String(id || ''), input || {}));
  ipcMain.handle('lab:keep', (_e, id, which) => actions.labKeep(String(id || ''), String(which || '')));
  ipcMain.handle('lab:cancel', (_e, id) => actions.labCancel(String(id || '')));
  ipcMain.handle('watch:status', () => actions.watchStatus());
  ipcMain.handle('watch:fix', () => actions.watchFix());
  ipcMain.handle('rust:backup', () => actions.backupNow());
  ipcMain.handle('rust:list-backups', () => store.listBackups());

  ipcMain.handle('rust:open-cfg', async () => {
    const boot = await actions.bootstrap();
    if (!boot.rust.cfgExists) return { ok: false, message: 'client.cfg ещё не создан.' };
    shell.showItemInFolder(boot.rust.cfgPath);
    return { ok: true, message: 'Открыл папку с client.cfg.' };
  });
  ipcMain.handle('open:external', async (_e, url) => {
    const text = String(url || '');
    if (!/^https:\/\//i.test(text)) return { ok: false, message: 'Можно открывать только https-ссылки.' };
    await shell.openExternal(text);
    return { ok: true, message: '' };
  });
  ipcMain.handle('rust:write-launch-hint', () => ({ ok: true, message: '' }));

  ipcMain.handle('updater:status', () => updater.getStatus());
  ipcMain.handle('updater:check', () => updater.check());
  ipcMain.handle('updater:install', () => updater.install());

  ipcMain.handle('app:info', () => ({
    version: VERSION,
    dataDir: path.dirname(store.stateFile()),
    platform: process.platform,
  }));

  ipcMain.on('window:action', (_e, action) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc();
    createMainWindow();
    updater.setup({ channel: 'latest', isDev, notify: send });
    updater.startAutoCheck(15000);
    startSettingsWatch();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
}

// keep fs referenced for packaged builds that check dist existence
void fs;
