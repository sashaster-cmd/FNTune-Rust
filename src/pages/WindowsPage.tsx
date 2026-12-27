import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Gauge, RotateCcw, ShieldCheck, SlidersHorizontal, Undo2, Zap } from 'lucide-react';
import type { PageProps } from './types';
import { api, RISK_LABEL, RISK_TONE } from '../lib/api';
import { Badge, Modal, PageHeader, Spinner, cx } from '../components/ui';
import type { Tweak } from '../types';

const GROUP_INFO: Record<Tweak['group'], { title: string; icon: typeof Gauge; text: string }> = {
  opt: {
    title: 'Оптимизация Windows',
    icon: SlidersHorizontal,
    text: 'Как в версии FNTune для Fortnite: план питания, приоритет игровых процессов, игровой режим, Game DVR и HAGS. Всё обратимо, у каждого пункта есть откат.',
  },
  boost: {
    title: 'Разгон системы (с рисками)',
    icon: Zap,
    text: 'Максимальная производительность питания и отключение энергосбережения. Здесь выше нагрев, шум и расход энергии. Настоящий разгон частот делается в BIOS и MSI Afterburner — FNTune его не делает.',
  },
};

const GROUP_ORDER: Tweak['group'][] = ['opt', 'boost'];
const RISK_RANK: Record<Tweak['risk'], number> = { low: 1, medium: 2, high: 3 };

export function WindowsPage({ boot, isDemo, refresh, notify }: PageProps) {
  const { tweaks, tweaksAvailable, journal, system } = boot;
  const [tab, setTab] = useState<Tweak['group']>('opt');
  const [selected, setSelected] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const activeByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const j of journal) {
      if (j.status === 'active' && j.key.startsWith('tweak:')) map.set(j.key.slice(6), j.id);
    }
    return map;
  }, [journal]);

  const list = tweaks.filter((t) => t.group === tab);
  const chosen = tweaks.filter((t) => selected.includes(t.id) && !activeByKey.has(t.id));
  const highestRisk = chosen.reduce<Tweak['risk']>((acc, t) => (RISK_RANK[t.risk] > RISK_RANK[acc] ? t.risk : acc), 'low');
  const disabledAll = !tweaksAvailable && !isDemo;
  const activeCount = tweaks.filter((t) => activeByKey.has(t.id)).length;

  const toggle = (t: Tweak) => {
    if (activeByKey.has(t.id)) return;
    setSelected((prev) => (prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]));
  };

  const rollback = async (id: string, title: string) => {
    setBusy(id);
    try {
      const res = await api.rollback({ id });
      notify(res.ok ? 'ok' : 'error', res.message);
      await refresh();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : `Не удалось вернуть: ${title}`);
    } finally {
      setBusy(null);
    }
  };

  const openModal = () => {
    if (!chosen.length) {
      notify('info', 'Отметь хотя бы один пункт.');
      return;
    }
    setConsent(false);
    setModalOpen(true);
  };

  const apply = async () => {
    if (!consent || !chosen.length) return;
    setBusy('apply');
    try {
      const res = await api.applyTweaks(
        chosen.map((t) => t.id),
        tab === 'boost' ? 'boost' : 'windows',
      );
      notify(res.ok ? 'ok' : 'error', res.message);
      setModalOpen(false);
      setSelected([]);
      await refresh();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось применить настройки.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="Windows 10/11"
        title="Windows и разгон"
        description="Настройки системы для Rust: оптимизация как в версии для Fortnite и отдельный разгон с рисками. Каждый пункт пишется в журнал и откатывается одной кнопкой."
      >
        {activeCount > 0 ? (
          <Badge tone="accent">
            <ShieldCheck size={13} /> Активных правок Windows: {activeCount}
          </Badge>
        ) : null}
      </PageHeader>

      {disabledAll ? (
        <div className="rcard rcard-warn">
          <h3><AlertTriangle size={18} /> Настройки Windows доступны только на Windows 10/11</h3>
          <p>Сейчас приложение запущено не на Windows ({system.platform}). Открой FNTune Rust на том ПК, где стоит Rust.</p>
        </div>
      ) : null}

      <div className="rtabs" role="tablist" aria-label="Разделы Windows">
        {GROUP_ORDER.map((g) => {
          const info = GROUP_INFO[g];
          const Icon = info.icon;
          const count = tweaks.filter((t) => t.group === g).length;
          return (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={tab === g}
              className={cx('rtab', tab === g && 'is-active', g === 'boost' && 'rtab-danger')}
              onClick={() => setTab(g)}
            >
              <Icon size={15} /> {info.title} <span className="rmuted">· {count}</span>
            </button>
          );
        })}
      </div>

      <section className={cx('rcard', tab === 'boost' && 'rcard-warn')}>
        <div className="rcard-head">
          <h3>
            {tab === 'boost' ? <Zap size={18} /> : <SlidersHorizontal size={18} />} {GROUP_INFO[tab].title}
          </h3>
          <Badge tone={tab === 'boost' ? 'danger' : 'neutral'}>
            {tab === 'boost' ? 'Повышенный риск' : 'Обратимо'}
          </Badge>
        </div>
        <p className="rmuted">{GROUP_INFO[tab].text}</p>
        {tab === 'boost' ? (
          <div className="rrisks">
            <AlertTriangle size={16} />
            <div>
              <strong>Перед разгоном:</strong>
              <p>Сохрани важное и закрой игры. На ноутбуке включай только от сети и следи за температурой. Если появятся синие экраны или перегрев — верни пункт кнопкой «Вернуть» в этом окне или в «Истории».</p>
            </div>
          </div>
        ) : null}
      </section>

      <div className="rtweaks">
        {list.map((t) => {
          const activeEntryId = activeByKey.get(t.id);
          const isActive = Boolean(activeEntryId);
          const isSelected = selected.includes(t.id) && !isActive;
          const disabled = isActive || disabledAll;
          return (
            <article key={t.id} className={cx('rtweak', isActive && 'is-active', isSelected && 'is-selected', t.risk === 'high' && 'is-high')}>
              <label className="rtweak-main">
                <span className={cx('rtcheck-box', (isActive || isSelected) && 'is-on')}>
                  <input
                    type="checkbox"
                    checked={isActive || isSelected}
                    disabled={disabled}
                    onChange={() => toggle(t)}
                    aria-label={t.title}
                  />
                  {isActive || isSelected ? <Check size={13} /> : null}
                </span>
                <span className="rtweak-copy">
                  <span className="rtweak-title">
                    <strong>{t.title}</strong>
                    <Badge tone={RISK_TONE[t.risk]}>{RISK_LABEL[t.risk]}</Badge>
                    {t.reboot ? <Badge tone="warn">Перезагрузка</Badge> : null}
                    {t.admin ? <Badge tone="neutral">UAC</Badge> : null}
                    {isActive ? <Badge tone="accent">активно</Badge> : null}
                  </span>
                  <span className="rmono rmuted">{t.short}</span>
                  <span className="rtweak-what"><strong>Что делает:</strong> {t.what}</span>
                  <span className="rtweak-what"><strong>Что даёт:</strong> {t.effect}</span>
                  <span className="rtweak-risk"><AlertTriangle size={13} /> {t.riskText}</span>
                  {t.tags.length ? (
                    <span className="rchips">
                      {t.tags.map((tag) => (
                        <span key={tag} className="rchip">{tag}</span>
                      ))}
                    </span>
                  ) : null}
                </span>
              </label>
              {isActive && activeEntryId ? (
                <div className="rrow rtweak-foot">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void rollback(activeEntryId, t.title)} disabled={busy !== null}>
                    {busy === activeEntryId ? <Spinner size={14} /> : <RotateCcw size={14} />} Вернуть
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <div className="rtweak-bar">
        <span className="rmuted">
          {chosen.length ? (
            <>
              Выбрано: <strong>{chosen.length}</strong> · самый высокий риск: <Badge tone={RISK_TONE[highestRisk]}>{RISK_LABEL[highestRisk]}</Badge>
            </>
          ) : (
            'Отметь пункты выше и нажми «Применить выбранное».'
          )}
        </span>
        <div className="rrow rwrap">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected([])} disabled={!chosen.length || busy !== null}>
            <Undo2 size={15} /> Снять выбор
          </button>
          <button
            type="button"
            className={cx('btn', tab === 'boost' ? 'btn-danger' : 'btn-primary')}
            onClick={openModal}
            disabled={!chosen.length || busy !== null || disabledAll}
          >
            <Gauge size={16} /> Применить выбранное ({chosen.length})
          </button>
        </div>
      </div>

      <section className="rcard rcard-honest">
        <h3>Честно</h3>
        <ul className="rlist">
          <li>Настройки Windows не читают память Rust, не ставят DLL и не трогают EAC. Это реестр Windows и схема питания.</li>
          <li>Приложение не делает настоящий разгон частот (это BIOS и MSI Afterburner). Оно включает максимальную производительность питания и убирает энергосбережение.</li>
          <li>Твики «очистка памяти», отключение служб «наугад» и правка загрузчика сюда не входят: польза не доказана, риск выше.</li>
          <li>Часть пунктов просит права администратора (окно UAC) или перезагрузку. Откат тоже может попросить UAC.</li>
          <li>Прирост зависит от ПК. Проверь до и после: в игре нажми F1 или посмотри оверлей Steam.</li>
        </ul>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => (busy === 'apply' ? undefined : setModalOpen(false))}
        eyebrow={tab === 'boost' ? 'Разгон системы' : 'Оптимизация Windows'}
        title={`Применить настроек: ${chosen.length}`}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={busy === 'apply'}>
              Отмена
            </button>
            <button
              type="button"
              className={cx('btn', tab === 'boost' ? 'btn-danger' : 'btn-primary')}
              onClick={() => void apply()}
              disabled={!consent || busy === 'apply'}
            >
              {busy === 'apply' ? <Spinner /> : <Check size={16} />} Применить
            </button>
          </>
        }
      >
        <div className="rstack">
          {highestRisk === 'high' ? (
            <div className="rrisks">
              <AlertTriangle size={16} />
              <div>
                <strong>Есть пункты с высоким риском</strong>
                <p>Нагрев, шум, нестабильность. На ноутбуке — только от сети. Если станет хуже, верни изменения в «Истории».</p>
              </div>
            </div>
          ) : null}
          <div className="rtable-wrap">
            <table className="rtable">
              <thead>
                <tr>
                  <th>Пункт</th>
                  <th>Риск</th>
                  <th>Что будет</th>
                </tr>
              </thead>
              <tbody>
                {chosen.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <span className="rtable-label">{t.title}</span>
                      <span className="rmono rmuted">{t.short}</span>
                    </td>
                    <td>
                      <Badge tone={RISK_TONE[t.risk]}>{RISK_LABEL[t.risk]}</Badge>
                      {t.reboot ? <Badge tone="warn">Перезагрузка</Badge> : null}
                    </td>
                    <td>{t.riskText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="rcheck">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              Я понимаю риски и хочу применить выбранные настройки.
              {isDemo ? ' (Демо-режим: Windows не изменится, запись уйдёт только в демо-журнал.)' : ''}
            </span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
