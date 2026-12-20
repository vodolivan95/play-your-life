import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState, Goal, GoalStage } from '../game';
import { formatFocus } from '../focusCore';
import { resolveStage } from '../stagePrompts';
import type { StageTarget } from '../stagePrompts';
import { readReport, saveStageReport, stageSummary } from '../stageSummary';
import { MAX_MATERIAL_FILE_BYTES, updateProjectMaterial } from '../projectMaterials';
import type { ProjectMaterial } from '../projectMaterials';
import { materialFile } from '../localMaterialFiles';
import ProjectCompletionDialog from './ProjectCompletionDialog';
import Icon from './Icon';
import trophy from '../assets/stage-trophy.svg';
import './StageCompletion.css';

type Props = {
  state: GameState;
  target: StageTarget;
  ownerId: string;
  onChange: Dispatch<SetStateAction<GameState>>;
  close: () => void;
  go: (goal: string, stage?: string) => void;
  notify: (message: string) => void;
};

export default function StageCompletion(props: Props) {
  const found = resolveStage(props.state, props.target);
  return found ? <Summary {...props} {...found} /> : null;
}

function Summary({ state, goal, stage, target, ownerId, onChange, close, go, notify }: Props & { goal: Goal; stage: GoalStage }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original] = useState(() => readReport(goal, stage));
  const [report, edit] = useState(original);
  const [error, setError] = useState('');
  const [expanded, expand] = useState(false);
  const [preview, showPreview] = useState(false);
  const [project, showProject] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const data = stageSummary(state, goal, stage);
  const { next, tasks, stages } = data;
  const filePrefix = 'stage-' + stage.id + '-';
  const attachments = goal.materials?.filter(m => m.kind === 'file' && m.id.startsWith(filePrefix)) ?? [];
  const latest = useRef(state);
  useLayoutEffect(() => { latest.current = state; }, [state]);
  const viewing = data.complete && !target.automatic;
  const final = !next && data.completed === stages.length && data.projectReady && !goal.projectReview;
  const actual = formatFocus(data.actual);
  const planned = data.planned ? formatFocus(data.planned) : '—';

  useEffect(() => {
    active.current = true;
    const element = dialog.current;
    if (!project) element?.showModal();
    return () => { active.current = false; element?.close(); };
  }, [project]);

  function dismiss() {
    if (busy) return;
    if ((files.length || JSON.stringify(report) !== JSON.stringify(original)) &&
        !window.confirm('Закрыть без сохранения итогов?')) return;
    close();
  }

  async function submit(visitNext = false) {
    if (busy) return;
    const additions: ProjectMaterial[] = files.map(file => ({
      id: filePrefix + crypto.randomUUID(), kind: 'file', title: file.name.slice(0, 200),
      size: file.size, mime: file.type.slice(0, 150), starred: false, updatedAt: new Date().toISOString(),
    }));
    function apply(current: GameState) {
      const updated = saveStageReport(current, target, report);
      return additions.reduce((s, m) => updateProjectMaterial(s, goal.id, m), updated);
    }
    setError('');
    try {
      if (JSON.stringify(original) !== JSON.stringify(readReport(goal, stage)))
        throw new Error('Итоги изменились на другом устройстве. Скопируйте свой текст и откройте этап заново.');
      const updated = apply(state);
      if (files.length) {
        setBusy(true);
        for (const [i, item] of additions.entries())
          await materialFile(ownerId, goal.id, item.id, 'put', files[i]);
        if (!active.current) throw new Error('Этап уже закрыт.');
      }
      if (latest.current !== state) throw new Error('Данные обновились. Проверьте итоги и повторите сохранение.');
      onChange(current => {
        if (current === state) return updated;
        if (current.goals === state.goals && current.quests === state.quests)
          return apply(current);
        // В аккаунте изменение проверяется синхронно, до записи в облако.
        if (ownerId !== 'local') throw new Error('Проект изменился. Проверьте итоги и повторите сохранение.');
        return current;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить итоги.');
      await Promise.allSettled(additions.map(m => materialFile(ownerId, goal.id, m.id, 'delete')));
      return;
    } finally { setBusy(false); }
    if (final && !viewing) { showProject(true); return; }
    close();
    if (next && (!viewing || visitNext)) go(goal.id, next.id);
    notify(viewing ? 'Итоги этапа сохранены.' : 'Этап завершён.');
    if (!viewing) navigator.vibrate?.(35);
  }

  if (project) return <ProjectCompletionDialog state={state} goal={goal} onSave={onChange} onNotify={notify}
    onClose={() => { close(); go(goal.id); }} />;

  return <dialog ref={dialog} className="stage-finish" aria-labelledby="stage-finish-title"
    onCancel={e => { e.preventDefault(); dismiss(); }} onClick={e => { if (e.target === e.currentTarget) dismiss(); }}>
    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <div className="sf-scroll" inert={busy}>
        <header className="sf-head">
          <button type="button" className="sf-close" aria-label="Закрыть итоги" onClick={dismiss}><Icon name="close" /></button>
          <img src={trophy} alt="" width="210" height="106" />
          <h2 id="stage-finish-title">{viewing ? 'Итоги этапа' : 'Этап готов к завершению!'}</h2>
          <p><span className="sf-folder" /> {goal.name} · Этап {data.index + 1} из {stages.length}</p>
          <h3>{stage.name}</h3>
          {!data.complete && stage.completionCondition && <small>{stage.completionCondition}</small>}
        </header>
        <div className="sf-columns">
          <section aria-label="Показатели этапа">
            <div className="sf-panel sf-progress">
              <div>Общий прогресс проекта <b>{data.progress}%</b></div>
              <progress max={100} value={data.progress} aria-label="Прогресс проекта" />
              <small>{viewing ? 'Завершено' : 'После завершения'}: {data.completed} из {stages.length} этапов</small>
            </div>
            <div className="sf-stats">
              <div className="sf-panel"><Icon name="check" /><b>{data.done} из {tasks.length}</b><small>Задачи выполнены</small></div>
              <div className="sf-panel"><Icon name="clock" /><b>{actual}</b><small>Время в фокусе</small></div>
              <div className="sf-panel"><Icon name="calendar" /><b>{data.days}</b><small>Длительность</small></div>
              <div className="sf-panel"><Icon name="bolt" /><b>+{data.xp} XP</b><small>Награда за этап</small></div>
            </div>
            {data.timing && <div className={'sf-timing' + (data.late ? ' sf-late' : '')}><Icon name={data.late ? 'clock' : 'check'} size={18}/>{data.timing}</div>}
            <div className="sf-details sf-panel">
              <div><Icon name="layers" size={18}/>Фокус-сессии <strong>{data.sessions}</strong></div>
              <div><Icon name="clock" size={18}/>План / факт <strong>{planned} / {actual}</strong></div>
              <div><Icon name="trophy" size={18}/>Достижения <strong>{stage.achievementTitle || '—'}</strong></div>
              <label><Icon name="shop" size={18}/>Затраты на этап
                <input inputMode="decimal" aria-label="Затраты на этап в рублях" maxLength={16} placeholder="Указать"
                  value={report.cost} onChange={e => edit({ ...report, cost: e.target.value })}/> ₽</label>
            </div>
          </section>
          <section className="sf-panel sf-review" aria-label="Оценка и материалы">
            <div className="sf-label">Оценка результата <small>Необязательно</small></div>
            <div className="sf-rating" role="group" aria-label="Оценка результата">
              {[1,2,3,4,5].map(n => <button key={n} type="button" aria-label={n + ' из 5'} aria-pressed={report.rating === n}
                className={n <= report.rating ? 'sf-gold' : ''} onClick={() => edit({ ...report, rating: report.rating === n ? 0 : n })}>
                <Icon name="star" size={36}/>
              </button>)}
              <strong aria-live="polite">{report.rating ? report.rating + ' из 5' : '—'}</strong>
            </div>
            <label className="sf-note">Итоги этапа
              <textarea rows={2} maxLength={3000} placeholder="Что получилось? Какие выводы сделал?"
                value={report.notes} onChange={e => edit({ ...report, notes: e.target.value })} />
            </label>
            <button type="button" className="sf-panel sf-materials" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              <Icon name="attachment"/>Материалы и результаты этапа
              {attachments.length + files.length || <Icon name={expanded ? 'chevronDown' : 'plus'} size={19}/>}
            </button>
            {expanded && <div className="sf-files">
              <small>До 20 МБ на файл. Файлы доступны в материалах проекта только на этом устройстве.</small>
              {attachments.map(m => <div key={m.id}>{m.title}</div>)}
              {files.map((file, i) => <div key={i}>{file.name}<button type="button" aria-label={'Убрать ' + file.name}
                onClick={() => setFiles(current => current.filter((_, n) => n !== i))}>×</button></div>)}
              <label>＋ Добавить файлы<input type="file" multiple onChange={e => {
                const chosen = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (chosen.some(file => file.size > MAX_MATERIAL_FILE_BYTES)) return setError('Максимальный размер файла — 20 МБ.');
                setError(''); setFiles(current => [...current, ...chosen]);
              }}/></label>
            </div>}
            {next ? <button type="button" className="sf-panel sf-next" aria-expanded={preview} onClick={() => showPreview(!preview)}>
              <Icon name="flag" size={30}/><span><small>Следующий этап · {stages.indexOf(next) + 1} из {stages.length}</small>
              <b>{next.name}</b><small>{data.nextTasks}</small></span><Icon name={preview ? 'chevronDown' : 'arrow'}/>
            </button> : <div className="sf-panel sf-next"><Icon name="flag" /><span>{final ? 'Далее — итоги проекта' :
              data.completed === stages.length ? 'Все этапы пройдены' : 'Нет доступных этапов'}</span></div>}
            {next && preview && <div className="sf-preview">
              {state.quests.filter(q => q.goalId === goal.id && q.stageId === next.id).map(q => <p key={q.id}>{q.done ? '✓ ' : '• '}{q.name}</p>)}
              <button type="button" onClick={() => void submit(true)} disabled={busy}>
                {viewing ? 'Сохранить и перейти' : 'Завершить и перейти'} →</button>
            </div>}
          </section>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      <footer>
        <button type="button" disabled={busy} onClick={dismiss}>К задачам</button>
        <button type="submit" disabled={busy}><Icon name="check"/>{busy ? 'Сохраняем…' : viewing ? 'Сохранить итоги' : 'Завершить этап'}</button>
      </footer>
    </form>
  </dialog>;
}
