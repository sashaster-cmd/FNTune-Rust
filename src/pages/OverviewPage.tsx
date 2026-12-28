import { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, Cpu, FolderOpen, Gamepad2, HardDrive, RefreshCw, Save, ShieldCheck, Sparkles } from 'lucide-react';
import type { PageProps } from './types';
import { api, BRANCH_LABEL, formatTime, GOAL_LABEL } from '../lib/api';
import { Badge, PageHeader, Spinner, cx } from '../components/ui';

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
  const { system, rust, values, profiles, convars, suggestedProfile, watch } = boot;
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

  const toggleWatch = async (enabled: boolean) => {
    updateState({ settings: { ...boot.state.settings, watch: enabled } });
    await flushState();
    setBusy('watch-toggle');
    try {
      await refresh();
      notify('info', enabled ? 'Сторож настроек включён.' : 'Сторож настроек выключен.');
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
        description="Что за ПК, где стоит Rust и что сейчас записано в client.cfg. Меняем только параметры из белого списка, с бэкапом и откатом."
      >
        <button type="button" className="btn btn-ghost" onClick={() => run('refresh', async () => { await refresh(); return { ok: true, message: 'Данные обновлены.' }; })} disabled={busy !== null}>
          {busy === 'refresh' ? <Spinner /> : <RefreshCw size={16} />} Обновить
        </button>
      </PageHeader>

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

      <section className={cx('rcard', watch.status === 'reset' && 'rcard-warn')}>
        <div className="rcard-head">
          <h3>
            <BellRing size={18} /> Сторож настроек
          </h3>
          {watch.status === 'reset' ? (
            <Badge tone="warn">слетело параметров: {watch.drifted.length}</Badge>
          ) : watch.status === 'ok' ? (
            <Badge tone="ok">всё на месте</Badge>
          ) : watch.status === 'off' ? (
            <Badge tone="neutral">выключен</Badge>
          ) : (
            <Badge tone="neutral">ждёт первой правки</Badge>
          )}
        </div>

        {watch.status === 'idle' ? (
          <p className="rmuted">
            Пока нечего сторожить. Примени профиль, сборку или свои настройки — сторож запомнит значения и заметит, если игра или Steam их сбросят: например, после патча Rust или выбора другого пресета в меню игры.
          </p>
        ) : null}

        {watch.status === 'ok' ? (
          <p className="rmuted">
            Слежу за настройками «{watch.title}»: параметров — {watch.total}. Сейчас все значения на месте. Проверено {formatTime(watch.checkedAt)}.
          </p>
        ) : null}

        {watch.status === 'off' ? (
          <p className="rmuted">
            Сторож выключен.{' '}
            {watch.drifted.length
              ? `Сейчас отличается параметров: ${watch.drifted.length}. Включи галочку ниже, чтобы видеть, что именно слетело.`
              : 'Включи галочку ниже, чтобы замечать сброс настроек после патчей и смены пресета в игре.'}
          </p>
        ) : null}

        {watch.status === 'reset' ? (
          <>
            <p>
              <strong>Игра или Steam сбросили часть настроек.</strong> Так бывает после патча Rust, выбора другого пресета в меню игры или если игра перезаписала client.cfg при выходе. Вернём прежние значения из белого списка — FOV, чувствительность и бинды не тронем.
            </p>
            {watch.title ? (
              <p className="rmuted">
                Активная правка: «{watch.title}»{watch.subtitle ? ` · ${watch.subtitle}` : ''}
                {watch.appliedAt ? ` · применена ${formatTime(watch.appliedAt)}` : ''}.
              </p>
            ) : null}
            {watch.cfgMissing ? (
              <p className="rwarn-text">client.cfg не найден. Запусти Rust один раз и выйди из игры, потом нажми «Обновить».</p>
            ) : (
              <div className="rtable-wrap">
                <table className="rtable">
                  <thead>
                    <tr>
                      <th>Параметр</th>
                      <th>Должно быть</th>
                      <th>Сейчас</th>
                    </tr>
                  </thead>
                  <tbody>
                    {watch.drifted.map((d) => (
                      <tr key={d.key}>
                        <td>
                          <span className="rtable-label">{d.label}</span>
                          <span className="rmono rmuted">{d.key}</span>
                        </td>
                        <td className="rmono">{d.expected === 'True' ? 'вкл' : d.expected === 'False' ? 'выкл' : d.expected}</td>
                        <td className="rmono rto">{d.now === null ? '— (нет)' : d.now === 'True' ? 'вкл' : d.now === 'False' ? 'выкл' : d.now}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="rrow rwrap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => run('watch-fix', () => api.watchFix())}
                disabled={busy !== null || rust.running || !rust.cfgExists}
                title={rust.running ? 'Rust запущен — закрой игру' : undefined}
              >
                {busy === 'watch-fix' ? <Spinner /> : <BellRing size={16} />} Вернуть настройки ({watch.drifted.length})
              </button>
              {rust.running ? <span className="rwarn-text">Rust запущен — сначала закрой игру.</span> : null}
              {!rust.running ? (
                <button type="button" className="btn btn-ghost" onClick={() => navigate('history')}>
                  История изменений
                </button>
              ) : null}
            </div>
            <div className="rhint">
              <AlertTriangle size={16} />
              <div>
                Сторож вернёт только параметры из белого списка FNTune. Если ты сам менял настройки в меню игры, они не относятся к этой правке и останутся как есть.
              </div>
            </div>
          </>
        ) : null}

        <label className="rcheck">
          <input type="checkbox" checked={watch.enabled} onChange={(e) => void toggleWatch(e.target.checked)} disabled={busy !== null} />
          <span>Следить за настройками client.cfg: проверка каждые 30 секунд и при возврате в окно приложения</span>
        </label>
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
