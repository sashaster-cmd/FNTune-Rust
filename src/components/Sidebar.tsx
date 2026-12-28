import { useEffect, useState } from 'react';
import {
  FlaskConical,
  Gauge,
  History,
  LayoutDashboard,
  Layers,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Undo2,
} from 'lucide-react';
import type { Bootstrap, PageId, UpdaterStatus } from '../types';
import { cx } from './ui';

const NAV: { id: PageId; label: string; hint: string; icon: typeof LayoutDashboard; section: string }[] = [
  { id: 'overview', label: 'Обзор', hint: 'ПК, Rust и текущие настройки', icon: LayoutDashboard, section: 'Rust' },
  { id: 'graphics', label: 'Графика Rust', hint: 'Профили и параметры client.cfg', icon: SlidersHorizontal, section: 'Rust' },
  { id: 'builds', label: 'Сборки', hint: 'Настройки ютуберов и импорт .cfg', icon: Layers, section: 'Rust' },
  { id: 'lab', label: 'Лаборатория', hint: 'Честный A/B-тест сборок на твоём ПК', icon: FlaskConical, section: 'Rust' },
  { id: 'launch', label: 'Запуск', hint: 'Параметры запуска Steam', icon: Terminal, section: 'Rust' },
  { id: 'windows', label: 'Windows', hint: 'Оптимизация Windows и разгон с рисками', icon: Gauge, section: 'Система' },
  { id: 'history', label: 'История', hint: 'Откат изменений', icon: History, section: 'Система' },
];

export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="brand-mark">
      <defs>
        <linearGradient id="fnr-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="0.5" stopColor="#ff8a3d" />
          <stop offset="1" stopColor="#c6ff3d" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="#171009" stroke="rgba(255,138,61,0.4)" />
      <path d="M24 7.5l14 8.2v16.6l-14 8.2-14-8.2V15.7z" fill="none" stroke="url(#fnr-logo)" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="24" cy="24" r="6.2" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeDasharray="2.4 3.2" />
      <path d="M24 13v5M24 30v5M13 24h5M30 24h5" stroke="url(#fnr-logo)" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="24" cy="24" r="2.6" fill="#ff8a3d" />
    </svg>
  );
}

function UpdateBox() {
  const api = typeof window !== 'undefined' ? window.fntune : undefined;
  const [status, setStatus] = useState<UpdaterStatus>({ state: 'idle', version: null, percent: 0, message: '' });
  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.updaterStatus().then((s) => {
      if (alive && s) setStatus(s);
    }).catch(() => undefined);
    const off = api.onUpdaterStatus((s) => {
      if (s) setStatus(s);
    });
    return () => {
      alive = false;
      if (off) off();
    };
  }, [api]);
  const busy = status.state === 'checking' || status.state === 'downloading';
  const ready = status.state === 'ready';
  const dev = status.state === 'dev';
  let text = '';
  if (status.state === 'checking') text = 'Проверяем обновления…';
  else if (status.state === 'downloading') text = `Скачиваем ${status.version || ''}: ${status.percent || 0}%`;
  else if (status.state === 'uptodate') text = 'Обновлений нет';
  else if (ready) text = `Обновление ${status.version || ''} готово`;
  else if (status.state === 'error') text = 'Не удалось проверить обновления';
  else if (dev) text = 'Обновления доступны только в установленной версии';
  const runCheck = () => {
    if (!api) return;
    api.updaterCheck().then((s) => {
      if (s) setStatus(s);
    }).catch(() => undefined);
  };
  return (
    <div className="update-box">
      {ready ? (
        <button type="button" className="update-btn is-ready" onClick={() => api && api.updaterInstall().catch(() => undefined)}>
          <RefreshCw size={13} /> Перезапустить и обновить
        </button>
      ) : (
        <button type="button" className="update-btn" onClick={runCheck} disabled={busy || dev || !api} title={text || 'Проверить обновления'}>
          <RefreshCw size={13} className={busy ? 'is-spin' : undefined} /> Проверить обновления
        </button>
      )}
      {text ? <span className="update-text">{text}</span> : null}
    </div>
  );
}

export function Sidebar({
  page,
  onNavigate,
  boot,
  activeCount,
}: {
  page: PageId;
  onNavigate: (page: PageId) => void;
  boot: Bootstrap;
  activeCount: number;
}) {
  const { rust, system } = boot;
  const ok = rust.found;
  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => onNavigate('overview')} title="FNTune Rust — на главную">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">
            FN<span className="brand-slash">//</span>RUST
          </span>
          <span className="brand-sub">Windows edition</span>
        </span>
      </button>

      <nav className="nav" aria-label="Разделы">
        {NAV.map((item, index) => {
          const Icon = item.icon;
          const active = page === item.id;
          const showCaption = index === 0 || NAV[index - 1].section !== item.section;
          return (
            <div key={item.id} className="nav-group">
              {showCaption ? <span className="nav-caption">{item.section}</span> : null}
              <button
                type="button"
                className={cx('nav-item', active && 'is-active')}
                onClick={() => onNavigate(item.id)}
                title={item.hint}
                aria-current={active ? 'page' : undefined}
              >
                <span className="nav-icon">
                  <Icon size={19} strokeWidth={active ? 2.3 : 1.9} />
                </span>
                <span className="nav-label">{item.label}</span>
                {item.id === 'history' && activeCount > 0 ? <span className="nav-badge">{activeCount}</span> : null}
              </button>
            </div>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        <div className={cx('sys-card', ok && 'is-ok', !ok && 'is-warn')}>
          <div className="sys-card-top">
            <span className="sys-dot" />
            <span className="sys-title">{ok ? 'Rust найден' : 'Rust не найден'}</span>
          </div>
          <p className="sys-text">
            {ok
              ? `${rust.branch === 'new-engine' ? 'Бета new-engine' : 'Обычный Rust'} · ${rust.running ? 'запущен' : 'закрыт'}`
              : 'Укажи путь к client.cfg в разделе «Обзор».'}
          </p>
          {ok && activeCount > 0 ? (
            <button type="button" className="sys-rollback" onClick={() => onNavigate('history')}>
              <Undo2 size={13} /> Активных правок: {activeCount}
            </button>
          ) : null}
          {system.demoHost && ok ? <p className="sys-text">Проверка путей возможна только на Windows.</p> : null}
        </div>
        <UpdateBox />
        <div className="version">FNTune Rust {boot.version} · для Windows</div>
      </div>
    </aside>
  );
}
