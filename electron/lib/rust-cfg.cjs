const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { BY_KEY, normalizeValue } = require('./catalog.cjs');
const { writeFileAtomic } = require('./paths.cjs');

const ENTRY_RE = /^(\s*)([A-Za-z0-9_.]+)([ \t]+)(.*)$/;

/** Parser and serializer for Rust cfg/client.cfg. Keeps every foreign line as-is. */
class ClientCfg {
  constructor(text = '') {
    this.eol = '\n';
    this.lines = [];
    if (text) this.parse(text);
  }

  parse(text) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    this.lines = [];
    const rows = text.split(/\r?\n/);
    if (rows.length && rows[rows.length - 1] === '') rows.pop();
    for (const line of rows) {
      const m = ENTRY_RE.exec(line);
      if (!m || m[2].startsWith('#')) {
        this.lines.push({ type: 'raw', raw: line });
        continue;
      }
      const rawValue = m[4].trim();
      let value = rawValue;
      if (rawValue.length >= 2 && rawValue[0] === '"' && rawValue[rawValue.length - 1] === '"') {
        value = rawValue.slice(1, -1).replace(/\\"/g, '"');
      }
      this.lines.push({ type: 'entry', key: m[2], value, raw: line });
    }
    return this;
  }

  get(key) {
    const line = this.lines.find((l) => l.type === 'entry' && l.key === key);
    return line ? line.value : null;
  }

  has(key) {
    return this.lines.some((l) => l.type === 'entry' && l.key === key);
  }

  keys() {
    return this.lines.filter((l) => l.type === 'entry').map((l) => l.key);
  }

  values() {
    const out = {};
    for (const line of this.lines) {
      if (line.type === 'entry') out[line.key] = line.value;
    }
    return out;
  }

  set(key, value) {
    const text = String(value).replace(/"/g, '\\"');
    const line = this.lines.find((l) => l.type === 'entry' && l.key === key);
    if (line) {
      line.value = text;
      line.raw = `${key} "${text}"`;
    } else {
      this.lines.push({ type: 'entry', key, value: text, raw: `${key} "${text}"` });
    }
    return this;
  }

  toText() {
    if (!this.lines.length) return '';
    return `${this.lines.map((l) => (l.type === 'entry' ? `${l.key} "${l.value}"` : l.raw)).join(this.eol)}${this.eol}`;
  }

  diff(target) {
    const current = this.values();
    const out = [];
    for (const [key, raw] of Object.entries(target || {})) {
      const convar = BY_KEY.get(key);
      if (!convar) continue;
      const to = normalizeValue(convar, raw);
      if (to === null) continue;
      const from = Object.prototype.hasOwnProperty.call(current, key) ? current[key] : null;
      if (from === to) continue;
      out.push({ key, from, to, added: from === null, label: convar.label, group: convar.group });
    }
    return out;
  }
}

function hashText(text) {
  return crypto.createHash('sha1').update(text, 'utf8').digest('hex');
}

/** Applies validated settings to client.cfg with backup and journal entry. */
class CfgService {
  constructor(store) {
    this.store = store;
  }

  isRunning() {
    if (process.env.FNTUNE_RUST_RUNNING === '1') return true;
    if (process.env.FNTUNE_RUST_RUNNING === '0') return false;
    try {
      if (process.platform === 'win32') {
        for (const exe of ['RustClient.exe', 'Rust.exe']) {
          const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/NH'], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 4000,
          });
          if (out.toLowerCase().includes(exe.toLowerCase())) return true;
        }
        return false;
      }
      const out = execFileSync('pgrep', ['-f', 'RustClient'], { encoding: 'utf8', timeout: 1500 });
      return Boolean(out.trim());
    } catch {
      return false;
    }
  }

  read(cfgPath) {
    if (!cfgPath || !fs.existsSync(cfgPath)) {
      return { exists: false, cfgPath: cfgPath || '', values: {}, keys: [] };
    }
    const text = fs.readFileSync(cfgPath, 'utf8');
    const cfg = new ClientCfg(text);
    return { exists: true, cfgPath, text, hash: hashText(text), values: cfg.values(), keys: cfg.keys() };
  }

  apply({ cfgPath, changes, title, subtitle, meta, details }) {
    if (this.isRunning()) {
      return { ok: false, message: 'Rust запущен. Закрой игру и попробуй снова — иначе игра перезапишет файл.' };
    }
    if (!cfgPath || !fs.existsSync(cfgPath)) {
      return { ok: false, message: 'Файл client.cfg не найден. Запусти Rust один раз и выйди из игры, потом нажми «Обновить».' };
    }
    let original;
    try {
      original = fs.readFileSync(cfgPath, 'utf8');
    } catch (error) {
      return { ok: false, message: `Не удалось прочитать client.cfg: ${error.message}` };
    }
    const cfg = new ClientCfg(original);
    const diff = [];
    for (const [key, raw] of Object.entries(changes || {})) {
      const convar = BY_KEY.get(key);
      if (!convar) continue; // whitelist only
      const value = normalizeValue(convar, raw);
      if (value === null) continue;
      const from = cfg.has(key) ? cfg.get(key) : null;
      if (from === value) continue;
      cfg.set(key, value);
      diff.push({ key, from, to: value, added: from === null, label: convar.label, group: convar.group });
    }
    if (!diff.length) {
      return { ok: true, message: 'Значения уже совпадают — менять нечего.', diff: [], unchanged: true };
    }
    let backup;
    try {
      backup = this.store.makeBackup(cfgPath, { kind: 'cfg', title: subtitle || title || 'client.cfg' });
    } catch (error) {
      return { ok: false, message: `Не удалось сделать резервную копию: ${error.message}` };
    }
    const nextText = cfg.toText();
    try {
      writeFileAtomic(cfgPath, nextText);
    } catch (error) {
      return { ok: false, message: `Не удалось записать client.cfg: ${error.message}` };
    }
    const added = diff.filter((d) => d.added).length;
    const changed = diff.length - added;
    const parts = [];
    if (changed) parts.push(`изменено ${changed}`);
    if (added) parts.push(`добавлено ${added}`);
    const entry = this.store.upsertJournal({
      key: 'rust-cfg',
      title: title || 'Графика Rust',
      subtitle: subtitle || `client.cfg · ${parts.join(', ')}`,
      category: 'other',
      meta: meta || {},
      details: details && details.length ? details : [`Изменено параметров: ${diff.length}.`, 'Перед записью сделана резервная копия. Игра должна быть закрыта.'],
      changes: diff,
      undo: [{ type: 'file', path: cfgPath, existed: true, backupPath: backup.backupPath }],
    });
    return {
      ok: true,
      message: `${title || 'Настройки'} применено: ${parts.join(', ') || 'без изменений'}.`,
      diff,
      entry,
      hash: hashText(nextText),
      backup: backup.id,
    };
  }

  restore(entry) {
    const step = entry && Array.isArray(entry.undo) ? entry.undo[0] : null;
    if (!step || !step.path) throw new Error('В записи журнала нет файла для возврата.');
    if (this.isRunning()) throw new Error('Rust запущен. Закрой игру, потом возвращай настройки.');
    if (!step.backupPath || !fs.existsSync(step.backupPath)) throw new Error('Резервная копия не найдена.');
    const text = fs.readFileSync(step.backupPath, 'utf8');
    writeFileAtomic(step.path, text);
    return hashText(text);
  }
}

module.exports = { ClientCfg, CfgService, hashText };
