import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  FlaskConical,
  Info,
  Play,
  RotateCcw,
  ShieldAlert,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { PageProps } from './types';
import type { ActionResult, Build, LabExperiment, LabVariant, Profile } from '../types';
import { api, formatTime } from '../lib/api';
import { Badge, PageHeader, Spinner, cx } from '../components/ui';

function fmtNum(value: number): string {
  return String(value).replace('.', ',');
}

function VariantSelect({
  label,
  hint,
  value,
  onChange,
  profiles,
  builds,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  profiles: Profile[];
  builds: Build[];
}) {
  return (
    <label className="rlab-field">
      <span className="rlab-label">{label}</span>
      <span className="rmuted">{hint}</span>
      <select className="rselect rlab-select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <optgroup label="Профили FNTune">
          {profiles.map((p) => (
            <option key={p.id} value={`profile:${p.id}`}>
              {p.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Сборки ютуберов">
          {builds.map((b) => (
            <option key={b.id} value={`build:${b.id}`}>
              {b.author} — {b.title}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

function VariantBox({
  tag,
  variant,
  active,
  applied,
  fps,
  low,
  note,
}: {
  tag: 'A' | 'B';
  variant: LabVariant;
  active: boolean;
  applied: boolean;
  fps: number | null;
  low: number | null;
  note: string;
}) {
  return (
    <div className={cx('rlab-variant', active && 'is-active')}>
      <div className="rlab-variant-head">
        <span className="rlab-tag">{tag}</span>
        <div className="rlab-variant-name">
          <strong>{variant.name}</strong>
          {variant.sub ? <span className="rmuted">{variant.sub}</span> : null}
        </div>
        {applied ? <Badge tone="accent">применён</Badge> : null}
        {active && !applied ? <Badge tone="warn">сейчас нужен</Badge> : null}
      </div>
      {fps !== null ? (
        <div className="rlab-variant-run">
          <span className="rlab-fps">{fmtNum(fps)} FPS</span>
          {low !== null ? <span className="rmuted">1% низких: {fmtNum(low)}</span> : null}
          {note ? <span className="rmuted">Заметка: {note}</span> : null}
        </div>
      ) : (
        <span className="rmuted">Замера пока нет.</span>
      )}
    </div>
  );
}

function verdictLabel(exp: LabExperiment): string {
  if (exp.verdict === 'same') return 'Разница в пределах погрешности';
  if (exp.verdict === 'a' || exp.verdict === 'b') return `Лучше вариант ${exp.verdict.toUpperCase()}`;
  return 'Без вердикта';
}

function deltaText(exp: LabExperiment): string {
  if (!exp.runs.a || !exp.runs.b || exp.deltaPct === null) return '';
  const abs = Math.abs(exp.deltaPct);
  if (exp.verdict === 'same') return `Разница ${fmtNum(abs)}% — меньше 3%, это шум замера. Можно оставить любой вариант.`;
  if (exp.deltaPct > 0) return `Вариант B быстрее A на ${fmtNum(abs)}% по среднему FPS.`;
  return `Вариант A быстрее B на ${fmtNum(abs)}% по среднему FPS.`;
}

export function LabPage({ boot, refresh, notify }: PageProps) {
  const { lab, profiles, builds, rust, suggestedProfile } = boot;
  const defaultA = profiles.some((p) => p.id === suggestedProfile)
    ? `profile:${suggestedProfile}`
    : profiles[0]
      ? `profile:${profiles[0].id}`
      : '';
  const defaultB = builds[0] ? `build:${builds[0].id}` : profiles[1] ? `profile:${profiles[1].id}` : '';
  const [aId, setAId] = useState(defaultA);
  const [bId, setBId] = useState(defaultB);
  const [busy, setBusy] = useState<string | null>(null);
  const [avg, setAvg] = useState('');
  const [low, setLow] = useState('');
  const [note, setNote] = useState('');

  const running = lab.find((e) => e.status === 'running') || null;
  const doneList = lab.filter((e) => e.status === 'done');
  const latestDone = doneList[0] || null;
  const archive = lab.filter((e) => e !== running && e !== latestDone);
  const sameChoice = Boolean(aId) && aId === bId;

  const act = async (key: string, fn: () => Promise<ActionResult>): Promise<boolean> => {
    setBusy(key);
    try {
      const res = await fn();
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) await refresh();
      return res.ok;
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Неизвестная ошибка');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const start = () => {
    if (sameChoice) {
      notify('error', 'Выбери два разных варианта.');
      return;
    }
    void act('start', () => api.labStart(aId, bId));
  };

  const applyStep = (exp: LabExperiment) => {
    if (rust.running) {
      notify('error', 'Rust запущен. Закрой игру, примени вариант, потом запусти Rust и замерь FPS.');
      return;
    }
    void act(`apply-${exp.id}`, () => api.labApply(exp.id));
  };

  const record = async (exp: LabExperiment) => {
    const ok = await act('record', () => api.labRecord(exp.id, { avg, low: low.trim() === '' ? null : low, note }));
    if (ok) {
      setAvg('');
      setLow('');
      setNote('');
    }
  };

  const swap = () => {
    setAId(bId);
    setBId(aId);
  };

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="Честный тест"
        title="Лаборатория A/B"
        description="Сравни два профиля или две сборки на своём ПК. Приложение применяет вариант, ты играешь и вводишь FPS, потом то же со вторым. Победителя выбирает замер, а не обещания ютуба."
      >
        <Badge tone="neutral">
          <FlaskConical size={13} /> ручной замер FPS
        </Badge>
      </PageHeader>

      {running ? (
        <section className="rcard rcard-lab">
          <div className="rcard-head">
            <h3>
              <FlaskConical size={18} /> Эксперимент идёт
            </h3>
            <Badge tone="accent">{running.step === 'a' ? 'Шаг 1 из 2 · замер A' : 'Шаг 2 из 2 · замер B'}</Badge>
          </div>

          <div className="rlab-variants">
            <VariantBox
              tag="A"
              variant={running.a}
              active={running.step === 'a'}
              applied={running.applied === 'a'}
              fps={running.runs.a ? running.runs.a.avg : null}
              low={running.runs.a ? running.runs.a.low : null}
              note={running.runs.a ? running.runs.a.note : ''}
            />
            <VariantBox
              tag="B"
              variant={running.b}
              active={running.step === 'b'}
              applied={running.applied === 'b'}
              fps={running.runs.b ? running.runs.b.avg : null}
              low={running.runs.b ? running.runs.b.low : null}
              note={running.runs.b ? running.runs.b.note : ''}
            />
          </div>

          {running.step === 'a' && running.applied !== 'a' ? (
            <div className="rhint">
              <Info size={16} />
              <div>
                <strong>Шаг 1. Примени вариант A.</strong> Закрой Rust, нажми кнопку ниже, потом запусти игру. Поиграй 10–15 минут в одном и том же месте (или встань в спокойный угол), запиши средний FPS и вернись сюда.
              </div>
            </div>
          ) : null}
          {running.step === 'b' && running.applied !== 'b' ? (
            <div className="rhint">
              <Info size={16} />
              <div>
                <strong>Шаг 2. Примени вариант B.</strong> Замер A записан: {running.runs.a ? `${fmtNum(running.runs.a.avg)} FPS` : '—'}. Закрой Rust, нажми кнопку ниже и повтори замер в том же месте и так же долго.
              </div>
            </div>
          ) : null}
          {running.applied === running.step ? (
            <div className="rhint">
              <Clock size={16} />
              <div>
                <strong>Вариант {running.step.toUpperCase()} уже применён.</strong> Запусти Rust, поиграй 10–15 минут в одном и том же месте и введи средний FPS ниже. Откуда взять цифру: оверлей Steam (Shift+Tab), консоль игры (F1 и команда <span className="rmono">perf 1</span>) или любой FPS-счётчик.
              </div>
            </div>
          ) : null}

          <div className="rrow rwrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => applyStep(running)}
              disabled={busy !== null || rust.running}
              title={rust.running ? 'Rust запущен — закрой игру' : undefined}
            >
              {busy === `apply-${running.id}` ? <Spinner /> : <Play size={16} />} Применить вариант {running.step.toUpperCase()}
            </button>
            {rust.running ? <span className="rwarn-text">Rust запущен — сначала закрой игру.</span> : null}
          </div>

          <div className="rlab-form">
            <label className="rlab-field">
              <span className="rlab-label">Средний FPS</span>
              <input
                className="rinput"
                type="number"
                min={1}
                max={2000}
                step="0.1"
                inputMode="decimal"
                value={avg}
                onChange={(e) => setAvg(e.target.value)}
                placeholder="например, 118"
              />
            </label>
            <label className="rlab-field">
              <span className="rlab-label">1% низких кадров (необязательно)</span>
              <input
                className="rinput"
                type="number"
                min={0}
                max={2000}
                step="0.1"
                inputMode="decimal"
                value={low}
                onChange={(e) => setLow(e.target.value)}
                placeholder="например, 74"
              />
            </label>
            <label className="rlab-field rlab-field-wide">
              <span className="rlab-label">Заметка (необязательно)</span>
              <input
                className="rinput"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="где играл, что происходило"
              />
            </label>
          </div>

          <div className="rrow rwrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void record(running)}
              disabled={busy !== null || avg.trim() === ''}
            >
              {busy === 'record' ? <Spinner /> : <Check size={16} />} Записать замер {running.step.toUpperCase()}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void act('cancel', () => api.labCancel(running.id))}
              disabled={busy !== null}
            >
              <XCircle size={16} /> Отменить эксперимент
            </button>
          </div>
        </section>
      ) : (
        <section className="rcard">
          <div className="rcard-head">
            <h3>
              <FlaskConical size={18} /> Новый эксперимент
            </h3>
            <Badge tone="neutral">2 замера</Badge>
          </div>
          <p className="rmuted">Выбери вариант A (его проверяем первым) и вариант B. Это могут быть профили FNTune, сборки ютуберов или и то и другое.</p>
          <div className="rlab-picker">
            <VariantSelect
              label="Вариант A — сначала"
              hint="Применим его первым."
              value={aId}
              onChange={setAId}
              profiles={profiles}
              builds={builds}
            />
            <button type="button" className="btn btn-ghost rlab-swap" onClick={swap} title="Поменять A и B местами" aria-label="Поменять A и B местами">
              <ArrowLeftRight size={17} />
            </button>
            <VariantSelect
              label="Вариант B — потом"
              hint="Применим его вторым."
              value={bId}
              onChange={setBId}
              profiles={profiles}
              builds={builds}
            />
          </div>
          {sameChoice ? <p className="rwarn-text">Сейчас A и B — один и тот же вариант. Выбери разные.</p> : null}
          {rust.running ? <p className="rwarn-text">Rust запущен. Начать можно, но применить вариант получится только после закрытия игры.</p> : null}
          <div className="rrow rwrap">
            <button type="button" className="btn btn-primary" onClick={start} disabled={busy !== null || !aId || !bId || sameChoice}>
              {busy === 'start' ? <Spinner /> : <Play size={16} />} Начать эксперимент
            </button>
          </div>
        </section>
      )}

      {latestDone ? (
        <section className="rcard rcard-lab">
          <div className="rcard-head">
            <h3>
              <Trophy size={18} /> {latestDone.verdict === 'same' ? 'Ничья' : `Победитель — вариант ${latestDone.verdict ? latestDone.verdict.toUpperCase() : '?'}`}
            </h3>
            <div className="rbadges">
              <Badge tone={latestDone.verdict === 'same' ? 'neutral' : 'ok'}>{verdictLabel(latestDone)}</Badge>
              <Badge tone="neutral">{formatTime(latestDone.updatedAt)}</Badge>
            </div>
          </div>

          <div className="rlab-compare">
            {(['a', 'b'] as const).map((key) => {
              const run = latestDone.runs[key];
              const variant = latestDone[key];
              const isWinner = latestDone.winner === key;
              return (
                <div key={key} className={cx('rlab-result', isWinner && 'is-winner', latestDone.kept === key && 'is-kept')}>
                  <div className="rlab-variant-head">
                    <span className="rlab-tag">{key.toUpperCase()}</span>
                    <div className="rlab-variant-name">
                      <strong>{variant.name}</strong>
                      {variant.sub ? <span className="rmuted">{variant.sub}</span> : null}
                    </div>
                    {isWinner ? <Badge tone="ok">быстрее</Badge> : null}
                    {latestDone.kept === key ? <Badge tone="accent">оставлен</Badge> : null}
                  </div>
                  <div className="rlab-result-numbers">
                    <span className="rlab-fps-big">{run ? fmtNum(run.avg) : '—'} <small>FPS</small></span>
                    {run && run.low !== null ? (
                      <span className="rmuted">1% низких: {fmtNum(run.low)}</span>
                    ) : (
                      <span className="rmuted">1% низких: не указан</span>
                    )}
                  </div>
                  {run && run.note ? <span className="rmuted">Заметка: {run.note}</span> : null}
                </div>
              );
            })}
          </div>

          <p className="rlab-delta">{deltaText(latestDone)}</p>

          {latestDone.kept ? (
            <div className="rhint">
              <Check size={16} />
              <div>
                <strong>Оставлен вариант {latestDone.kept.toUpperCase()}: «{latestDone[latestDone.kept].name}».</strong> Он уже записан в client.cfg. Если передумаешь — откат в «Истории».
              </div>
            </div>
          ) : (
            <>
              <p className="rmuted">
                {latestDone.verdict === 'same'
                  ? 'Оба варианта примерно равны. Оставь тот, который больше нравится.'
                  : 'Сейчас в client.cfg записан последний проверенный вариант. Оставь победителя, чтобы вернуть его настройки.'}
              </p>
              <div className="rrow rwrap">
                {(['a', 'b'] as const).map((key) => {
                  const preferred = latestDone.winner === key || latestDone.verdict === 'same';
                  const isApplied = latestDone.applied === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      className={cx('btn', preferred ? 'btn-primary' : 'btn-ghost')}
                      onClick={() => void act(`keep-${key}`, () => api.labKeep(latestDone.id, key))}
                      disabled={busy !== null || isApplied || rust.running}
                      title={rust.running && !isApplied ? 'Rust запущен — закрой игру' : undefined}
                    >
                      {busy === `keep-${key}` ? <Spinner /> : <RotateCcw size={16} />}{' '}
                      {isApplied ? `Вариант ${key.toUpperCase()} уже применён` : `Оставить ${key.toUpperCase()}: ${latestDone[key].name}`}
                    </button>
                  );
                })}
              </div>
              {rust.running ? <p className="rwarn-text">Rust запущен — переключить вариант получится после закрытия игры.</p> : null}
            </>
          )}
        </section>
      ) : null}

      <section className="rcard rcard-honest">
        <h3>
          <ShieldAlert size={18} /> Честно о лаборатории
        </h3>
        <ul className="rlist">
          <li>Пока замер ручной: средний FPS вводишь ты. Цифру можно взять из оверлея Steam, консоли игры (F1 и <span className="rmono">perf 1</span>) или FPS-счётчика.</li>
          <li>Сравнение честное, только если оба раза ты играл в одном месте, примерно одинаковое время и при одном онлайне. Вайп, число игроков и время суток в игре меняют FPS.</li>
          <li>Если разница меньше 3%, приложение скажет «в пределах погрешности» и не объявит победителя.</li>
          <li>Лаборатория не читает память Rust и не ставит DLL. Только client.cfg, бэкап и твои цифры.</li>
        </ul>
      </section>

      {archive.length ? (
        <section className="rcard">
          <div className="rcard-head">
            <h3>
              <Clock size={18} /> Прошлые эксперименты
            </h3>
            <Badge tone="neutral">{archive.length}</Badge>
          </div>
          <div className="rlab-archive">
            {archive.map((exp) => (
              <div key={exp.id} className="rlab-archive-row">
                <div className="rlab-archive-copy">
                  <strong>A: {exp.a.name}</strong>
                  <strong>B: {exp.b.name}</strong>
                  <span className="rmuted">{formatTime(exp.updatedAt)}</span>
                </div>
                <div className="rlab-archive-data">
                  {exp.status === 'cancelled' ? (
                    <Badge tone="neutral">отменён</Badge>
                  ) : (
                    <>
                      <Badge tone={exp.verdict === 'same' ? 'neutral' : 'ok'}>{verdictLabel(exp)}</Badge>
                      <span className="rmuted">
                        A: {exp.runs.a ? fmtNum(exp.runs.a.avg) : '—'} FPS · B: {exp.runs.b ? fmtNum(exp.runs.b.avg) : '—'} FPS
                        {exp.deltaPct !== null ? ` · разница ${exp.deltaPct > 0 ? '+' : ''}${fmtNum(exp.deltaPct)}%` : ''}
                      </span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
