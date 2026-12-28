import { useState } from 'react';
import { BellRing, History, RotateCcw, ShieldCheck, Zap } from 'lucide-react';
import type { PageProps } from './types';
import { api, formatTime } from '../lib/api';
import { Badge, PageHeader, Spinner, cx } from '../components/ui';

function fmt(value: string | null | undefined): string {
  if (value === null || value === undefined) return '— (не было)';
  if (value === 'True') return 'вкл';
  if (value === 'False') return 'выкл';
  return value;
}

export function HistoryPage({ boot, refresh, notify }: PageProps) {
  const { journal, rust } = boot;
  const [busy, setBusy] = useState<string | null>(null);
  const active = journal.filter((j) => j.status === 'active');

  const rollback = async (target: { id?: string; all?: boolean }, needsClosedRust = false) => {
    if (needsClosedRust && rust.running) {
      notify('error', 'Rust запущен. Закрой игру, потом возвращай настройки.');
      return;
    }
    setBusy(target.id || 'all');
    try {
      const res = await api.rollback(target);
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) await refresh();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось вернуть настройки.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="Журнал"
        title="История изменений"
        description="Каждое применение client.cfg и настроек Windows записывается сюда. Возврат восстанавливает файл из резервной копии или прежние значения реестра и схемы питания."
      >
        {active.length > 1 ? (
          <button type="button" className="btn btn-primary" onClick={() => void rollback({ all: true }, true)} disabled={busy !== null}>
            {busy === 'all' ? <Spinner /> : <RotateCcw size={16} />} Вернуть всё
          </button>
        ) : null}
      </PageHeader>

      {journal.length === 0 ? (
        <section className="rcard">
          <div className="rempty">
            <History size={26} />
            <h3>Пока пусто</h3>
            <p className="rmuted">Примени профиль, сборку или настройки Windows — здесь появится запись с кнопкой «Вернуть».</p>
          </div>
        </section>
      ) : null}

      <div className="rhistory">
        {journal.map((entry) => {
          const isActive = entry.status === 'active';
          return (
            <article key={entry.id} className={cx('rcard jentry', isActive && 'is-active')}>
              <div className="rcard-head">
                <div>
                  <h3>{entry.title}</h3>
                  <span className="rmuted">{entry.subtitle}</span>
                </div>
                <div className="rbadges">
                  {entry.key.startsWith('tweak:') ? (
                    <Badge tone={entry.meta?.group === 'boost' ? 'danger' : 'violet'}>
                      <Zap size={12} /> {entry.meta?.group === 'boost' ? 'разгон' : 'Windows'}
                    </Badge>
                  ) : null}
                  {entry.key === 'rust-cfg' && entry.meta?.source === 'lab' ? (
                    <Badge tone="violet">
                      <History size={12} /> лаборатория
                    </Badge>
                  ) : null}
                  {entry.key === 'rust-cfg' && entry.meta?.source === 'watch' ? (
                    <Badge tone="violet">
                      <BellRing size={12} /> сторож
                    </Badge>
                  ) : null}
                  <Badge tone={isActive ? 'accent' : 'neutral'}>{isActive ? 'активно' : 'возвращено'}</Badge>
                </div>
              </div>
              <p className="rmuted">
                {formatTime(entry.timestamp)}
                {entry.revertedAt ? ` · возвращено ${formatTime(entry.revertedAt)}` : ''} · изменено параметров: {entry.changes?.length || 0}
              </p>

              {entry.details && entry.details.length ? (
                <ul className="rlist">
                  {entry.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              ) : null}

              {entry.changes && entry.changes.length ? (
                <details className="rhistory-details">
                  <summary>Что менялось ({entry.changes.length})</summary>
                  <div className="rtable-wrap">
                    <table className="rtable">
                      <thead>
                        <tr>
                          <th>Параметр</th>
                          <th>Было</th>
                          <th>Стало</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entry.changes.map((c) => (
                          <tr key={c.key}>
                            <td>
                              <span className="rtable-label">{c.label || c.key}</span>
                              <span className="rmono rmuted">{c.key}</span>
                            </td>
                            <td className="rmono">{fmt(c.from)}</td>
                            <td className="rmono rto">{fmt(c.to)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ) : null}

              {isActive ? (
                <div className="rrow rwrap">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void rollback({ id: entry.id }, entry.key === 'rust-cfg')}
                    disabled={busy !== null || (rust.running && entry.key === 'rust-cfg')}
                  >
                    {busy === entry.id ? <Spinner size={14} /> : <RotateCcw size={15} />} Вернуть
                  </button>
                  <span className="rmuted rsource">
                    <ShieldCheck size={13} />
                    {entry.key === 'rust-cfg'
                      ? `Бэкап: ${entry.undo?.[0]?.backupPath ? entry.undo[0].backupPath.split(/[\\/]/).pop() : '—'}`
                      : 'Вернёт прежние значения реестра или схемы питания.'}
                  </span>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {rust.running && active.some((j) => j.key === 'rust-cfg') ? (
        <p className="rwarn-text">Rust запущен — откат client.cfg недоступен, пока игра открыта. Настройки Windows вернуть можно.</p>
      ) : null}
    </div>
  );
}
