const path = require('node:path');
const { execFile } = require('node:child_process');

const TWEAKS = require(path.join(__dirname, '..', '..', 'shared', 'tweaks.json'));
const TWEAK_BY_ID = new Map(TWEAKS.map((t) => [t.id, t]));
const TWEAK_IDS = TWEAKS.map((t) => t.id);

const HIGH_PERFORMANCE_GUID = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const ULTIMATE_GUID = 'e9a42b02-d5df-448d-aa00-03f14749eb61';

// Подгруппы и параметры схемы питания (GUID, чтобы не зависеть от локализации Windows).
const POWER = {
  cpuMin: { subgroup: 'SUB_PROCESSOR', setting: '893dee8e-2bef-41e0-89c6-b55d0929964c', alias: 'PROCTHROTTLEMIN', value: '100' },
  cpuBoost: { subgroup: 'SUB_PROCESSOR', setting: 'be337238-0d82-4146-a960-4f3749d470c7', alias: 'PERFBOOSTMODE', value: '2' },
  pcie: { subgroup: 'SUB_PCIEXPRESS', setting: 'ee12f906-d277-404b-b6da-e5fa1a576df5', alias: 'ASPM', value: '0' },
  usb: { subgroup: 'SUB_USB', setting: '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', alias: '', value: '0' },
};

const HKLM = 'SYSTEM\\CurrentControlSet\\Control\\PriorityControl';
const HKLM_GPU = 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers';
const HKCU_GAME = 'System\\GameConfigStore';
const HKCU_GAMEBAR = 'Software\\Microsoft\\GameBar';
const HKCU_DVR = 'Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR';
const HKCU_FX = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects';
const HKCU_LAYERS = 'Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';

function defaultRun(cmd, args = [], options = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: options.timeout ?? 20000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', windowsHide: true },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      },
    );
  });
}

function parseRegQuery(stdout, name) {
  for (const raw of String(stdout || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.toLowerCase().startsWith(name.toLowerCase())) continue;
    const m = /^(\S+)\s+(REG_\w+)\s*(.*)$/.exec(line);
    if (m && m[1].toLowerCase() === name.toLowerCase()) {
      return { existed: true, value: m[3].trim(), type: m[2] };
    }
  }
  return { existed: false, value: '', type: '' };
}

function parsePowerValue(stdout) {
  const m = /Current AC Power Setting Index:\s*0x([0-9a-fA-F]+)/.exec(String(stdout || ''));
  return m ? parseInt(m[1], 16) : null;
}

/** Applies and reverts Windows tweaks (registry and power plan) with journal undo steps. */
class WinTweaks {
  constructor(store, options = {}) {
    this.store = store;
    this.run = options.run || defaultRun;
    this.platform = options.platform || process.platform;
    this.exec = options.exec || null;
  }

  list() {
    return TWEAKS;
  }

  available() {
    return this.platform === 'win32';
  }

  listWithState() {
    const activeKeys = new Set(
      this.store.loadJournal().filter((j) => j.status === 'active' && String(j.key).startsWith('tweak:')).map((j) => j.key),
    );
    return TWEAKS.map((t) => ({ ...t, active: activeKeys.has(`tweak:${t.id}`) }));
  }

  /* ── Реестр ── */

  async regRead(root, key, name) {
    const res = await this.run('reg.exe', ['query', `${root}\\${key}`, '/v', name], { timeout: 8000 });
    if (!res.ok) return { existed: false, value: '', type: '' };
    return parseRegQuery(res.stdout, name);
  }

  async regRun(args, root) {
    let res = await this.run('reg.exe', args, { timeout: 15000 });
    if (res.ok) return res;
    if (String(root).toUpperCase() === 'HKLM') {
      // HKLM требует прав администратора: показываем UAC.
      const quoted = args.map((a) => `'${String(a).replace(/'/g, "''")}'`).join(',');
      const script = `$p = Start-Process -FilePath reg.exe -ArgumentList ${quoted} -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode`;
      res = await this.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 40000 });
    }
    if (!res.ok) {
      const text = `${res.stderr}\n${res.stdout}`.trim();
      throw new Error(text || `reg.exe завершился с кодом ${res.code}. Возможно, нужны права администратора.`);
    }
    return res;
  }

  async regWrite(root, key, name, value, type = 'REG_DWORD') {
    await this.regRun(['add', `${root}\\${key}`, '/v', name, '/t', type, '/d', String(value), '/f'], root);
  }

  async regDelete(root, key, name) {
    await this.regRun(['delete', `${root}\\${key}`, '/v', name, '/f'], root);
  }

  async registryWrite(item, root, key, name, value, type = 'REG_DWORD') {
    const cur = await this.regRead(root, key, name);
    const same = cur.existed && String(cur.value).toLowerCase() === String(value).toLowerCase();
    if (!same) await this.regWrite(root, key, name, value, type);
    item.undo.push({
      type: 'registry',
      root,
      key,
      name,
      existed: cur.existed,
      previous: cur.existed ? cur.value : '',
      regType: cur.type || type,
    });
  }

  async revertRegistryStep(step) {
    if (!['HKCU', 'HKLM'].includes(step.root)) throw new Error('Недопустимая ветка реестра.');
    if (!/^[A-Za-z0-9\\ _.-]+$/.test(step.key) || !/^[^\r\n"]+$/.test(step.name)) {
      throw new Error('Недопустимое имя параметра реестра.');
    }
    if (step.existed) {
      const type = ['REG_DWORD', 'REG_SZ', 'REG_EXPAND_SZ'].includes(step.regType) ? step.regType : 'REG_DWORD';
      await this.regWrite(step.root, step.key, step.name, step.previous, type);
    } else {
      await this.regDelete(step.root, step.key, step.name);
    }
  }

  /* ── Питание ── */

  async getActivePlan() {
    const res = await this.run('powercfg', ['/getactivescheme'], { timeout: 6000 });
    const text = `${res.stdout}\n${res.stderr}`;
    const guid = ((text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0] || '').toLowerCase();
    const nameMatch = text.match(/\(([^()]+)\)/);
    return { ok: res.ok, guid, name: nameMatch ? nameMatch[1].trim() : '' };
  }

  async setPowerScheme(guid) {
    const target = String(guid || '').toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(target)) throw new Error('Некорректный идентификатор схемы питания.');
    const res = await this.run('powercfg', ['/setactive', target], { timeout: 8000 });
    if (!res.ok) throw new Error((res.stderr || res.stdout || 'powercfg завершился с ошибкой').trim());
    return target;
  }

  async ensureScheme(guid) {
    const list = await this.run('powercfg', ['/list'], { timeout: 6000 });
    if (String(list.stdout).toLowerCase().includes(guid)) return guid;
    await this.run('powercfg', ['/duplicatescheme', guid], { timeout: 8000 });
    return guid;
  }

  async applyPowerScheme(item, guid, label) {
    const prev = await this.getActivePlan();
    if (!prev.ok) throw new Error('Не удалось прочитать активную схему питания.');
    if (prev.guid !== guid) {
      await this.ensureScheme(guid);
      await this.setPowerScheme(guid);
    }
    if (prev.guid && prev.guid !== guid) {
      item.undo.push({ type: 'power-scheme', previous: prev.guid });
      item.notes.push(`Прежняя схема: ${prev.name || prev.guid}. Откат вернёт её.`);
    }
    void label;
  }

  async readPowerValue(def) {
    const res = await this.run('powercfg', ['/q', 'SCHEME_CURRENT', def.subgroup, def.setting], { timeout: 8000 });
    return res.ok ? parsePowerValue(res.stdout) : null;
  }

  async setPowerValue(def, rawValue) {
    // powercfg принимает значение в шестнадцатеричном виде: 100% = 64, 2 = 2, 0 = 0.
    const text = String(rawValue).trim();
    const num = /^0x/i.test(text) ? parseInt(text.slice(2), 16) : parseInt(text, 10);
    if (!Number.isFinite(num) || num < 0) throw new Error('Недопустимое значение параметра питания.');
    const value = num.toString(16);
    const a = await this.run('powercfg', ['/setacvalueindex', 'SCHEME_CURRENT', def.subgroup, def.setting, value], { timeout: 8000 });
    if (!a.ok) throw new Error((a.stderr || a.stdout || 'powercfg не смог изменить параметр питания').trim());
    const b = await this.run('powercfg', ['/setactive', 'SCHEME_CURRENT'], { timeout: 8000 });
    if (!b.ok) throw new Error((b.stderr || b.stdout || 'powercfg не смог применить схему').trim());
  }

  async applyPowerValue(item, def, label) {
    const prev = await this.readPowerValue(def);
    await this.setPowerValue(def, def.value);
    if (prev !== null && String(prev) !== String(def.value)) {
      item.undo.push({ type: 'power-value', subgroup: def.subgroup, setting: def.setting, previous: prev });
    }
    item.notes.push(`Параметр схемы питания: ${label}. Прежнее значение: ${prev === null ? 'неизвестно' : prev}. Откат вернёт его.`);
  }

  async revertPowerStep(step) {
    if (step.type === 'power-scheme') {
      const prev = String(step.previous || '').toLowerCase();
      if (!/^[0-9a-f-]{36}$/.test(prev)) throw new Error('В записи нет прежней схемы питания.');
      await this.setPowerScheme(prev);
    } else if (step.type === 'power-value') {
      await this.setPowerValue({ subgroup: step.subgroup, setting: step.setting }, step.previous);
    }
  }

  /* ── Применение ── */

  async applyTweak(id, ctx = {}) {
    const meta = TWEAK_BY_ID.get(id);
    if (!meta) throw new Error('Неизвестный модуль настройки.');
    if (!this.available()) throw new Error('Настройки Windows доступны только на Windows 10/11.');
    const item = { undo: [], notes: [] };

    switch (id) {
      case 'power_profile':
        await this.applyPowerScheme(item, HIGH_PERFORMANCE_GUID, meta.title);
        break;
      case 'priority':
        await this.registryWrite(item, 'HKLM', HKLM, 'Win32PrioritySeparation', 38);
        break;
      case 'hags':
        await this.registryWrite(item, 'HKLM', HKLM_GPU, 'HwSchMode', 2);
        item.notes.push('Чтобы изменение заработало, перезагрузи Windows. Откат тоже требует перезагрузки.');
        break;
      case 'gamemode':
        await this.registryWrite(item, 'HKCU', HKCU_GAMEBAR, 'AutoGameModeEnabled', 1);
        break;
      case 'gamedvr':
        await this.registryWrite(item, 'HKCU', HKCU_GAME, 'GameDVR_Enabled', 0);
        await this.registryWrite(item, 'HKCU', HKCU_DVR, 'AppCaptureEnabled', 0);
        break;
      case 'fullscreen_opt': {
        const exe = String(ctx.exePath || '');
        if (!exe || !/\.exe$/i.test(exe)) {
          throw new Error('Не найден путь к RustClient.exe. Проверь, что Rust установлен и найден на странице «Обзор».');
        }
        await this.registryWrite(item, 'HKCU', HKCU_LAYERS, exe, '~ DISABLEDXMAXIMIZEDWINDOWEDMODE', 'REG_SZ');
        break;
      }
      case 'ultimate_power':
        await this.applyPowerScheme(item, ULTIMATE_GUID, meta.title);
        break;
      case 'cpu_min_100':
        await this.applyPowerValue(item, POWER.cpuMin, 'минимальное состояние процессора 100%');
        break;
      case 'cpu_boost_aggressive':
        await this.applyPowerValue(item, POWER.cpuBoost, 'агрессивный буст процессора');
        break;
      case 'pcie_aspm_off':
        await this.applyPowerValue(item, POWER.pcie, 'энергосбережение PCI Express выключено');
        break;
      case 'usb_suspend_off':
        await this.applyPowerValue(item, POWER.usb, 'сон USB-устройств выключен');
        break;
      case 'visual_fx':
        await this.registryWrite(item, 'HKCU', HKCU_FX, 'VisualFXSetting', 2);
        item.notes.push('Изменение применится после перезапуска проводника (F5 не помогает) или выхода из Windows.');
        break;
      default:
        throw new Error('Неизвестный модуль настройки.');
    }

    return {
      undo: item.undo,
      details: [`${meta.what} ${meta.effect}`, ...item.notes, `Риск: ${meta.riskText}`],
    };
  }

  async applyTweaks(ids, source = 'windows', ctx = {}) {
    const validIds = Array.isArray(ids) ? [...new Set(ids)].filter((id) => TWEAK_BY_ID.has(id)) : [];
    const applied = [];
    const skipped = [];
    const failed = [];
    for (const id of validIds) {
      const key = `tweak:${id}`;
      if (this.store.getActive(key)) {
        skipped.push(id);
        continue;
      }
      const meta = TWEAK_BY_ID.get(id);
      try {
        const payload = await this.applyTweak(id, ctx);
        const label = meta.group === 'boost' ? 'Разгон' : 'Windows';
        this.store.upsertJournal({
          key,
          title: `${label} · ${meta.title}`,
          subtitle: meta.short,
          category: meta.group === 'boost' ? 'boost' : 'pc',
          meta: { source, group: meta.group, risk: meta.risk },
          details: payload.details,
          undo: payload.undo,
        });
        applied.push(id);
      } catch (error) {
        failed.push({ id, error: error.message });
      }
    }
    if (applied.length === 0 && failed.length === 0) {
      return { ok: true, message: 'Выбранные настройки уже активны.', skipped, failed, journal: this.store.loadJournal() };
    }
    const parts = [`Применено настроек: ${applied.length}`];
    if (skipped.length) parts.push(`уже были активны: ${skipped.length}`);
    if (failed.length) parts.push(`не удалось: ${failed.map((f) => `${TWEAK_BY_ID.get(f.id).title} — ${f.error}`).join('; ')}`);
    return {
      ok: failed.length === 0,
      message: `${parts.join('. ')}.`,
      skipped,
      failed,
      journal: this.store.loadJournal(),
    };
  }

  async undoEntry(entry) {
    const steps = Array.isArray(entry.undo) ? entry.undo : [];
    for (const step of steps) {
      if (step.type === 'registry') await this.revertRegistryStep(step);
      else if (step.type === 'power-scheme' || step.type === 'power-value') await this.revertPowerStep(step);
    }
    this.store.markReverted(entry.id);
    return { ok: true, errors: [] };
  }
}

module.exports = {
  WinTweaks,
  TWEAKS,
  TWEAK_BY_ID,
  TWEAK_IDS,
  HIGH_PERFORMANCE_GUID,
  ULTIMATE_GUID,
  POWER,
  parseRegQuery,
  parsePowerValue,
};
