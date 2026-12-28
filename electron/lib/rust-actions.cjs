const fs = require('node:fs');
const catalog = require('./catalog.cjs');
const systemLib = require('./system.cjs');
const { RustLocator } = require('./rust-path.cjs');
const { CfgService, ClientCfg, hashText } = require('./rust-cfg.cjs');
const { WinTweaks } = require('./win-tweaks.cjs');
const { RustLab } = require('./rust-lab.cjs');
const { SettingsWatch } = require('./settings-watch.cjs');

const BRANCH_LABEL = { unity: 'обычный Rust (Unity)', 'new-engine': 'бета new-engine' };

/** Service layer: bootstrap, previews, apply, rollback, imports. */
class RustApp {
  constructor(store, options = {}) {
    this.store = store;
    this.locator = options.locator || new RustLocator();
    this.cfg = new CfgService(store);
    this.winTweaks = options.winTweaks || new WinTweaks(store, options.winOptions || {});
    this.lab = options.lab || new RustLab(store);
    this.watch = new SettingsWatch(store, this.cfg);
    this.version = options.version || '0.1.0';
  }

  currentValues() {
    const state = this.store.loadState();
    const rust = this.locator.detect(state.rust);
    if (!rust.cfgExists) return { rust, values: {}, keys: [] };
    const rd = this.cfg.read(rust.cfgPath);
    return { rust, values: rd.values, keys: rd.keys, hash: rd.hash };
  }

  validateChanges(changes) {
    const normalized = {};
    const unknown = [];
    const errors = [];
    for (const [key, raw] of Object.entries(changes || {})) {
      const convar = catalog.BY_KEY.get(key);
      if (!convar) {
        unknown.push(key);
        continue;
      }
      const value = catalog.normalizeValue(convar, raw);
      if (value === null) {
        errors.push(`${key}: недопустимое значение «${raw}»`);
        continue;
      }
      normalized[key] = value;
    }
    return { normalized, unknown, errors };
  }

  buildDiff(values, normalized) {
    const diff = [];
    for (const [key, to] of Object.entries(normalized)) {
      const convar = catalog.BY_KEY.get(key);
      const from = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
      if (from === to) continue;
      diff.push({ key, from, to, added: from === null, label: convar.label, group: convar.group });
    }
    return diff;
  }

  previewChanges(changes) {
    const { rust, values } = this.currentValues();
    const { normalized, unknown, errors } = this.validateChanges(changes);
    return {
      ok: errors.length === 0,
      rust,
      diff: this.buildDiff(values, normalized),
      unknown,
      errors,
      normalized,
    };
  }

  previewProfile(id) {
    const profile = catalog.PROFILES.find((p) => p.id === id);
    if (!profile) return { ok: false, message: 'Профиль не найден.', diff: [], errors: [] };
    return { ...this.previewChanges(profile.settings), profileId: id };
  }

  previewBuild(id) {
    const build = catalog.BUILDS.find((b) => b.id === id);
    if (!build) return { ok: false, message: 'Сборка не найдена.', diff: [], errors: [] };
    return { ...this.previewChanges(build.settings), buildId: id };
  }

  previewImport(text) {
    const parsed = new ClientCfg(text);
    const values = parsed.values();
    const validChanges = {};
    const unknown = [];
    for (const [key, value] of Object.entries(values)) {
      const convar = catalog.BY_KEY.get(key);
      if (!convar) {
        unknown.push(key);
        continue;
      }
      if (catalog.normalizeValue(convar, value) === null) {
        unknown.push(key);
        continue;
      }
      validChanges[key] = value;
    }
    const preview = this.previewChanges(validChanges);
    return {
      ok: true,
      total: Object.keys(values).length,
      accepted: Object.keys(preview.normalized).length,
      unknownCount: unknown.length,
      unknown: unknown.slice(0, 40),
      diff: preview.diff,
      errors: preview.errors,
      normalized: preview.normalized,
    };
  }

  applyChanges({ changes, title, subtitle, meta, details, profileId }) {
    const { rust, values } = this.currentValues();
    const { normalized, errors } = this.validateChanges(changes);
    if (errors.length) return { ok: false, message: `Ошибка в настройках: ${errors[0]}` };
    const res = this.cfg.apply({ cfgPath: rust.cfgPath, changes: normalized, title, subtitle, meta, details });
    if (!res.ok) return res;
    let state = this.store.loadState();
    if (!res.unchanged) {
      state = this.store.saveStatePatch({ lastApplied: { hash: res.hash, at: Date.now(), profileId: profileId || null } });
    }
    return {
      ok: true,
      message: res.message,
      diff: res.diff,
      unchanged: Boolean(res.unchanged),
      state,
      journal: this.store.loadJournal(),
      resetDetected: false,
      totalBefore: Object.keys(values).length,
    };
  }

  applyProfile(id) {
    const profile = catalog.PROFILES.find((p) => p.id === id);
    if (!profile) return { ok: false, message: 'Профиль не найден.' };
    return this.applyChanges({
      changes: profile.settings,
      title: `Графика Rust · ${profile.name}`,
      subtitle: `${profile.name} · ${BRANCH_LABEL[profile.branch] || profile.branch}`,
      meta: { profileId: profile.id, source: profile.source },
      details: [...profile.notes, ...profile.risks],
      profileId: profile.id,
    });
  }

  applyBuild(id) {
    const build = catalog.BUILDS.find((b) => b.id === id);
    if (!build) return { ok: false, message: 'Сборка не найдена.' };
    return this.applyChanges({
      changes: build.settings,
      title: `Сборка · ${build.author}`,
      subtitle: `${build.title} · ${build.date}`,
      meta: { buildId: build.id, source: build.sourceUrl },
      details: [build.note, ...build.risks],
    });
  }

  applySettings({ settings, title }) {
    return this.applyChanges({
      changes: settings || {},
      title: title || 'Графика Rust · свои настройки',
      subtitle: 'client.cfg · ручная настройка',
      meta: { source: 'tuning' },
      details: ['Изменены только выбранные параметры из белого списка. Остальные строки файла не тронуты.'],
    });
  }

  applyImport(text) {
    const preview = this.previewImport(text);
    if (!preview.accepted) {
      return { ok: false, message: 'В этом файле нет параметров из белого списка FNTune.' };
    }
    return this.applyChanges({
      changes: preview.normalized,
      title: 'Импорт client.cfg',
      subtitle: `client.cfg · принято ${preview.accepted} из ${preview.total} строк`,
      meta: { source: 'import' },
      details: [`Файл принят: ${preview.accepted} параметров. Неизвестных строк отброшено: ${preview.unknownCount}.`],
    });
  }

  async rollback(target = {}) {
    let active = this.store.loadJournal().filter((j) => j.status === 'active');
    if (target.all) {
      active = active.sort((a, b) => b.updatedAt - a.updatedAt);
    } else if (target.id) {
      active = active.filter((j) => j.id === target.id);
    } else if (target.key) {
      active = active.filter((j) => j.key === target.key);
    }
    const cfgEntries = active.filter((j) => j.key === 'rust-cfg').slice(0, 1);
    const tweakEntries = active.filter((j) => String(j.key).startsWith('tweak:'));
    const entries = target.all ? active : [...cfgEntries, ...tweakEntries];
    if (!entries.length) return { ok: false, message: 'Нет активных изменений для возврата.' };
    if (cfgEntries.length && this.cfg.isRunning()) {
      return { ok: false, message: 'Rust запущен. Закрой игру, потом возвращай настройки.' };
    }
    let restored = 0;
    let cfgRestored = false;
    for (const entry of entries) {
      try {
        if (entry.key === 'rust-cfg') {
          this.cfg.restore(entry);
          this.store.markReverted(entry.id);
          cfgRestored = true;
        } else if (String(entry.key).startsWith('tweak:')) {
          await this.winTweaks.undoEntry(entry);
        } else {
          continue;
        }
        restored += 1;
      } catch (error) {
        return {
          ok: false,
          message: `Возвращено ${restored} из ${entries.length}. Ошибка: ${error.message}`,
          state: this.store.loadState(),
          journal: this.store.loadJournal(),
        };
      }
    }
    const stillActive = this.store.getActive('rust-cfg');
    const state = cfgRestored || !stillActive
      ? this.store.saveStatePatch({ lastApplied: stillActive ? this.store.loadState().lastApplied : null })
      : this.store.loadState();
    let message;
    if (target.all) message = `Все изменения возвращены: ${restored}.`;
    else if (entries.length === 1) message = `Возвращено: ${entries[0].title}.`;
    else message = `Возвращено записей: ${restored}.`;
    if (!target.all && stillActive) message += ' Остались более старые изменения client.cfg.';
    return {
      ok: true,
      message,
      state,
      journal: this.store.loadJournal(),
    };
  }

  async applyTweaks(ids, source = 'windows') {
    const state = this.store.loadState();
    const rust = this.locator.detect(state.rust);
    return this.winTweaks.applyTweaks(ids, source, { exePath: rust.exePath });
  }

  resolveLabVariant(variantId) {
    const text = String(variantId || '');
    const sep = text.indexOf(':');
    if (sep <= 0) return null;
    const kind = text.slice(0, sep);
    const id = text.slice(sep + 1);
    if (kind === 'profile') {
      const profile = catalog.PROFILES.find((p) => p.id === id);
      if (!profile) return null;
      return { kind: 'profile', id: profile.id, name: profile.name, sub: profile.gpu || BRANCH_LABEL[profile.branch] || profile.branch };
    }
    if (kind === 'build') {
      const build = catalog.BUILDS.find((b) => b.id === id);
      if (!build) return null;
      return { kind: 'build', id: build.id, name: `${build.author} · ${build.title}`, sub: build.pc || build.date || '' };
    }
    return null;
  }

  labVariantDef(variant, exp, label) {
    const prefix = `Лаборатория A/B · вариант ${label} «${variant.name}»`;
    if (variant.kind === 'profile') {
      const profile = catalog.PROFILES.find((p) => p.id === variant.id);
      if (!profile) return null;
      return {
        settings: profile.settings,
        title: prefix,
        subtitle: `${profile.name} · ${BRANCH_LABEL[profile.branch] || profile.branch}`,
        meta: { profileId: profile.id, source: 'lab', experimentId: exp.id },
        details: [`Эксперимент A/B, вариант ${label}: профиль «${profile.name}».`, ...profile.notes],
        profileId: profile.id,
      };
    }
    const build = catalog.BUILDS.find((b) => b.id === variant.id);
    if (!build) return null;
    return {
      settings: build.settings,
      title: prefix,
      subtitle: `${build.author} · ${build.title} · ${build.date}`,
      meta: { buildId: build.id, source: 'lab', experimentId: exp.id },
      details: [`Эксперимент A/B, вариант ${label}: сборка «${build.author} — ${build.title}».`, build.note],
      profileId: null,
    };
  }

  labStart(input = {}) {
    const a = this.resolveLabVariant(input.aId);
    const b = this.resolveLabVariant(input.bId);
    if (!a || !b) return { ok: false, message: 'Вариант не найден. Выбери профиль или сборку из списка.' };
    const res = this.lab.create({ a, b });
    return res.ok ? { ok: true, message: res.message, lab: this.lab.list() } : res;
  }

  labApply(id) {
    const exp = this.lab.find(id);
    if (!exp) return { ok: false, message: 'Эксперимент не найден.' };
    if (exp.status !== 'running' || exp.step === 'done') return { ok: false, message: 'Эксперимент уже завершён.' };
    const step = exp.step;
    const variant = exp[step];
    const def = this.labVariantDef(variant, exp, step.toUpperCase());
    if (!def) return { ok: false, message: 'Вариант не найден в каталоге.' };
    const res = this.applyChanges({ ...def, changes: def.settings });
    if (!res.ok) return res;
    this.lab.setApplied(id, step);
    const already = res.unchanged ? ' Значения уже совпадали. ' : ' ';
    return {
      ...res,
      message: `Вариант ${step.toUpperCase()} «${variant.name}» применён.${already}Поиграй 10–15 минут в одном и том же месте и запиши средний FPS.`,
    };
  }

  labRecord(id, input) {
    return this.lab.record(id, input || {});
  }

  labKeep(id, which) {
    const exp = this.lab.find(id);
    if (!exp) return { ok: false, message: 'Эксперимент не найден.' };
    if (exp.status !== 'done') return { ok: false, message: 'Эксперимент ещё не завершён.' };
    if (which !== 'a' && which !== 'b') return { ok: false, message: 'Выбери вариант A или B.' };
    const variant = exp[which];
    if (exp.applied !== which) {
      const def = this.labVariantDef(variant, exp, which.toUpperCase());
      if (!def) return { ok: false, message: 'Вариант не найден в каталоге.' };
      const res = this.applyChanges({ ...def, changes: def.settings });
      if (!res.ok) return res;
      this.lab.setApplied(id, which);
    }
    const res = this.lab.keep(id, which);
    return res.ok ? { ...res, message: `Оставлен вариант ${which.toUpperCase()}: «${variant.name}».` } : res;
  }

  labCancel(id) {
    return this.lab.cancel(id);
  }

  watchStatus() {
    return this.watch.status();
  }

  watchFix() {
    const active = this.store.getActive('rust-cfg');
    if (!active) return { ok: false, message: 'Сейчас нет активных правок FNTune — возвращать нечего.' };
    const changes = this.watch.expectedChanges();
    const count = Object.keys(changes).length;
    if (!count) return { ok: false, message: 'В активной правке нет параметров для возврата.' };
    const res = this.applyChanges({
      changes,
      title: 'Сторож настроек · вернуть настройки',
      subtitle: `${active.title} · ${count} параметров`,
      meta: { ...(active.meta || {}), source: 'watch' },
      details: ['Сторож заметил, что игра или Steam сбросили часть настроек. FNTune вернул прежние значения из белого списка. FOV, чувствительность и бинды не тронуты.'],
      profileId: active.meta && active.meta.profileId ? active.meta.profileId : null,
    });
    if (!res.ok) return res;
    if (!res.unchanged) {
      // Сохраняем полный список параметров за активной правкой: сторож должен следить за всеми, а не только за возвращёнными.
      const journal = this.store.loadJournal();
      const entry = journal.find((j) => j.id === active.id);
      if (entry) {
        entry.changes = active.changes;
        entry.title = active.title;
        entry.subtitle = active.subtitle;
        entry.details = [
          ...(active.details || []),
          `Сторож вернул настройки: параметров — ${res.diff ? res.diff.length : count} (${new Date().toLocaleString('ru-RU')}).`,
        ];
        entry.meta = { ...(active.meta || {}), source: 'watch', watchedAt: Date.now() };
        this.store.saveJournal(journal);
      }
    }
    return {
      ...res,
      message: res.unchanged ? 'Сторож: настройки уже на месте.' : `Сторож вернул настройки: параметров — ${res.diff ? res.diff.length : count}.`,
    };
  }

  backupNow() {
    const state = this.store.loadState();
    const rust = this.locator.detect(state.rust);
    if (!rust.cfgExists) return { ok: false, message: 'client.cfg не найден — сохранять нечего.' };
    try {
      const backup = this.store.makeBackup(rust.cfgPath, { kind: 'manual', title: 'Ручной бэкап client.cfg' });
      return { ok: true, message: `Резервная копия client.cfg сохранена (${backup.id}).` };
    } catch (error) {
      return { ok: false, message: `Не удалось сделать бэкап: ${error.message}` };
    }
  }

  async bootstrap() {
    const state = this.store.loadState();
    const system = await systemLib.getSystemInfo();
    const rust = this.locator.detect(state.rust);
    let values = {};
    let keys = [];
    let hash = '';
    if (rust.cfgExists) {
      const rd = this.cfg.read(rust.cfgPath);
      values = rd.values;
      keys = rd.keys;
      hash = rd.hash || '';
    }
    const active = this.store.getActive('rust-cfg');
    const watch = this.watch.status();
    const resetDetected = Boolean(active && state.lastApplied && state.lastApplied.hash && hash && state.lastApplied.hash !== hash);
    return {
      system,
      rust,
      state,
      journal: this.store.loadJournal(),
      profiles: catalog.PROFILES,
      builds: catalog.BUILDS,
      convars: catalog.CONVARS,
      groups: catalog.GROUPS,
      flags: catalog.FLAGS,
      launchPresets: catalog.LAUNCH_PRESETS,
      values,
      keys,
      hash,
      resetDetected,
      suggestedProfile: catalog.suggestProfile({ gpu: system.gpu, vramMb: system.vramMb, branch: rust.branch }),
      tweaks: this.winTweaks.listWithState(),
      tweaksAvailable: this.winTweaks.available(),
      lab: this.lab.list(),
      watch,
      version: this.version,
    };
  }

  saveState(patch) {
    return this.store.saveStatePatch(patch || {});
  }
}

module.exports = { RustApp, BRANCH_LABEL, hashText, fs };
