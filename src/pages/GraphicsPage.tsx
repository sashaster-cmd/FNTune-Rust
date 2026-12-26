import { useMemo, useState } from 'react';
import { Check, RotateCcw, ShieldAlert, SlidersHorizontal, Wand2 } from 'lucide-react';
import type { PageProps } from './types';
import type { ActionResult, DiffRow, PreviewResult } from '../types';
import { api, BRANCH_LABEL, GOAL_LABEL } from '../lib/api';
import { Badge, Modal, PageHeader, Spinner, cx } from '../components/ui';

interface ConfirmState {
  title: string;
  subtitle: string;
  diff: DiffRow[];
  details: string[];
  run: () => Promise<ActionResult>;
}

function fmtValue(value: string | null | undefined): string {
  if (value === null || value === undefined) return '— (добавится)';
  if (value === 'True') return 'вкл';
  if (value === 'False') return 'выкл';
  return value;
}

function DiffTable({ diff }: { diff: DiffRow[] }) {
  if (!diff.length) return <p className="rmuted">Отличий нет — значения уже совпадают.</p>;
  return (
    <div className="rtable-wrap">
      <table className="rtable">
        <thead>
          <tr>
            <th>Параметр</th>
            <th>Было</th>
            <th>Станет</th>
          </tr>
        </thead>
        <tbody>
          {diff.map((d) => (
            <tr key={d.key}>
              <td>
                <span className="rtable-label">{d.label || d.key}</span>
                <span className="rmono rmuted">{d.key}</span>
              </td>
              <td className="rmono">{fmtValue(d.from)}</td>
              <td className="rmono rto">{fmtValue(d.to)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GraphicsPage({ boot, refresh, notify }: PageProps) {
  const { profiles, convars, groups, values, rust, suggestedProfile } = boot;
  const [tab, setTab] = useState<'profiles' | 'tuning'>('profiles');
  const [preview, setPreview] = useState<{ id: string; res: PreviewResult } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [group, setGroup] = useState('render');
  const [changes, setChanges] = useState<Record<string, string>>({});

  const activeEntry = boot.journal.find((j) => j.key === 'rust-cfg' && j.status === 'active');
  const activeProfileId = (activeEntry?.meta as { profileId?: string } | undefined)?.profileId;
  const valuesByKey = useMemo(() => new Map(convars.map((c) => [c.key, c])), [convars]);

  const groupKeys = Object.keys(groups);
  const groupConvars = convars.filter((c) => c.group === group && (Object.prototype.hasOwnProperty.call(values, c.key) || rust.branch !== 'unity'));
  const changedCount = Object.keys(changes).length;

  const openConfirm = (next: ConfirmState) => {
    if (rust.running) {
      notify('error', 'Rust запущен. Закрой игру и попробуй снова.');
      return;
    }
    if (!rust.cfgExists) {
      notify('error', 'client.cfg не найден. Запусти Rust один раз и выйди из игры.');
      return;
    }
    setAccepted(false);
    setConfirm(next);
  };

  const showProfileDiff = async (id: string) => {
    if (preview && preview.id === id) {
      setPreview(null);
      return;
    }
    setBusy(`diff-${id}`);
    try {
      const res = await api.previewProfile(id);
      setPreview({ id, res });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось построить отличия.');
    } finally {
      setBusy(null);
    }
  };

  const applyProfile = async (id: string) => {
    const profile = profiles.find((p) => p.id === id);
    if (!profile) return;
    setBusy(`apply-${id}`);
    try {
      const res = await api.previewProfile(id);
      setBusy(null);
      openConfirm({
        title: `Применить профиль «${profile.name}»?`,
        subtitle: `${BRANCH_LABEL[profile.branch]} · ${profile.gpu}`,
        diff: res.diff,
        details: [...profile.notes, ...profile.risks, `Источник: ${profile.source}`],
        run: () => api.applyProfile(id),
      });
    } catch (error) {
      setBusy(null);
      notify('error', error instanceof Error ? error.message : 'Ошибка предпросмотра.');
    }
  };

  const previewTuning = async () => {
    if (!changedCount) return;
    setBusy('preview-tuning');
    try {
      const res = await api.previewSettings(changes);
      setBusy(null);
      const previewRows = res.diff.map((d) => ({ ...d, label: d.label || valuesByKey.get(d.key)?.label }));
      openConfirm({
        title: 'Применить свои настройки?',
        subtitle: `client.cfg · изменено параметров: ${changedCount}`,
        diff: previewRows,
        details: ['Изменяются только выбранные параметры из белого списка. Остальные строки файла остаются как были.'],
        run: () => api.applySettings({ settings: changes, title: 'Графика Rust · свои настройки' }),
      });
    } catch (error) {
      setBusy(null);
      notify('error', error instanceof Error ? error.message : 'Ошибка предпросмотра.');
    }
  };

  const confirmRun = async () => {
    if (!confirm) return;
    setBusy('confirm');
    try {
      const res = await confirm.run();
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) {
        setConfirm(null);
        setPreview(null);
        setChanges({});
        await refresh();
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось применить.');
    } finally {
      setBusy(null);
    }
  };

  const rollback = async () => {
    if (rust.running) {
      notify('error', 'Rust запущен. Закрой игру, потом возвращай настройки.');
      return;
    }
    setBusy('rollback');
    try {
      const res = await api.rollback({});
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) {
        setChanges({});
        await refresh();
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Ошибка отката.');
    } finally {
      setBusy(null);
    }
  };

  const setTuning = (key: string, value: string) => {
    setChanges((prev) => {
      const next = { ...prev };
      if (value === (values[key] ?? '')) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const effectiveValue = (key: string, fallback: string) => changes[key] ?? values[key] ?? fallback;

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="client.cfg"
        title="Графика Rust"
        description="Готовые профили и тонкая настройка. Rust должен быть закрыт: игра сохраняет client.cfg при выходе и перезапишет правки."
      >
        {activeEntry ? (
          <button type="button" className="btn btn-ghost" onClick={rollback} disabled={busy !== null}>
            {busy === 'rollback' ? <Spinner /> : <RotateCcw size={16} />} Вернуть client.cfg
          </button>
        ) : null}
      </PageHeader>

      {rust.branch === 'new-engine' ? (
        <div className="rbanner rbanner-info">
          <div>
            <strong>У тебя бета new-engine.</strong>
            <p>В новом движке настроек в меню меньше. Профиль «New engine — старт» меняет только лимит FPS, VSync и Render Scale. Остальное — в меню игры (начни с Medium, снижай тени и GI первыми). Старые параметры Unity могут не действовать.</p>
          </div>
        </div>
      ) : null}

      {!rust.cfgExists ? (
        <div className="rbanner rbanner-warn">
          <div>
            <strong>client.cfg не найден.</strong>
            <p>Запусти Rust один раз, выйди из игры и нажми «Обновить» на странице «Обзор». Или укажи путь вручную.</p>
          </div>
        </div>
      ) : null}

      <div className="rtabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'profiles'} className={cx('rtab', tab === 'profiles' && 'is-active')} onClick={() => setTab('profiles')}>
          <Wand2 size={16} /> Профили
        </button>
        <button type="button" role="tab" aria-selected={tab === 'tuning'} className={cx('rtab', tab === 'tuning' && 'is-active')} onClick={() => setTab('tuning')}>
          <SlidersHorizontal size={16} /> Тонкая настройка
        </button>
      </div>

      {tab === 'profiles' ? (
        <div className="rstack">
          <div className="rprofiles">
            {profiles.map((profile) => {
              const isSuggested = profile.id === suggestedProfile;
              const isActive = profile.id === activeProfileId;
              const pv = preview && preview.id === profile.id ? preview.res : null;
              return (
                <article key={profile.id} className={cx('rprofile', isSuggested && 'is-suggested', isActive && 'is-active')}>
                  <div className="rprofile-head">
                    <div>
                      <h3>{profile.name}</h3>
                      <span className="rmuted">{profile.gpu}</span>
                    </div>
                    <div className="rbadges">
                      {isSuggested ? <Badge tone="accent">рекомендован</Badge> : null}
                      {isActive ? <Badge tone="ok">активен</Badge> : null}
                      <Badge tone={profile.branch === 'new-engine' ? 'violet' : 'neutral'}>{BRANCH_LABEL[profile.branch]}</Badge>
                      <Badge tone="neutral">{GOAL_LABEL[profile.goal]}</Badge>
                    </div>
                  </div>
                  <ul className="rlist">
                    {profile.notes.slice(0, 2).map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                  <div className="rrow rwrap">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyProfile(profile.id)} disabled={busy !== null}>
                      {busy === `apply-${profile.id}` ? <Spinner size={14} /> : <Check size={15} />} Применить
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => showProfileDiff(profile.id)} disabled={busy !== null}>
                      {pv ? 'Скрыть отличия' : `Отличия (${Object.keys(profile.settings).length})`}
                    </button>
                    <span className="rmuted rsource">{profile.source}</span>
                  </div>
                  {pv ? (
                    <div className="rprofile-diff">
                      {pv.errors.length ? <p className="rwarn-text">{pv.errors.join('; ')}</p> : null}
                      <DiffTable diff={pv.diff} />
                      {profile.risks.length ? (
                        <div className="rrisks">
                          {profile.risks.map((r) => (
                            <p key={r}><ShieldAlert size={14} /> {r}</p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rstack">
          <div className="rchips rchips-tabs">
            {groupKeys.map((g) => (
              <button key={g} type="button" className={cx('rchip', group === g && 'is-active')} onClick={() => setGroup(g)}>
                {groups[g]}
              </button>
            ))}
          </div>

          <section className="rcard">
            {groupConvars.length === 0 ? (
              <p className="rmuted">В текущем client.cfg нет параметров из этой группы. Запусти Rust один раз с сохранением настроек — игра создаст полный файл.</p>
            ) : (
              <div className="rtuning">
                {groupConvars.map((c) => {
                  const current = values[c.key];
                  const currentText = current === undefined ? 'не задано' : fmtValue(current);
                  const val = effectiveValue(c.key, current ?? (c.type === 'bool' ? 'True' : c.type === 'boolNum' ? '1' : c.type === 'enum' ? c.values?.[0] || '0' : String(c.min ?? 0)));
                  const dirty = Object.prototype.hasOwnProperty.call(changes, c.key);
                  return (
                    <div key={c.key} className={cx('rtune-row', dirty && 'is-dirty')}>
                      <div className="rtune-copy">
                        <div className="rtune-title">
                          <strong>{c.label}</strong>
                          {dirty ? <Badge tone="accent">изменится</Badge> : null}
                          <span className="rmono rmuted">{c.key}</span>
                        </div>
                        <p className="rmuted">{c.note}</p>
                        <span className="rtune-meta">
                          {c.cost !== '—' ? `Нагрузка: ${c.cost}` : 'Без нагрузки'} · Видимость: {c.vis} · Сейчас: {currentText}
                        </span>
                      </div>
                      <div className="rtune-control">
                        {c.type === 'bool' ? (
                          <select className="rselect" value={val === 'False' ? 'False' : 'True'} onChange={(e) => setTuning(c.key, e.target.value)}>
                            <option value="True">Вкл</option>
                            <option value="False">Выкл</option>
                          </select>
                        ) : c.type === 'boolNum' ? (
                          <select className="rselect" value={val === '0' ? '0' : '1'} onChange={(e) => setTuning(c.key, e.target.value)}>
                            <option value="1">Вкл</option>
                            <option value="0">Выкл</option>
                          </select>
                        ) : c.type === 'enum' ? (
                          <select className="rselect" value={val} onChange={(e) => setTuning(c.key, e.target.value)}>
                            {(c.values || []).map((v) => (
                              <option key={v} value={v}>{fmtValue(v)}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            className="rinput rinput-num"
                            type="number"
                            min={c.min ?? undefined}
                            max={c.max ?? undefined}
                            step={c.step ?? 1}
                            value={Number(val)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') return;
                              setTuning(c.key, raw);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {changedCount > 0 ? (
            <div className="rbar">
              <span>Изменено параметров: <strong>{changedCount}</strong></span>
              <div className="rrow">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChanges({})} disabled={busy !== null}>Сбросить выбор</button>
                <button type="button" className="btn btn-primary" onClick={previewTuning} disabled={busy !== null}>
                  {busy === 'preview-tuning' ? <Spinner /> : <Check size={16} />} Применить изменения
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <Modal
        open={Boolean(confirm)}
        onClose={() => {
          if (busy !== 'confirm') setConfirm(null);
        }}
        title={confirm?.title || ''}
        eyebrow="Проверка перед применением"
        size="lg"
        closable={busy !== 'confirm'}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)} disabled={busy === 'confirm'}>Отмена</button>
            <button type="button" className="btn btn-primary" onClick={confirmRun} disabled={!accepted || busy === 'confirm' || !confirm || confirm.diff.length === 0}>
              {busy === 'confirm' ? <Spinner /> : <Check size={17} />} {busy === 'confirm' ? 'Применяю…' : 'Применить'}
            </button>
          </>
        }
      >
        {confirm ? (
          <div className="rstack">
            <p className="rmuted">{confirm.subtitle}</p>
            {confirm.diff.length ? (
              <DiffTable diff={confirm.diff} />
            ) : (
              <p className="rmuted">Менять нечего: значения уже совпадают.</p>
            )}
            {confirm.details.length ? (
              <ul className="rlist">
                {confirm.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            ) : null}
            <div className="rhint">
              <ShieldAlert size={16} />
              <div>Перед записью FNTune сделает резервную копию client.cfg. Кнопка «Вернуть» в разделе «История» восстановит файл. Изменения из чужих строк (FOV, чувствительность, бинды, звук) не трогаются.</div>
            </div>
            <label className="rcheck">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>Rust закрыт. Я понимаю, что меняется, и хочу применить изменения.</span>
            </label>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
