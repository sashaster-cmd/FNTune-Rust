const fs = require('node:fs');
const path = require('node:path');
const { stateDir, backupsDir, ensureDir, readJson, writeJson } = require('./paths.cjs');

const DEFAULT_STATE = {
  rust: { cfgPath: '', steamDir: '' },
  launchOptions: '+fps.limit 141',
  settings: { confirm: true, keepBackups: 20, watch: true },
  lastApplied: null,
};

function mergeState(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    rust: { ...DEFAULT_STATE.rust, ...(s.rust && typeof s.rust === 'object' ? s.rust : {}) },
    launchOptions: typeof s.launchOptions === 'string' ? s.launchOptions : DEFAULT_STATE.launchOptions,
    settings: { ...DEFAULT_STATE.settings, ...(s.settings && typeof s.settings === 'object' ? s.settings : {}) },
    lastApplied: s.lastApplied && typeof s.lastApplied === 'object' ? s.lastApplied : null,
  };
}

class Store {
  stateFile() {
    return path.join(stateDir(), 'state.json');
  }

  journalFile() {
    return path.join(stateDir(), 'journal.json');
  }

  labFile() {
    return path.join(stateDir(), 'lab.json');
  }

  loadState() {
    return mergeState(readJson(this.stateFile(), {}));
  }

  saveState(next) {
    ensureDir(stateDir());
    writeJson(this.stateFile(), next);
    return next;
  }

  saveStatePatch(patch) {
    const current = this.loadState();
    const p = patch && typeof patch === 'object' ? patch : {};
    if (p.rust && typeof p.rust === 'object') current.rust = { ...current.rust, ...p.rust };
    if (typeof p.launchOptions === 'string') current.launchOptions = p.launchOptions.slice(0, 400);
    if (p.settings && typeof p.settings === 'object') current.settings = { ...current.settings, ...p.settings };
    if (Object.prototype.hasOwnProperty.call(p, 'lastApplied')) current.lastApplied = p.lastApplied;
    return this.saveState(current);
  }

  loadJournal() {
    const list = readJson(this.journalFile(), []);
    return Array.isArray(list) ? list : [];
  }

  saveJournal(list) {
    ensureDir(stateDir());
    writeJson(this.journalFile(), list);
    return list;
  }

  loadLab() {
    const list = readJson(this.labFile(), []);
    return Array.isArray(list) ? list : [];
  }

  saveLab(list) {
    ensureDir(stateDir());
    writeJson(this.labFile(), list);
    return list;
  }

  upsertJournal(entry) {
    const journal = this.loadJournal();
    const now = Date.now();
    const existing = journal.find((j) => j.key === entry.key && j.status === 'active');
    if (existing) {
      const originalUndo = existing.undo;
      Object.assign(existing, entry, {
        id: existing.id,
        key: existing.key,
        timestamp: existing.timestamp,
        updatedAt: now,
        status: 'active',
        undo: originalUndo && originalUndo.length ? originalUndo : entry.undo,
      });
      this.saveJournal(journal);
      return existing;
    }
    const created = {
      ...entry,
      id: `j-${now}-${Math.random().toString(36).slice(2, 8)}`,
      key: entry.key,
      timestamp: now,
      updatedAt: now,
      status: 'active',
      undo: entry.undo || [],
      changes: entry.changes || [],
    };
    journal.unshift(created);
    this.saveJournal(journal);
    return created;
  }

  getActive(key) {
    return this.loadJournal().find((j) => j.key === key && j.status === 'active');
  }

  markReverted(id) {
    const journal = this.loadJournal();
    const entry = journal.find((j) => j.id === id);
    if (entry && entry.status === 'active') {
      entry.status = 'reverted';
      entry.revertedAt = Date.now();
      entry.updatedAt = Date.now();
      this.saveJournal(journal);
    }
    return entry;
  }

  makeBackup(filePath, meta) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const backupPath = path.join(backupsDir(), `${id}-${path.basename(filePath)}.bak`);
    ensureDir(backupsDir());
    fs.copyFileSync(filePath, backupPath);
    writeJson(path.join(backupsDir(), `${id}.json`), {
      id,
      filePath,
      backupPath,
      createdAt: Date.now(),
      ...(meta || {}),
    });
    this.pruneBackups();
    return { id, backupPath };
  }

  pruneBackups() {
    const keep = Math.max(5, Number(this.loadState().settings.keepBackups) || 20);
    let names = [];
    try {
      names = fs.readdirSync(backupsDir()).filter((n) => n.endsWith('.json'));
    } catch {
      return;
    }
    if (names.length <= keep) return;
    const items = names
      .map((n) => ({ n, meta: readJson(path.join(backupsDir(), n), {}) }))
      .sort((a, b) => (b.meta.createdAt || 0) - (a.meta.createdAt || 0));
    for (const old of items.slice(keep)) {
      try {
        if (old.meta.backupPath) fs.unlinkSync(old.meta.backupPath);
        fs.unlinkSync(path.join(backupsDir(), old.n));
      } catch {
        // ignore
      }
    }
  }

  listBackups() {
    try {
      return fs
        .readdirSync(backupsDir())
        .filter((n) => n.endsWith('.json'))
        .map((n) => ({ name: n, ...readJson(path.join(backupsDir(), n), {}) }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch {
      return [];
    }
  }
}

module.exports = { Store, store: new Store(), DEFAULT_STATE, mergeState };
