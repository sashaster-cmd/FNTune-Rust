import { useMemo, useState } from 'react';
import { AlertTriangle, Copy, Plus, Save, Terminal } from 'lucide-react';
import type { PageProps } from './types';
import { BRANCH_LABEL, FLAG_KIND_LABEL } from '../lib/api';
import { Badge, CopyButton, PageHeader, cx } from '../components/ui';

const KIND_TONE: Record<string, 'accent' | 'neutral' | 'warn' | 'danger' | 'violet' | 'ok'> = {
  works: 'ok',
  new: 'accent',
  myth: 'warn',
  removed: 'danger',
};

export function LaunchPage({ boot, updateState, flushState, notify }: PageProps) {
  const { flags, launchPresets, state, rust } = boot;
  const [options, setOptions] = useState(state.launchOptions || '');

  const token = (flag: string) => flag.split(' ')[0].toLowerCase();
  const currentTokens = useMemo(() => options.toLowerCase().split(/\s+/).filter(Boolean), [options]);
  const mythsInLine = flags.filter((f) => (f.kind === 'myth' || f.kind === 'removed') && currentTokens.includes(token(f.flag)));
  const unityOnlyInLine = rust.branch === 'new-engine' ? flags.filter((f) => f.branch === 'unity' && currentTokens.includes(token(f.flag))) : [];

  const setAndSave = async (next: string) => {
    setOptions(next);
    updateState({ launchOptions: next });
    await flushState();
  };

  const appendFlag = (flag: string) => {
    const base = options.trim();
    if (base.toLowerCase().split(/\s+/).includes(token(flag))) return;
    void setAndSave(base ? `${base} ${flag}` : flag);
  };

  const saveNow = async () => {
    updateState({ launchOptions: options });
    await flushState();
    notify('ok', 'Параметры запуска сохранены в FNTune.');
  };

  const copyText = options.trim();

  return (
    <div className="rstack">
      <PageHeader
        eyebrow="Steam"
        title="Параметры запуска"
        description="Собери строку и вставь её в Steam: Rust → Свойства → Параметры запуска. FNTune не правит файлы Steam — только копирует готовую строку."
      />

      <section className="rcard">
        <div className="rcard-head">
          <h3><Terminal size={18} /> Готовые наборы</h3>
          <Badge tone="neutral">{BRANCH_LABEL[rust.branch]}</Badge>
        </div>
        <div className="rpresets">
          {launchPresets.map((p) => (
            <button key={p.id} type="button" className={cx('rpreset', options === p.options && 'is-active')} onClick={() => void setAndSave(p.options)}>
              <span className="rpreset-head">
                <strong>{p.name}</strong>
                <Badge tone={p.branch === 'new-engine' ? 'violet' : 'neutral'}>{BRANCH_LABEL[p.branch]}</Badge>
              </span>
              <code className="rpreset-code">{p.options || '(пусто)'}</code>
              <span className="rmuted">{p.note}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rcard">
        <div className="rcard-head">
          <h3>Твоя строка</h3>
          <div className="rrow rwrap">
            <button type="button" className="btn btn-ghost btn-sm" onClick={saveNow}>
              <Save size={15} /> Сохранить в FNTune
            </button>
            <CopyButton text={copyText} label="Скопировать" />
          </div>
        </div>
        <input
          className="rinput rmono"
          value={options}
          onChange={(e) => setOptions(e.target.value)}
          onBlur={() => void setAndSave(options)}
          placeholder="+fps.limit 141"
          spellCheck={false}
        />
        <p className="rmuted">Порядок и кавычки сохраняются как есть. После копирования: Steam → ПКМ по Rust → Свойства → Параметры запуска → вставить → закрыть окно.</p>

        {mythsInLine.length ? (
          <div className="rhint rhint-warn">
            <AlertTriangle size={16} />
            <div>
              <strong>В строке есть спорные или удалённые параметры:</strong>{' '}
              {mythsInLine.map((f) => f.flag).join(', ')}. Вреда обычно нет, но пользы ждать не стоит — подробности в таблице ниже.
            </div>
          </div>
        ) : null}
        {unityOnlyInLine.length ? (
          <div className="rhint rhint-warn">
            <AlertTriangle size={16} />
            <div>
              <strong>У тебя бета new-engine.</strong> Эти флаги Unity в ней не читаются: {unityOnlyInLine.map((f) => f.flag).join(', ')}.
            </div>
          </div>
        ) : null}
      </section>

      <section className="rcard">
        <div className="rcard-head">
          <h3>Что работает, что миф</h3>
          <span className="rmuted">по данным Facepunch, Oakmont и RustHub (декабрь 2026)</span>
        </div>
        <div className="rtable-wrap">
          <table className="rtable rtable-flags">
            <thead>
              <tr>
                <th>Параметр</th>
                <th>Вердикт</th>
                <th>Ветка</th>
                <th>Почему</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {flags.map((f) => {
                const present = currentTokens.includes(token(f.flag));
                return (
                  <tr key={f.flag} className={cx(present && 'is-used')}>
                    <td className="rmono">{f.flag}</td>
                    <td><Badge tone={KIND_TONE[f.kind]}>{FLAG_KIND_LABEL[f.kind]}</Badge></td>
                    <td className="rmuted">{BRANCH_LABEL[f.branch]}</td>
                    <td>{f.note}</td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => appendFlag(f.flag)} disabled={present} title={present ? 'Уже в строке' : 'Добавить в строку'}>
                        {present ? <Copy size={14} /> : <Plus size={14} />} {present ? 'Есть' : 'Добавить'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rcard rcard-honest">
        <h3>Коротко</h3>
        <ul className="rlist">
          <li><code>+fps.limit 141</code> — лимит кадров на 3–5 ниже герцовки монитора. 0 — без лимита.</li>
          <li><code>-cpu_priority high</code> — приоритет процесса от Facepunch. Эффект проверяй замером.</li>
          <li><code>-high</code> в списке по твоей просьбе, но это миф: ни Unity, ни Facepunch его не документируют. Вреда обычно нет.</li>
          <li>В новом движке работают флаги с двумя дефисами: <code>--vsync off</code>, <code>--window 1920x1080</code>, <code>--screen-settings fixed</code>, <code>-monitor 2</code> и команды с плюсом.</li>
          <li>Перед сменой строки просто скопируй старую — её всегда можно вернуть вставкой в Steam.</li>
        </ul>
      </section>
    </div>
  );
}
