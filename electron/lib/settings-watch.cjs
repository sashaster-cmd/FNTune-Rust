const fs = require('node:fs');
const { ClientCfg } = require('./rust-cfg.cjs');

/** Watches the active client.cfg edits and reports values that the game or a preset reset. */
class SettingsWatch {
  constructor(store, cfg) {
    this.store = store;
    this.cfg = cfg;
  }

  status() {
    const state = this.store.loadState();
    const enabled = state.settings.watch !== false;
    const base = {
      enabled,
      status: 'idle',
      title: '',
      subtitle: '',
      appliedAt: null,
      checkedAt: Date.now(),
      drifted: [],
      total: 0,
      rustRunning: false,
      cfgMissing: false,
    };
    const active = this.store.getActive('rust-cfg');
    if (!active) return base;
    const changes = Array.isArray(active.changes) ? active.changes : [];
    base.title = active.title || '';
    base.subtitle = active.subtitle || '';
    base.appliedAt = active.updatedAt || active.timestamp || null;
    base.total = changes.length;
    if (!changes.length) return { ...base, status: enabled ? 'ok' : 'off' };

    const cfgPath = active.undo && active.undo[0] && active.undo[0].path ? active.undo[0].path : '';
    let values = null;
    if (cfgPath && fs.existsSync(cfgPath)) {
      try {
        values = new ClientCfg(fs.readFileSync(cfgPath, 'utf8')).values();
      } catch {
        values = null;
      }
    }
    const drifted = [];
    if (values) {
      for (const change of changes) {
        const now = Object.prototype.hasOwnProperty.call(values, change.key) ? values[change.key] : null;
        if (now !== change.to) {
          drifted.push({
            key: change.key,
            label: change.label || change.key,
            expected: change.to,
            now,
            added: Boolean(change.added),
          });
        }
      }
    } else {
      base.cfgMissing = true;
      for (const change of changes) {
        drifted.push({
          key: change.key,
          label: change.label || change.key,
          expected: change.to,
          now: null,
          added: Boolean(change.added),
        });
      }
    }
    base.rustRunning = this.cfg.isRunning();
    if (!enabled) return { ...base, status: 'off', drifted };
    return { ...base, status: drifted.length ? 'reset' : 'ok', drifted };
  }

  expectedChanges() {
    const active = this.store.getActive('rust-cfg');
    if (!active || !Array.isArray(active.changes)) return {};
    const out = {};
    for (const change of active.changes) out[change.key] = change.to;
    return out;
  }
}

module.exports = { SettingsWatch };
