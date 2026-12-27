import type {
  ActionResult,
  AppState,
  Bootstrap,
  Build,
  Convar,
  DiffRow,
  Flag,
  ImportPreview,
  JournalEntry,
  LaunchPreset,
  Profile,
  Tweak,
  FntuneApi,
  PreviewResult,
  UpdaterStatus,
} from '../types';
import convarsRaw from '../../shared/convars.json';
import profilesRaw from '../../shared/profiles.json';
import buildsRaw from '../../shared/builds.json';
import launchRaw from '../../shared/launch.json';
import tweaksRaw from '../../shared/tweaks.json';

const STORAGE_KEY = 'fntune-rust:mock:v1';

const GROUPS: Record<string, string> = {
  render: 'Рендер и кадры',
  shadows: 'Тени',
  world: 'Мир и детали',
  water: 'Вода',
  effects: 'Эффекты',
  gameplay: 'Геймплей и видимость',
};

const DEMO_DEFAULTS: Record<string, string> = {
  'graphics.renderscale': '1',
  'graphics.vsync': '1',
  'fps.limit': '0',
  'fps.limitinmenu': 'True',
  'fps.limitinbackground': 'True',
  'effects.antialiasing': '2',
  'graphics.reflexmode': '1',
  'graphics.maxqueuedframes': '1',
  'graphics.shadowmode': '4',
  'graphicssettings.shadowqualitypreset': '3',
  'graphics.shadowlights': '3',
  'graphicssettings.shadowcascades': '4',
  'graphicssettings.shadowresolution': '3',
  'graphics.shadowfilteringquality': '3',
  'graphics.aggressiveshadowlod': 'True',
  'graphics.aggressiveshadowlodwearable': 'True',
  'graphics.impostorshadows': 'False',
  'graphics.contactshadows': 'True',
  'graphics.volumetric_clouds': '4',
  'graphics.grassshadows': 'True',
  'graphics.drawdistance': '2500',
  'graphics.lodbias': '1',
  'graphics.hlod': 'True',
  'graphics.parallax': '2',
  'graphics.af': '16',
  'graphicssettings.globaltexturemipmaplimit': '0',
  'graphicssettings.enablelodcrossfade': 'True',
  'graphicssettings.billboardsfacecameraposition': 'False',
  'mesh.quality': '200',
  'tree.quality': '200',
  'tree.meshes': '100',
  'terrain.quality': '100',
  'grass.quality': '100',
  'grass.distance': '100',
  'grass.displacement': 'True',
  'decor.quality': '100',
  'water.quality': '2',
  'water.reflections': '2',
  'reflection.planarreflections': 'False',
  'effects.ao': 'True',
  'effects.bloom': 'False',
  'effects.shafts': 'False',
  'effects.motionblur': 'False',
  'effects.dof': 'False',
  'effects.lensdirt': 'False',
  'effects.vignet': 'False',
  'effects.sharpen': 'False',
  'effects.hurtoverlay': 'False',
  'effects.otherplayerslightflares': 'False',
  'effects.creationeffects': 'False',
  'effects.maxgibs': '1',
  'graphicssettings.softparticles': 'True',
  'graphicssettings.particleraycastbudget': '1024',
  'graphicssettings.pixellightcount': '8',
  'particle.quality': '100',
  'sss.enabled': 'True',
  'client.headbob': 'True',
  'client.hurtpunch': 'True',
  'client.hitcross': 'True',
  'ui.showinventoryplayer': 'True',
  'legs.enablelegs': 'True',
  'player.footik': 'True',
};

const convars: Convar[] = (convarsRaw as Array<Record<string, unknown>>).map((c) => ({
  key: String(c.k),
  group: String(c.g),
  label: String(c.l),
  type: c.t as Convar['type'],
  values: (c.v as string[] | undefined) || null,
  min: typeof c.min === 'number' ? c.min : null,
  max: typeof c.max === 'number' ? c.max : null,
  step: typeof c.step === 'number' ? c.step : null,
  cost: String(c.cost || '—'),
  vis: String(c.vis || '·'),
  branch: (c.b as Convar['branch']) || 'both',
  note: String(c.n || ''),
}));
const convarsByKey = new Map(convars.map((c) => [c.key, c]));

const profiles: Profile[] = (profilesRaw as Array<Record<string, unknown>>).map((p) => ({
  id: String(p.id),
  name: String(p.name),
  branch: (p.branch as Profile['branch']) || 'unity',
  gpu: String(p.gpu || ''),
  goal: (p.goal as Profile['goal']) || 'balanced',
  settings: { ...(p.settings as Record<string, string>) },
  notes: (p.notes as string[]) || [],
  risks: (p.risks as string[]) || [],
  source: String(p.source || ''),
}));

const buildsBase = (buildsRaw as { base: Record<string, string>; cards: Array<Record<string, unknown>> }).base;
const builds: Build[] = (buildsRaw as { cards: Array<Record<string, unknown>> }).cards.map((b) => ({
  id: String(b.id),
  author: String(b.author),
  title: String(b.title),
  sourceUrl: String(b.sourceUrl),
  branch: (b.branch as Build['branch']) || 'unity',
  pc: String(b.pc || ''),
  goal: (b.goal as Build['goal']) || 'balanced',
  date: String(b.date || ''),
  note: String(b.note || ''),
  risks: (b.risks as string[]) || [],
  settings: b.branch === 'new-engine' ? { ...(b.settings as Record<string, string>) } : { ...buildsBase, ...(b.settings as Record<string, string>) },
}));

const flags = launchRaw.flags as Flag[];
const launchPresets = launchRaw.presets as LaunchPreset[];
const tweakDefs = tweaksRaw as Array<Omit<Tweak, 'active'>>;

function normalizeValue(convar: Convar, raw: unknown): string | null {
  if (convar.type === 'bool') {
    if (typeof raw === 'boolean') return raw ? 'True' : 'False';
    const s = String(raw).trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'да'].includes(s)) return 'True';
    if (['false', '0', 'no', 'off', 'нет'].includes(s)) return 'False';
    return null;
  }
  if (convar.type === 'boolNum') {
    if (raw === true) return '1';
    if (raw === false) return '0';
    const s = String(raw).trim().toLowerCase();
    if (['1', 'true', 'on', 'да'].includes(s)) return '1';
    if (['0', 'false', 'off', 'нет'].includes(s)) return '0';
    return null;
  }
  if (convar.type === 'enum') {
    const s = String(raw).trim();
    return convar.values && convar.values.includes(s) ? s : null;
  }
  if (convar.type === 'int') {
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n < (convar.min ?? 0) || n > (convar.max ?? 0)) return null;
    return String(n);
  }
  if (convar.type === 'float') {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < (convar.min ?? 0) || n > (convar.max ?? 0)) return null;
    const step = convar.step || 0.1;
    return String(Math.round(n / step) * step);
  }
  return null;
}

function validateChanges(changes: Record<string, unknown>) {
  const normalized: Record<string, string> = {};
  const unknown: string[] = [];
  const errors: string[] = [];
  for (const [key, raw] of Object.entries(changes || {})) {
    const convar = convarsByKey.get(key);
    if (!convar) {
      unknown.push(key);
      continue;
    }
    const value = normalizeValue(convar, raw);
    if (value === null) {
      errors.push(`${key}: недопустимое значение «${raw}»`);
      continue;
    }
    normalized[key] = value;
  }
  return { normalized, unknown, errors };
}

function buildDiff(values: Record<string, string>, normalized: Record<string, string>): DiffRow[] {
  const diff: DiffRow[] = [];
  for (const [key, to] of Object.entries(normalized)) {
    const convar = convarsByKey.get(key);
    const from = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    if (from === to) continue;
    diff.push({ key, from, to, added: from === null, label: convar?.label, group: convar?.group });
  }
  return diff;
}

function defaultValues(): Record<string, string> {
  const out: Record<string, string> = { ...DEMO_DEFAULTS };
  for (const c of convars) {
    if (Object.prototype.hasOwnProperty.call(out, c.key)) continue;
    if (c.type === 'enum' && c.values && c.values.length) out[c.key] = c.values[c.values.length - 1];
    else if (c.type === 'bool') out[c.key] = 'True';
    else if (c.type === 'boolNum') out[c.key] = '1';
    else if (c.type === 'int') out[c.key] = String(c.min ?? 1);
    else out[c.key] = '1';
  }
  return out;
}

function defaultState(): AppState {
  return {
    rust: { cfgPath: 'C:\\SteamLibrary\\steamapps\\common\\Rust\\cfg\\client.cfg', steamDir: 'C:\\Program Files (x86)\\Steam' },
    launchOptions: '+fps.limit 141',
    settings: { confirm: true, keepBackups: 20 },
    lastApplied: null,
  };
}

interface DemoStore {
  values: Record<string, string>;
  state: AppState;
  journal: JournalEntry[];
}

function loadDemoStore(): DemoStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoStore>;
      return {
        values: { ...defaultValues(), ...(parsed.values || {}) },
        state: { ...defaultState(), ...(parsed.state || {}) },
        journal: Array.isArray(parsed.journal) ? parsed.journal : [],
      };
    }
  } catch {
    // localStorage недоступен — работаем в памяти
  }
  return { values: defaultValues(), state: defaultState(), journal: [] };
}

export function createMockApi(): FntuneApi {
  let demo = loadDemoStore();
  const eventSubs = new Set<(event: { type: string; kind?: 'ok' | 'error' | 'warning' | 'info'; text: string }) => void>();
  const refreshSubs = new Set<() => void>();
  let lastRestore: Record<string, string> | null = null;

  function persist() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(demo));
    } catch {
      // ignore
    }
  }

  function emit(kind: 'ok' | 'error' | 'warning' | 'info', text: string) {
    for (const cb of eventSubs) cb({ type: 'toast', kind, text });
  }

  function rustInfo() {
    return {
      found: true,
      steamPath: demo.state.rust.steamDir,
      library: 'C:\\SteamLibrary',
      installDir: 'C:\\SteamLibrary\\steamapps\\common\\Rust',
      exePath: 'C:\\SteamLibrary\\steamapps\\common\\Rust\\RustClient.exe',
      cfgPath: demo.state.rust.cfgPath,
      cfgExists: true,
      branch: 'unity' as const,
      branchSource: 'demo',
      buildId: 'demo',
      running: false,
      manualCfg: false,
      message: '',
    };
  }

  function tweakList(): Tweak[] {
    const active = new Set(demo.journal.filter((j) => j.status === 'active' && j.key.startsWith('tweak:')).map((j) => j.key));
    return tweakDefs.map((t) => ({ ...t, active: active.has(`tweak:${t.id}`) }));
  }

  function snapshot(): Bootstrap {
    const active = demo.journal.find((j) => j.key === 'rust-cfg' && j.status === 'active');
    return {
      system: {
        platform: 'win32',
        os: 'Windows 11 Pro (демо)',
        cpu: 'AMD Ryzen 7 7800X3D (демо)',
        gpu: 'NVIDIA GeForce RTX 4070 (демо)',
        vramMb: 12288,
        ramGb: 32,
        plan: 'Сбалансированная (демо)',
        demoHost: false,
      },
      rust: rustInfo(),
      state: structuredClone(demo.state),
      journal: structuredClone(demo.journal),
      profiles: structuredClone(profiles),
      builds: structuredClone(builds),
      convars: structuredClone(convars),
      groups: GROUPS,
      flags: structuredClone(flags),
      launchPresets: structuredClone(launchPresets),
      values: { ...demo.values },
      keys: Object.keys(demo.values),
      hash: 'demo',
      resetDetected: Boolean(active && lastRestore !== null),
      suggestedProfile: 'balanced',
      tweaks: tweakList(),
      tweaksAvailable: true,
      version: '0.1.0-demo',
    };
  }

  function preview(changes: Record<string, unknown>): PreviewResult {
    const { normalized, unknown, errors } = validateChanges(changes);
    return {
      ok: errors.length === 0,
      diff: buildDiff(demo.values, normalized),
      unknown,
      errors,
      normalized,
    };
  }

  function applyChanges(input: {
    changes: Record<string, unknown>;
    title: string;
    subtitle: string;
    details: string[];
    meta?: Record<string, unknown>;
  }): ActionResult {
    const { normalized, errors } = validateChanges(input.changes);
    if (errors.length) return { ok: false, message: `Ошибка в настройках: ${errors[0]}` };
    const diff = buildDiff(demo.values, normalized);
    if (!diff.length) {
      return { ok: true, message: 'Значения уже совпадают — менять нечего.', diff: [], unchanged: true };
    }
    const active = demo.journal.find((j) => j.key === 'rust-cfg' && j.status === 'active');
    const before = active && Array.isArray(active.undo) && active.undo[0] ? active.undo[0] : { type: 'snapshot', values: { ...demo.values } };
    demo.values = { ...demo.values, ...normalized };
    const now = Date.now();
    const changes = diff.map((d) => ({ ...d }));
    if (active) {
      active.title = input.title;
      active.subtitle = input.subtitle;
      active.details = input.details;
      active.changes = changes;
      active.updatedAt = now;
      active.meta = input.meta;
    } else {
      demo.journal.unshift({
        id: `demo-${now}-${Math.random().toString(36).slice(2, 7)}`,
        key: 'rust-cfg',
        timestamp: now,
        updatedAt: now,
        title: input.title,
        subtitle: input.subtitle,
        status: 'active',
        details: input.details,
        changes,
        meta: input.meta,
        undo: [{ type: 'snapshot', ...(before as Record<string, unknown>) } as JournalEntry['undo'][number]],
      });
    }
    // сохраняем исходный снимок внутри undo
    const entry = demo.journal.find((j) => j.key === 'rust-cfg' && j.status === 'active');
    if (entry && entry.undo[0]) (entry.undo[0] as unknown as Record<string, unknown>).values = (before as unknown as { values?: Record<string, string> }).values || { ...demo.values };
    demo.state.lastApplied = { hash: 'demo', at: now, profileId: (input.meta?.profileId as string) || null };
    persist();
    return {
      ok: true,
      message: `${input.title} применено: изменено ${diff.length}.`,
      diff,
      state: structuredClone(demo.state),
      journal: structuredClone(demo.journal),
    };
  }

  const api: FntuneApi = {
    async getBootstrap() {
      return snapshot();
    },
    async saveState(patch) {
      if (patch.rust) demo.state.rust = { ...demo.state.rust, ...patch.rust };
      if (typeof patch.launchOptions === 'string') demo.state.launchOptions = patch.launchOptions;
      if (patch.settings) demo.state.settings = { ...demo.state.settings, ...patch.settings };
      if (Object.prototype.hasOwnProperty.call(patch, 'lastApplied')) demo.state.lastApplied = patch.lastApplied ?? null;
      persist();
      return structuredClone(demo.state);
    },
    async previewProfile(id) {
      const profile = profiles.find((p) => p.id === id);
      if (!profile) return { ok: false, message: 'Профиль не найден.', diff: [], unknown: [], errors: [] };
      return preview(profile.settings);
    },
    async previewBuild(id) {
      const build = builds.find((b) => b.id === id);
      if (!build) return { ok: false, message: 'Сборка не найдена.', diff: [], unknown: [], errors: [] };
      return preview(build.settings);
    },
    async previewSettings(changes) {
      return preview(changes);
    },
    async previewImport(text): Promise<ImportPreview> {
      const parsed: Record<string, string> = {};
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*([A-Za-z0-9_.]+)\s+(.+?)\s*$/.exec(line);
        if (!m) continue;
        let value = m[2].trim();
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/\\"/g, '"');
        parsed[m[1]] = value;
      }
      const valid: Record<string, string> = {};
      const unknown: string[] = [];
      for (const [key, value] of Object.entries(parsed)) {
        const convar = convarsByKey.get(key);
        if (!convar || normalizeValue(convar, value) === null) unknown.push(key);
        else valid[key] = value;
      }
      const res = preview(valid);
      return {
        ok: true,
        total: Object.keys(parsed).length,
        accepted: Object.keys(res.normalized || {}).length,
        unknownCount: unknown.length,
        unknown: unknown.slice(0, 40),
        diff: res.diff,
        errors: res.errors,
        normalized: res.normalized,
      };
    },
    async applyProfile(id) {
      const profile = profiles.find((p) => p.id === id);
      if (!profile) return { ok: false, message: 'Профиль не найден.' };
      return applyChanges({
        changes: profile.settings,
        title: `Графика Rust · ${profile.name}`,
        subtitle: `${profile.name} · ${profile.branch === 'new-engine' ? 'бета new-engine' : 'обычный Rust (Unity)'}`,
        details: [...profile.notes, ...profile.risks],
        meta: { profileId: profile.id, source: profile.source },
      });
    },
    async applyBuild(id) {
      const build = builds.find((b) => b.id === id);
      if (!build) return { ok: false, message: 'Сборка не найдена.' };
      return applyChanges({
        changes: build.settings,
        title: `Сборка · ${build.author}`,
        subtitle: `${build.title} · ${build.date}`,
        details: [build.note, ...build.risks],
        meta: { buildId: build.id, source: build.sourceUrl },
      });
    },
    async applySettings(input) {
      return applyChanges({
        changes: input.settings || {},
        title: input.title || 'Графика Rust · свои настройки',
        subtitle: 'client.cfg · ручная настройка',
        details: ['Изменены только выбранные параметры из белого списка.'],
        meta: { source: 'tuning' },
      });
    },
    async importCfg(text) {
      const res = await api.previewImport(text);
      if (!res.accepted) return { ok: false, message: 'В этом файле нет параметров из белого списка FNTune.' };
      return applyChanges({
        changes: res.normalized || {},
        title: 'Импорт client.cfg',
        subtitle: `client.cfg · принято ${res.accepted} из ${res.total} строк`,
        details: [`Файл принят: ${res.accepted} параметров. Неизвестных строк отброшено: ${res.unknownCount}.`],
        meta: { source: 'import' },
      });
    },
    async rollback(target) {
      const isTweak = (j: JournalEntry) => j.key.startsWith('tweak:');
      if (target.id) {
        const entry = demo.journal.find((j) => j.id === target.id && j.status === 'active');
        if (!entry) return { ok: false, message: 'Изменение уже возвращено или не найдено.' };
        entry.status = 'reverted';
        entry.revertedAt = Date.now();
        entry.updatedAt = Date.now();
        if (!isTweak(entry)) {
          const step = entry.undo[0] as unknown as { values?: Record<string, string> } | undefined;
          demo.values = step && step.values ? { ...step.values } : defaultValues();
          demo.state.lastApplied = null;
          lastRestore = { ...demo.values };
        }
        persist();
        return {
          ok: true,
          message: `Возвращено: ${entry.title}.`,
          state: structuredClone(demo.state),
          journal: structuredClone(demo.journal),
        };
      }
      let active = demo.journal.filter((j) => j.status === 'active');
      if (!target.all) active = active.slice(0, 1);
      if (!active.length) return { ok: false, message: 'Нет активных изменений для возврата.' };
      const cfgEntries = active.filter((j) => !isTweak(j));
      if (cfgEntries.length) {
        const step = cfgEntries[0].undo[0] as unknown as { values?: Record<string, string> } | undefined;
        demo.values = step && step.values ? { ...step.values } : defaultValues();
        demo.state.lastApplied = null;
        lastRestore = { ...demo.values };
      }
      for (const entry of active) {
        entry.status = 'reverted';
        entry.revertedAt = Date.now();
        entry.updatedAt = Date.now();
      }
      persist();
      return {
        ok: true,
        message: target.all ? `Все изменения возвращены: ${active.length}.` : active.length === 1 ? `Возвращено: ${active[0].title}.` : 'client.cfg возвращён к исходному состоянию (демо).',
        state: structuredClone(demo.state),
        journal: structuredClone(demo.journal),
      };
    },
    async applyTweaks(ids, source = 'windows') {
      const changed: string[] = [];
      const skipped: string[] = [];
      for (const id of ids) {
        const def = tweakDefs.find((t) => t.id === id);
        if (!def) continue;
        const key = `tweak:${id}`;
        if (demo.journal.some((j) => j.key === key && j.status === 'active')) {
          skipped.push(id);
          continue;
        }
        const now = Date.now();
        demo.journal.unshift({
          id: `demo-${now}-${Math.random().toString(36).slice(2, 7)}`,
          key,
          timestamp: now,
          updatedAt: now,
          title: `${def.group === 'boost' ? 'Разгон' : 'Windows'} · ${def.title}`,
          subtitle: def.short,
          status: 'active',
          details: [`${def.what} ${def.effect}`, `Риск: ${def.riskText}`],
          changes: [],
          meta: { source, group: def.group, risk: def.risk },
          undo: [{ type: 'mock' }],
        });
        changed.push(id);
      }
      persist();
      if (!changed.length && !skipped.length) return { ok: true, message: 'Выбранные настройки уже активны.', journal: structuredClone(demo.journal) };
      return {
        ok: true,
        message: `Применено настроек: ${changed.length}${skipped.length ? `. Уже были активны: ${skipped.length}` : ''}. (Демо-режим: Windows не изменён.)`,
        journal: structuredClone(demo.journal),
      };
    },
    async backupNow() {
      lastRestore = null;
      return { ok: true, message: `Резервная копия client.cfg сохранена (демо, ${demo.journal.length + 1}).` };
    },
    async listBackups() {
      return [];
    },
    async openCfgFolder() {
      return { ok: true, message: 'Демо-режим: папка client.cfg не открывается.' };
    },
    async openExternal(url) {
      if (!/^https:\/\//i.test(url)) return { ok: false, message: 'Можно открывать только https-ссылки.' };
      window.open(url, '_blank', 'noopener');
      return { ok: true, message: '' };
    },
    async updaterStatus(): Promise<UpdaterStatus> {
      return { state: 'dev', version: null, percent: 0, message: '' };
    },
    async updaterCheck() {
      return { state: 'dev', version: null, percent: 0, message: '' };
    },
    async updaterInstall() {
      return false;
    },
    onUpdaterStatus() {
      return () => undefined;
    },
    windowAction() {
      // в браузере нечего делать
    },
    onAppRefresh(callback) {
      refreshSubs.add(callback);
      return () => refreshSubs.delete(callback);
    },
    onAppEvent(callback) {
      eventSubs.add(callback);
      return () => eventSubs.delete(callback);
    },
  };

  void emit;
  void refreshSubs;
  return api;
}
