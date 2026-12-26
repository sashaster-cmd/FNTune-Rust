import { useMemo, useState } from 'react';
import { Cpu, FolderOpen, Gamepad2, HardDrive, RefreshCw, Save, ShieldCheck, Sparkles } from 'lucide-react';
import type { PageProps } from './types';
import { api, BRANCH_LABEL, GOAL_LABEL } from '../lib/api';
import { Badge, PageHeader, Spinner } from '../components/ui';

const KEY_PREVIEW = [
  'graphics.shadowmode',
  'graphicssettings.shadowqualitypreset',
  'graphics.drawdistance',
  'graphics.renderscale',
  'graphics.vsync',
  'fps.limit',
  'graphics.reflexmode',
  'effects.maxgibs',
  'graphicssettings.pixellightcount',
  'client.headbob',
  'water.reflections',
  'graphics.parallax',
];

function valueText(key: string, value: string | undefined, labels: Map<string, string>): string {
  if (value === undefined) return '—';
  const label = labels.get(key) || key;
  if (value === 'True') return `${label}: вкл`;
  if (value === 'False') return `${label}: выкл`;
  return `${label}: ${value}`;
}

export function OverviewPage({ boot, isDemo, updateState, flushState, refresh, navigate, notify }: PageProps) {
  const { system, rust, values, profiles, convars, suggestedProfile, resetDetected } = boot;
  const [manualPath, setManualPath] = useState(boot.state.rust.cfgPath || '');
  const [busy, setBusy] = useState<string | null>(null);
  const labels = useMemo(() => new Map(convars.map((c) => [c.key, c.label])), [convars]);
  const suggested = profiles.find((p) => p.id === suggestedProfile);
  const activeEntry = boot.journal.find((j) => j.key === 'rust-cfg' && j.status === 'active');

  const run = async (id: string, fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(id);
    try {
      const res = await fn();
      notify(res.ok ? 'ok' : 'error', res.message);
      await refresh();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Неизвестная ошибка');
    } finally {
      setBusy(null);
    }
  };

  const saveManual = async () => {
    updateState({ rust: { ...boot.state.rust, cfgPath: manualPath.trim() } });
    await flushState();
    setBusy('manual');
    try {
      await refresh();
      notify('ok', 'Путь сохранён. Проверяю Rust…');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="FNTune Rust"
        title="Обзор"
        description="Что за ПК, где стоит Rust и что сейчас записано в client.cfg. Меняем только whitelisted-параметры, с бэкапом и откатом."
      >
        <button type="button" className="btn btn-ghost" onClick={() => run('refresh', async () => { await refresh(); return { ok: true, message: 'Данные обновлены.' }; })} disabled={busy !== null}>
          {busy === 'refresh' ? <Spinner /> : <RefreshCw size={16} />} Обновить
        </button>
      </PageHeader>

      {resetDetected ? (
        <div className="rbanner rbanner-warn">
          <div>
            <strong>Rust перезаписал client.cfg после применения.</strong>
            <p>Игра сохраняет настройки при выходе. Примени профиль снова — правки из истории останутся, бэкап исходного файла сохранится.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate('graphics')}>
            Применить снова
          </button>
        </div>
      ) : null}

      {!rust.found || !rust.cfgExists ? (
        <div className="rcard rcard-warn">
          <h3><Gamepad2 size={18} /> Rust не найден автоматически</h3>
          <p>{rust.message || 'Не получилось найти client.cfg. Запусти Rust один раз и выйди из игры — игра создаст файл.'}</p>
          <p className="rmuted">Если Rust стоит в другой библиотеке Steam: Steam → ПКМ по Rust → Управление → Посмотреть локальные файлы → папка cfg. Скопируй путь к client.cfg сюда:</p>
          <div className="rrow">
            <input
              className="rinput"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="D:\SteamLibrary\steamapps\common\Rust\cfg\client.cfg"
              spellCheck={false}
            />
            <button type="button" className="btn btn-primary" onClick={saveManual} disabled={busy !== null || !manualPath.trim()}>
              {busy === 'manual' ? <Spinner /> : <Save size={16} />} Сохранить путь
            </button>
          </div>
        </div>
      ) : null}

      <div className="rgrid rgrid-2">
        <section className="rcard">
          <div className="rcard-head">
            <h3><Cpu size={18} /> Твой ПК</h3>
            <Badge tone="neutral">{isDemo ? 'демо' : system.demoHost ? 'не Windows' : 'Windows'}</Badge>
          </div>
          <dl className="rkv">
            <dt>Система</dt><dd>{system.os}</dd>
            <dt>Процессор</dt><dd>{system.cpu}</dd>
            <dt>Видеокарта</dt><dd>{system.gpu}</dd>
            <dt>Видеопамять</dt><dd>{system.vramMb ? `~${system.vramMb} МБ (WMI, ориентир)` : '—'}</dd>
            <dt>ОЗУ</dt><dd>{system.ramGb} ГБ</dd>
          </dl>
          {suggested ? (
            <div className="rhint">
              <Sparkles size={16} />
              <div>
                <strong>Подходит профиль «{suggested.name}»</strong> — {GOAL_LABEL[suggested.goal]}. {suggested.gpu}.
                <div>
                  <button type="button" className="btn btn-sm btn-soft" onClick={() => navigate('graphics')}>Открыть профили</button>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <section className="rcard">
          <div className="rcard-head">
            <h3><HardDrive size={18} /> Rust</h3>
            <div className="rbadges">
              {rust.found ? <Badge tone={rust.branch === 'new-engine' ? 'violet' : 'accent'}>{BRANCH_LABEL[rust.branch]}</Badge> : <Badge tone="warn">не найден</Badge>}
              {rust.running ? <Badge tone="warn">запущен</Badge> : <Badge tone="ok">закрыт</Badge>}
            </div>
          </div>
          <dl className="rkv">
            <dt>Папка игры</dt><dd className="rmono">{rust.installDir || '—'}</dd>
            <dt>client.cfg</dt><dd className="rmono">{rust.cfgPath || '—'} {rust.cfgExists ? '' : '(нет файла)'}</dd>
            <dt>Сборка Steam</dt><dd>{rust.buildId || '—'}</dd>
            <dt>Ветка</dt><dd>{BRANCH_LABEL[rust.branch]}{rust.branchSource === 'localconfig' || rust.branchSource === 'manifest' ? '' : ' (по умолчанию)'}</dd>
          </dl>
          <div className="rrow rwrap">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => run('folder', async () => { const r = await api.openCfgFolder(); if (!r.ok) return r; return r; })} disabled={!rust.cfgExists || busy !== null}>
              <FolderOpen size={15} /> Открыть папку cfg
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => run('backup', () => api.backupNow())} disabled={!rust.cfgExists || busy !== null}>
              {busy === 'backup' ? <Spinner size={14} /> : <ShieldCheck size={15} />} Бэкап сейчас
            </button>
          </div>
          {rust.running ? <p className="rwarn-text">Rust запущен. Применение и откат заблокированы, пока игра открыта: игра перезапишет client.cfg при выходе.</p> : null}
        </section>
      </div>

      <section className="rcard">
        <div className="rcard-head">
          <h3><Gamepad2 size={18} /> Сейчас в игре</h3>
          {activeEntry ? <Badge tone="accent">правки FNTune активны</Badge> : <Badge tone="neutral">как есть в игре</Badge>}
        </div>
        {rust.cfgExists ? (
          <>
            <div className="rchips">
              {KEY_PREVIEW.map((key) => (
                <span key={key} className="rchip">{valueText(key, values[key], labels)}</span>
              ))}
            </div>
            <p className="rmuted">Всего параметров в client.cfg: {Object.keys(values).length}. FOV, чувствительность, бинды, звук и прицел FNTune не трогает.</p>
          </>
        ) : (
          <p className="rmuted">client.cfg пока не найден. Запусти Rust один раз, выйди из игры и нажми «Обновить».</p>
        )}
        {activeEntry ? (
          <div className="rhint">
            <ShieldCheck size={16} />
            <div>
              <strong>{activeEntry.title}</strong> — {activeEntry.subtitle}. Изменено параметров: {activeEntry.changes.length}.
              <div className="rrow rwrap">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('history')}>История и откат</button>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <section className="rcard rcard-honest">
        <h3>Честно</h3>
        <ul className="rlist">
          <li>FNTune не читает память Rust, не ставит DLL, не делает макросы и не обходит EAC. Reshade в Rust запрещён — его тут нет.</li>
          <li>Игра сохраняет client.cfg при выходе. Если применить настройки при открытом Rust, они пропадут. Поэтому применение при запущенной игре заблокировано.</li>
          <li>Приложение не обещает «+100 FPS». Оно объясняет, что меняет, показывает различия и даёт откатить в один клик.</li>
          <li>Новый движок (бета new-engine) читает те же файлы, но настроек в меню меньше. Часть старых параметров может не действовать — проверяй в игре.</li>
        </ul>
      </section>
    </div>
  );
}
