const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

let configured = false;
let send = () => {};
let status = { state: 'idle', version: null, percent: 0, message: '' };

function emit(patch) {
  status = { ...status, ...patch };
  try {
    send('updater:status', status);
  } catch {
    // окно могло закрыться
  }
}

function setup({ channel, isDev, notify }) {
  send = typeof notify === 'function' ? notify : () => {};
  if (isDev || !app.isPackaged) {
    configured = true;
    emit({ state: 'dev' });
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.channel = channel;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => emit({ state: 'checking', percent: 0, message: '' }));
  autoUpdater.on('update-available', (info) => emit({ state: 'downloading', version: info && info.version ? info.version : null, percent: 0, message: '' }));
  autoUpdater.on('update-not-available', () => emit({ state: 'uptodate', percent: 0, message: '' }));
  autoUpdater.on('download-progress', (progress) => emit({ state: 'downloading', percent: Math.round(progress && progress.percent ? progress.percent : 0) }));
  autoUpdater.on('update-downloaded', (info) => emit({ state: 'ready', version: info && info.version ? info.version : null, percent: 100, message: '' }));
  autoUpdater.on('error', (err) => emit({ state: 'error', percent: 0, message: String((err && err.message) || err || '') }));
  configured = true;
}

function getStatus() {
  return status;
}

async function check() {
  if (!configured || !app.isPackaged) return status;
  emit({ state: 'checking', percent: 0, message: '' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    emit({ state: 'error', percent: 0, message: String((err && err.message) || err || '') });
  }
  return status;
}

function install() {
  if (!configured || !app.isPackaged) return false;
  if (status.state !== 'ready') return false;
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall(false, true);
    } catch {
      // ignore
    }
  });
  return true;
}

function startAutoCheck(delayMs) {
  if (!configured || !app.isPackaged) return;
  setTimeout(() => {
    check().catch(() => undefined);
  }, typeof delayMs === 'number' ? delayMs : 15000);
}

module.exports = { setup, getStatus, check, install, startAutoCheck };
