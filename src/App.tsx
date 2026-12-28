import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Minus, Square, X, XCircle } from 'lucide-react';
import type { AppState, Bootstrap, PageId } from './types';
import { api, isDemo } from './lib/api';
import { BrandMark, Sidebar } from './components/Sidebar';
import { Spinner, cx } from './components/ui';
import { OverviewPage } from './pages/OverviewPage';
import { GraphicsPage } from './pages/GraphicsPage';
import { BuildsPage } from './pages/BuildsPage';
import { LabPage } from './pages/LabPage';
import { LaunchPage } from './pages/LaunchPage';
import { WindowsPage } from './pages/WindowsPage';
import { HistoryPage } from './pages/HistoryPage';
import type { NotifyKind, PageProps } from './pages/types';

const PAGE_TITLES: Record<PageId, string> = {
  overview: 'Обзор',
  graphics: 'Графика Rust',
  builds: 'Сборки ютуберов',
  lab: 'Лаборатория A/B',
  launch: 'Параметры запуска',
  windows: 'Windows и разгон',
  history: 'История',
};

interface ToastState {
  id: number;
  kind: NotifyKind;
  text: string;
}

const TOAST_ICON: Record<NotifyKind, typeof Info> = {
  ok: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>('overview');
  const [toast, setToast] = useState<ToastState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Partial<AppState>>({});
  const timerRef = useRef<number | null>(null);
  const toastCounter = useRef(0);

  const notify = useCallback((kind: NotifyKind, text: string) => {
    toastCounter.current += 1;
    setToast({ id: toastCounter.current, kind, text });
  }, []);

  const flushState = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const patch = pendingRef.current;
    pendingRef.current = {};
    if (Object.keys(patch).length === 0) return;
    try {
      await api.saveState(patch);
    } catch (error) {
      notify('error', `Не удалось сохранить настройки: ${error instanceof Error ? error.message : 'неизвестная ошибка'}`);
    }
  }, [notify]);

  const updateState = useCallback(
    (patch: Partial<AppState>) => {
      setBoot((prev) => (prev ? { ...prev, state: { ...prev.state, ...patch } } : prev));
      pendingRef.current = { ...pendingRef.current, ...patch };
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void flushState();
      }, 180);
    },
    [flushState],
  );

  const refresh = useCallback(async () => {
    await flushState();
    const fresh = await api.getBootstrap();
    setBoot(fresh);
  }, [flushState]);

  useEffect(() => {
    let alive = true;
    api
      .getBootstrap()
      .then((data) => {
        if (alive) setBoot(data);
      })
      .catch((error: unknown) => {
        if (alive) setFatal(error instanceof Error ? error.message : 'Не удалось запустить FNTune Rust.');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const offRefresh = api.onAppRefresh(() => {
      void refresh();
    });
    const offEvent = api.onAppEvent((event) => {
      if (event && event.text) notify(event.kind || 'info', event.text);
      void refresh();
    });
    return () => {
      offRefresh();
      offEvent();
    };
  }, [refresh, notify]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [page]);

  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const navigate = useCallback((next: PageId) => setPage(next), []);

  if (fatal) {
    return (
      <div className="splash">
        <BrandMark size={66} />
        <h1>FNTune Rust не смог запуститься</h1>
        <p>{fatal}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Попробовать снова
        </button>
      </div>
    );
  }
  if (!boot) {
    return (
      <div className="splash">
        <div className="splash-logo">
          <BrandMark size={68} />
        </div>
        <h1>FNTune Rust</h1>
        <p>
          <Spinner size={15} /> Ищу Rust и читаю настройки…
        </p>
      </div>
    );
  }

  const activeCount = boot.journal.filter((j) => j.status === 'active').length;
  const pageProps: PageProps = { boot, isDemo, updateState, flushState, refresh, navigate, notify };
  let content;
  switch (page) {
    case 'graphics':
      content = <GraphicsPage {...pageProps} />;
      break;
    case 'builds':
      content = <BuildsPage {...pageProps} />;
      break;
    case 'lab':
      content = <LabPage {...pageProps} />;
      break;
    case 'launch':
      content = <LaunchPage {...pageProps} />;
      break;
    case 'windows':
      content = <WindowsPage {...pageProps} />;
      break;
    case 'history':
      content = <HistoryPage {...pageProps} />;
      break;
    default:
      content = <OverviewPage {...pageProps} />;
  }
  const ToastIcon = toast ? TOAST_ICON[toast.kind] : Info;

  return (
    <div className="app">
      <Sidebar page={page} onNavigate={navigate} boot={boot} activeCount={activeCount} />

      <div className="main">
        <header className="titlebar">
          <div className="titlebar-left">
            <span className="titlebar-dot" />
            <span className="titlebar-crumb">FNTune Rust</span>
            <span className="titlebar-sep">/</span>
            <span className="titlebar-page">{PAGE_TITLES[page]}</span>
          </div>
          <div className="titlebar-drag" />
          {isDemo ? <span className="demo-pill">Демо-режим</span> : <span className="app-pill">Windows</span>}
          {!isDemo ? (
            <div className="window-controls">
              <button type="button" className="win-btn" onClick={() => api.windowAction('minimize')} aria-label="Свернуть">
                <Minus size={16} />
              </button>
              <button type="button" className="win-btn" onClick={() => api.windowAction('maximize')} aria-label="Развернуть">
                <Square size={13} />
              </button>
              <button type="button" className="win-btn win-close" onClick={() => api.windowAction('close')} aria-label="Закрыть">
                <X size={17} />
              </button>
            </div>
          ) : null}
        </header>

        <main className="page-scroll" ref={scrollRef}>
          <div className="page" key={page}>
            {content}
          </div>
        </main>
      </div>

      {toast ? (
        <div className={cx('toast', `toast-${toast.kind}`)} role="status" aria-live="polite">
          <span className="toast-icon">
            <ToastIcon size={19} />
          </span>
          <p>{toast.text}</p>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="Закрыть уведомление">
            <X size={15} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
