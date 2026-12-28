const THRESHOLD_PCT = 3;
const MIN_FPS = 1;
const MAX_FPS = 2000;

function round1(value) {
  return Math.round(value * 10) / 10;
}

function fmt(value) {
  return String(value).replace('.', ',');
}

/** Honest A/B experiment: apply variant A, record FPS, apply B, record FPS, compare. */
class RustLab {
  constructor(store) {
    this.store = store;
  }

  list() {
    return this.store.loadLab();
  }

  active() {
    return this.list().find((e) => e.status === 'running') || null;
  }

  find(id) {
    return this.list().find((e) => e.id === id) || null;
  }

  save(exp) {
    const list = this.list();
    const index = list.findIndex((e) => e.id === exp.id);
    if (index >= 0) list[index] = exp;
    else list.unshift(exp);
    this.store.saveLab(list);
  }

  create({ a, b }) {
    if (this.active()) return { ok: false, message: 'Сначала заверши или отмени текущий эксперимент.' };
    if (!a || !b) return { ok: false, message: 'Выбери оба варианта: A и B.' };
    if (a.kind === b.kind && a.id === b.id) return { ok: false, message: 'Выбери два разных варианта.' };
    const now = Date.now();
    const exp = {
      id: `lab-${now}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      updatedAt: now,
      status: 'running',
      step: 'a',
      a,
      b,
      runs: { a: null, b: null },
      applied: null,
      verdict: null,
      winner: null,
      kept: null,
      deltaPct: null,
    };
    this.save(exp);
    return {
      ok: true,
      experiment: exp,
      message: `Эксперимент начат: A — «${a.name}», B — «${b.name}». Примени A и сделай замер.`,
    };
  }

  setApplied(id, which) {
    const exp = this.find(id);
    if (!exp || exp.status !== 'running') return null;
    exp.applied = which;
    exp.updatedAt = Date.now();
    this.save(exp);
    return exp;
  }

  record(id, input) {
    const exp = this.find(id);
    if (!exp) return { ok: false, message: 'Эксперимент не найден.' };
    if (exp.status !== 'running' || exp.step === 'done') return { ok: false, message: 'Эксперимент уже завершён.' };
    const avg = Number(input && input.avg);
    if (!Number.isFinite(avg) || avg < MIN_FPS || avg > MAX_FPS) {
      return { ok: false, message: `Средний FPS должен быть числом от ${MIN_FPS} до ${MAX_FPS}.` };
    }
    let low = null;
    const rawLow = input ? input.low : null;
    if (rawLow !== null && rawLow !== undefined && String(rawLow).trim() !== '') {
      low = Number(rawLow);
      if (!Number.isFinite(low) || low < 0 || low > MAX_FPS) {
        return { ok: false, message: `1% низких кадров должен быть числом от 0 до ${MAX_FPS}.` };
      }
      if (low > avg + 0.5) {
        return { ok: false, message: '1% низких кадров не может быть больше среднего FPS.' };
      }
    }
    const step = exp.step;
    if (step === 'b' && !exp.runs.a) return { ok: false, message: 'Сначала запиши замер A.' };
    const note = String((input && input.note) || '').trim().slice(0, 300);
    exp.runs[step] = { avg: round1(avg), low: low === null ? null : round1(low), note, at: Date.now() };
    exp.updatedAt = Date.now();
    if (step === 'a') {
      exp.step = 'b';
      this.save(exp);
      return {
        ok: true,
        experiment: exp,
        message: `Замер A записан: ${fmt(exp.runs.a.avg)} FPS. Теперь примени вариант B и повтори замер в том же месте.`,
      };
    }
    const verdict = computeVerdict(exp.runs.a, exp.runs.b);
    exp.step = 'done';
    exp.status = 'done';
    exp.verdict = verdict.verdict;
    exp.winner = verdict.winner;
    exp.deltaPct = verdict.deltaPct;
    if (verdict.winner && verdict.winner === exp.applied) exp.kept = verdict.winner;
    this.save(exp);
    return {
      ok: true,
      experiment: exp,
      message: `Замер B записан: ${fmt(exp.runs.b.avg)} FPS. ${verdictText(exp)}`,
    };
  }

  keep(id, which) {
    const exp = this.find(id);
    if (!exp) return { ok: false, message: 'Эксперимент не найден.' };
    if (exp.status !== 'done') return { ok: false, message: 'Эксперимент ещё не завершён.' };
    if (which !== 'a' && which !== 'b') return { ok: false, message: 'Выбери вариант A или B.' };
    exp.kept = which;
    exp.updatedAt = Date.now();
    this.save(exp);
    return {
      ok: true,
      experiment: exp,
      message: `Оставлен вариант ${which.toUpperCase()}: «${exp[which].name}».`,
    };
  }

  cancel(id) {
    const exp = this.find(id);
    if (!exp) return { ok: false, message: 'Эксперимент не найден.' };
    if (exp.status !== 'running') return { ok: false, message: 'Эксперимент уже завершён.' };
    exp.status = 'cancelled';
    exp.updatedAt = Date.now();
    this.save(exp);
    return {
      ok: true,
      experiment: exp,
      message: 'Эксперимент отменён. Настройки остались как были — откатить их можно в «Истории».',
    };
  }
}

function computeVerdict(a, b) {
  const deltaPct = round1(((b.avg - a.avg) / a.avg) * 100);
  if (Math.abs(deltaPct) < THRESHOLD_PCT) return { verdict: 'same', winner: null, deltaPct };
  return deltaPct > 0
    ? { verdict: 'b', winner: 'b', deltaPct }
    : { verdict: 'a', winner: 'a', deltaPct };
}

function verdictText(exp) {
  const parts = [];
  if (exp.verdict === 'same') {
    parts.push(`Разница ${Math.abs(exp.deltaPct)}% — в пределах погрешности (меньше ${THRESHOLD_PCT}%).`);
  } else {
    const better = exp.verdict.toUpperCase();
    parts.push(`Вариант ${better} лучше на ${Math.abs(exp.deltaPct)}% по среднему FPS.`);
  }
  const a = exp.runs.a;
  const b = exp.runs.b;
  if (a && b && a.low !== null && b.low !== null) {
    parts.push(`1% низких кадров: A — ${fmt(a.low)}, B — ${fmt(b.low)}.`);
  }
  return parts.join(' ');
}

module.exports = { RustLab, computeVerdict, verdictText, THRESHOLD_PCT };
