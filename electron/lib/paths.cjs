const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const isWin = process.platform === 'win32';

function homeDir() {
  return process.env.FNTUNE_RUST_HOME || os.homedir();
}

function configDir() {
  if (process.env.FNTUNE_RUST_CONFIG_DIR) return process.env.FNTUNE_RUST_CONFIG_DIR;
  if (isWin) {
    return path.join(process.env.APPDATA || path.join(homeDir(), 'AppData', 'Roaming'), 'FNTuneRust');
  }
  return path.join(homeDir(), '.config', 'fntune-rust');
}

function stateDir() {
  if (process.env.FNTUNE_RUST_STATE_DIR) return process.env.FNTUNE_RUST_STATE_DIR;
  if (isWin) {
    return path.join(process.env.LOCALAPPDATA || path.join(homeDir(), 'AppData', 'Local'), 'FNTuneRust');
  }
  return path.join(homeDir(), '.local', 'state', 'fntune-rust');
}

function backupsDir() {
  return path.join(stateDir(), 'backups');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function writeFileAtomic(file, text) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
    throw error;
  }
}

module.exports = { isWin, homeDir, configDir, stateDir, backupsDir, ensureDir, readJson, writeJson, writeFileAtomic };
