import { useMemo, useState } from 'react';
import { Check, Download, ExternalLink, FileUp, ShieldAlert, Upload } from 'lucide-react';
import type { PageProps } from './types';
import type { ActionResult, DiffRow, ImportPreview, PreviewResult } from '../types';
import { api, BRANCH_LABEL, GOAL_LABEL } from '../lib/api';
import { Badge, Modal, PageHeader, Spinner, cx } from '../components/ui';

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

export function BuildsPage({ boot, refresh, notify }: PageProps) {
  const { builds, convars, values, rust } = boot;
  const [branch, setBranch] = useState<'all' | 'unity' | 'new-engine'>('all');
  const [goal, setGoal] = useState<'all' | 'fps' | 'balanced' | 'visibility' | 'quality'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; res: PreviewResult } | null>(null);
  const [confirm, setConfirm] = useState<{ buildId: string; author: string; title: string; note: string; diff: DiffRow[]; risks: string[]; url: string } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);

  const labels = useMemo(() => new Map(convars.map((c) => [c.key, c.label])), [convars]);
  const filtered = builds.filter((b) => (branch === 'all' || b.branch === branch) && (goal === 'all' || b.goal === goal));

  const toggle = async (id: string) => {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    setBusy(`diff-${id}`);
    try {
      const res = await api.previewBuild(id);
      setPreview({ id, res });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось построить отличия.');
    } finally {
      setBusy(null);
    }
  };

  const applyBuild = async (id: string) => {
    if (rust.running) {
      notify('error', 'Rust запущен. Закрой игру и попробуй снова.');
      return;
    }
    if (!rust.cfgExists) {
      notify('error', 'client.cfg не найден. Запусти Rust один раз и выйди из игры.');
      return;
    }
    const build = builds.find((b) => b.id === id);
    if (!build) return;
    setBusy(`apply-${id}`);
    try {
      const res = await api.previewBuild(id);
      setBusy(null);
      setAccepted(false);
      setConfirm({ buildId: id, author: build.author, title: build.title, note: build.note, diff: res.diff, risks: build.risks, url: build.sourceUrl });
    } catch (error) {
      setBusy(null);
      notify('error', error instanceof Error ? error.message : 'Ошибка предпросмотра.');
    }
  };

  const confirmApply = async () => {
    if (!confirm) return;
    setBusy('confirm');
    try {
      const res: ActionResult = await api.applyBuild(confirm.buildId);
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) {
        setConfirm(null);
        setOpenId(null);
        await refresh();
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось применить.');
    } finally {
      setBusy(null);
    }
  };

  const previewImport = async () => {
    setBusy('import-preview');
    try {
      const res = await api.previewImport(importText);
      setImportPreview(res);
      if (!res.total) notify('info', 'Не нашёл ни одной строки «ключ значение». Вставь содержимое client.cfg.');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось разобрать файл.');
    } finally {
      setBusy(null);
    }
  };

  const applyImport = async () => {
    if (rust.running) {
      notify('error', 'Rust запущен. Закрой игру и попробуй снова.');
      return;
    }
    setBusy('import-apply');
    try {
      const res = await api.importCfg(importText);
      notify(res.ok ? 'ok' : 'error', res.message);
      if (res.ok) {
        setImportOpen(false);
        setImportText('');
        setImportPreview(null);
        await refresh();
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось применить импорт.');
    } finally {
      setBusy(null);
    }
  };

  const openSource = async (url: string) => {
    const res = await api.openExternal(url);
    if (!res.ok) notify('error', res.message);
  };

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="Каталог"
        title="Сборки ютуберов"
        description="Частые настройки креаторов и готовые стартовые наборы. Это не официальные сборки авторов, а сводка по опубликованным настройкам. Каждый параметр проверяется по белому списку и текущему client.cfg."
      >
        <button type="button" className="btn btn-ghost" onClick={() => { setImportOpen(true); setImportPreview(null); }}>
          <FileUp size={16} /> Импорт .cfg
        </button>
      </PageHeader>

      <div className="rfilter">
        <div className="rchips rchips-tabs">
          {(['all', 'unity', 'new-engine'] as const).map((b) => (
            <button key={b} type="button" className={cx('rchip', branch === b && 'is-active')} onClick={() => setBranch(b)}>
              {b === 'all' ? 'Все ветки' : BRANCH_LABEL[b]}
            </button>
          ))}
        </div>
        <div className="rchips rchips-tabs">
          {(['all', 'visibility', 'fps', 'balanced', 'quality'] as const).map((g) => (
            <button key={g} type="button" className={cx('rchip', goal === g && 'is-active')} onClick={() => setGoal(g)}>
              {g === 'all' ? 'Любая цель' : GOAL_LABEL[g]}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? <p className="rmuted">Под эти фильтры сборок нет.</p> : null}

      <div className="rbuilds">
        {filtered.map((b) => {
          const expanded = openId === b.id;
          const pv = preview && preview.id === b.id ? preview.res : null;
          const missing = rust.cfgExists ? Object.keys(b.settings).filter((k) => !Object.prototype.hasOwnProperty.call(values, k)) : [];
          const checkTone = !rust.cfgExists ? 'neutral' : missing.length === 0 ? 'ok' : 'warn';
          const checkText = !rust.cfgExists
            ? 'client.cfg не найден — ключи проверены по белому списку'
            : missing.length === 0
              ? `все ${Object.keys(b.settings).length} параметров есть в твоём client.cfg`
              : `в твоём client.cfg нет ${missing.length} параметров — они добавятся`;
          return (
            <article key={b.id} className={cx('rbuild', expanded && 'is-open')}>
              <div className="rbuild-head">
                <div>
                  <span className="reyebrow">{b.author} · {b.date}</span>
                  <h3>{b.title}</h3>
                  <p className="rmuted">{b.pc}</p>
                </div>
                <div className="rbadges">
                  <Badge tone={b.branch === 'new-engine' ? 'violet' : 'neutral'}>{BRANCH_LABEL[b.branch]}</Badge>
                  <Badge tone="neutral">{GOAL_LABEL[b.goal]}</Badge>
                </div>
              </div>
              <p className="rnote">{b.note}</p>
              <div className="rrow rwrap">
                <Badge tone={checkTone}>{checkText}</Badge>
              </div>
              {b.risks.length ? (
                <div className="rrisks">
                  {b.risks.map((r) => (
                    <p key={r}><ShieldAlert size={14} /> {r}</p>
                  ))}
                </div>
              ) : null}
              <div className="rrow rwrap">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => applyBuild(b.id)} disabled={busy !== null}>
                  {busy === `apply-${b.id}` ? <Spinner size={14} /> : <Download size={15} />} Применить
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggle(b.id)} disabled={busy !== null}>
                  {busy === `diff-${b.id}` ? <Spinner size={14} /> : null} {expanded ? 'Скрыть параметры' : `Параметры (${Object.keys(b.settings).length})`}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openSource(b.sourceUrl)}>
                  <ExternalLink size={14} /> Источник
                </button>
              </div>
              {expanded ? (
                <div className="rbuild-body">
                  {pv ? <DiffTable diff={pv.diff} /> : <p className="rmuted"><Spinner size={14} /> Загружаю отличия…</p>}
                  {pv && pv.unknown.length ? <p className="rwarn-text">Вне белого списка: {pv.unknown.join(', ')}</p> : null}
                  {missing.length ? (
                    <p className="rmuted">Новые для твоего файла: {missing.map((k) => labels.get(k) || k).join(', ')}.</p>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <Modal
        open={Boolean(confirm)}
        onClose={() => {
          if (busy !== 'confirm') setConfirm(null);
        }}
        title={confirm ? `Применить сборку «${confirm.author}»?` : ''}
        eyebrow="Проверка перед применением"
        size="lg"
        closable={busy !== 'confirm'}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)} disabled={busy === 'confirm'}>Отмена</button>
            <button type="button" className="btn btn-primary" onClick={confirmApply} disabled={!accepted || busy === 'confirm' || !confirm || confirm.diff.length === 0}>
              {busy === 'confirm' ? <Spinner /> : <Check size={17} />} {busy === 'confirm' ? 'Применяю…' : 'Применить'}
            </button>
          </>
        }
      >
        {confirm ? (
          <div className="rstack">
            <p className="rmuted">{confirm.title} · {confirm.note}</p>
            <DiffTable diff={confirm.diff} />
            {confirm.risks.length ? (
              <ul className="rlist">
                {confirm.risks.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : null}
            <div className="rhint">
              <ShieldAlert size={16} />
              <div>Перед записью FNTune сделает резервную копию client.cfg. В чужие строки (FOV, чувствительность, бинды, звук) изменения не попадут — только параметры из белого списка.</div>
            </div>
            <label className="rcheck">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>Rust закрыт. Я понимаю, что меняется, и хочу применить сборку.</span>
            </label>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={importOpen}
        onClose={() => {
          if (busy !== 'import-apply') setImportOpen(false);
        }}
        title="Импорт своего client.cfg"
        eyebrow="Только белый список"
        size="lg"
        closable={busy !== 'import-apply'}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setImportOpen(false)} disabled={busy === 'import-apply'}>Отмена</button>
            {importPreview && importPreview.accepted > 0 ? (
              <button type="button" className="btn btn-primary" onClick={applyImport} disabled={busy !== null || !rust.cfgExists || rust.running}>
                {busy === 'import-apply' ? <Spinner /> : <Upload size={16} />} Применить разрешённые ({importPreview.accepted})
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={previewImport} disabled={busy !== null || !importText.trim()}>
                {busy === 'import-preview' ? <Spinner /> : <FileUp size={16} />} Проверить файл
              </button>
            )}
          </>
        }
      >
        <div className="rstack">
          <p className="rmuted">Вставь содержимое любого client.cfg (свой старый файл или файл из гайда). FNTune применит только параметры из белого списка и покажет, что изменится. Неизвестные строки и FOV с чувствительностью отбрасываются.</p>
          <textarea
            className="rtextarea"
            rows={7}
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setImportPreview(null);
            }}
            placeholder={'graphics.shadowmode "1"\ngraphics.drawdistance "2000"\n...'}
            spellCheck={false}
          />
          {importPreview ? (
            <>
              <div className="rrow rwrap">
                <Badge tone="neutral">строк в файле: {importPreview.total}</Badge>
                <Badge tone="accent">примем: {importPreview.accepted}</Badge>
                <Badge tone="warn">отбросим: {importPreview.unknownCount}</Badge>
              </div>
              <DiffTable diff={importPreview.diff} />
              {importPreview.unknownCount > 0 ? (
                <p className="rmuted">Отброшенные строки: <span className="rmono">{importPreview.unknown.join(', ')}</span>{importPreview.unknownCount > importPreview.unknown.length ? ' …' : ''}</p>
              ) : null}
              {rust.running ? <p className="rwarn-text">Rust запущен — применение недоступно.</p> : null}
            </>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
