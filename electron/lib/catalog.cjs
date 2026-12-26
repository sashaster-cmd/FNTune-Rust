const path = require('node:path');

const sharedDir = path.join(__dirname, '..', '..', 'shared');
const convarsRaw = require(path.join(sharedDir, 'convars.json'));
const profilesRaw = require(path.join(sharedDir, 'profiles.json'));
const buildsRaw = require(path.join(sharedDir, 'builds.json'));
const launchRaw = require(path.join(sharedDir, 'launch.json'));

const GROUPS = {
  render: 'Рендер и кадры',
  shadows: 'Тени',
  world: 'Мир и детали',
  water: 'Вода',
  effects: 'Эффекты',
  gameplay: 'Геймплей и видимость',
};

const CONVARS = convarsRaw.map((c) => ({
  key: c.k,
  group: c.g,
  label: c.l,
  type: c.t,
  values: c.v || null,
  min: typeof c.min === 'number' ? c.min : null,
  max: typeof c.max === 'number' ? c.max : null,
  step: typeof c.step === 'number' ? c.step : null,
  cost: c.cost || '—',
  vis: c.vis || '·',
  branch: c.b || 'both',
  note: c.n || '',
}));

const BY_KEY = new Map(CONVARS.map((c) => [c.key, c]));

function normalizeValue(convar, value) {
  if (!convar) return null;
  if (convar.type === 'bool') {
    if (typeof value === 'boolean') return value ? 'True' : 'False';
    const s = String(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'да'].includes(s)) return 'True';
    if (['false', '0', 'no', 'off', 'нет'].includes(s)) return 'False';
    return null;
  }
  if (convar.type === 'boolNum') {
    if (value === true) return '1';
    if (value === false) return '0';
    const s = String(value).trim().toLowerCase();
    if (['1', 'true', 'on', 'да'].includes(s)) return '1';
    if (['0', 'false', 'off', 'нет'].includes(s)) return '0';
    return null;
  }
  if (convar.type === 'enum') {
    const s = String(value).trim();
    return convar.values && convar.values.includes(s) ? s : null;
  }
  if (convar.type === 'int') {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    const r = Math.round(n);
    if (r < convar.min || r > convar.max) return null;
    return String(r);
  }
  if (convar.type === 'float') {
    const n = Number(value);
    if (!Number.isFinite(n) || n < convar.min || n > convar.max) return null;
    const step = convar.step || 0.1;
    return String(Math.round(n / step) * step);
  }
  return null;
}

/** Validate a settings map against the whitelist. Unknown keys are never written. */
function validateSettings(settings) {
  const errors = [];
  const unknown = [];
  const normalized = {};
  for (const [key, raw] of Object.entries(settings && typeof settings === 'object' ? settings : {})) {
    const convar = BY_KEY.get(key);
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
  return { ok: errors.length === 0, errors, unknown, normalized };
}

const PROFILES = profilesRaw.map((p) => ({
  id: p.id,
  name: p.name,
  branch: p.branch || 'unity',
  gpu: p.gpu || '',
  goal: p.goal || 'balanced',
  settings: { ...p.settings },
  notes: Array.isArray(p.notes) ? p.notes : [],
  risks: Array.isArray(p.risks) ? p.risks : [],
  source: p.source || '',
}));

const BUILDS = buildsRaw.cards.map((b) => ({
  id: b.id,
  author: b.author,
  title: b.title,
  sourceUrl: b.sourceUrl,
  branch: b.branch || 'unity',
  pc: b.pc || '',
  goal: b.goal || 'balanced',
  date: b.date || '',
  note: b.note || '',
  risks: Array.isArray(b.risks) ? b.risks : [],
  settings: b.branch === 'new-engine' ? { ...b.settings } : { ...buildsRaw.base, ...b.settings },
}));

const FLAGS = launchRaw.flags;
const LAUNCH_PRESETS = launchRaw.presets;

function validateCatalog() {
  const errors = [];
  for (const p of PROFILES) {
    const res = validateSettings(p.settings);
    for (const k of res.unknown) errors.push(`Профиль ${p.id}: ключ вне белого списка: ${k}`);
    for (const e of res.errors) errors.push(`Профиль ${p.id}: ${e}`);
  }
  for (const b of BUILDS) {
    const res = validateSettings(b.settings);
    for (const k of res.unknown) errors.push(`Сборка ${b.id}: ключ вне белого списка: ${k}`);
    for (const e of res.errors) errors.push(`Сборка ${b.id}: ${e}`);
  }
  return { ok: errors.length === 0, errors };
}

function suggestProfile({ gpu, vramMb, branch }) {
  if (branch === 'new-engine') return 'new-engine-start';
  const name = String(gpu || '').toLowerCase();
  const vram = Number(vramMb) || 0;
  if (/uhd|iris|vega|radeon graphics|gt 7|gt 10|gtx 1050|gtx 960|gtx 970|rx 570|rx 580|rx 5500/.test(name)) {
    return vram && vram <= 2048 ? 'ultra-low' : 'low';
  }
  if (/rtx (3070|3080|3080 ?ti|3090|4070|4080|4090|5070|5080|5090)|rx (6800|6900|7800|7900|9070|9080)/.test(name)) {
    return 'quality';
  }
  if (/rtx|rx (6600|6700|7600|7700)|arc/.test(name)) return 'balanced';
  return 'balanced';
}

module.exports = {
  GROUPS,
  CONVARS,
  BY_KEY,
  PROFILES,
  BUILDS,
  FLAGS,
  LAUNCH_PRESETS,
  normalizeValue,
  validateSettings,
  validateCatalog,
  suggestProfile,
};
