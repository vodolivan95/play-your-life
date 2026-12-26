import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { spheres } from '../game';
import type { GameState, Quest } from '../game';
import { calendarItem } from '../tasksCalendar';
import { taskContribution, updateTaskSettings } from '../taskSettings';
import { focusByTask, formatFocus } from '../focusCore';
import { matchesTaskStatus, type TaskStatusFilter } from '../taskSummary';
import TaskLabelBadge from './TaskLabelBadge';
import TaskReorderList from './TaskReorderList';
import { reorderTaskList } from '../planning';
import './GoalTaskList.css';
import TaskBatch from './TaskBatch';
import { applyBatch, batchActions } from '../taskBatch';
import SmartFilters from './SmartFilters';
import { initialList, smartTasks, deadlineText, type SmartList } from '../smartTasks';

const filters = [['all', 'Все'], ['game', 'Игра'], ['ticktick', 'TickTick']] as const;
const short = (day?: string) => (day ? new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : 'без срока');

export default function GoalTaskList({ initialOptions = initialList, ownerId, state, quests, today, pendingTaskIds, statusFilter, onOpen, onChange }: { initialOptions?: SmartList; ownerId: string; state: GameState; quests: Quest[]; today: string; pendingTaskIds?: ReadonlySet<string>; statusFilter?: TaskStatusFilter; onOpen: (id: string) => void; onChange: Dispatch<SetStateAction<GameState>> }) {
  const [options, setOptions] = useState(initialOptions);
  const [grouping, setGrouping] = useState<'project' | 'none' | 'sphere' | 'priority' | 'deadline' | 'source'>('project');
  const { source: filter, completed: showDone, sort } = options;
  const [picked, setPicked] = useState<string[] | null>(null);
  const [moveDay, setMoveDay] = useState(today);
  const [moveStatus, setMoveStatus] = useState('');
  const completedOnly = statusFilter === 'completed';
  const shown = smartTasks(quests, state, completedOnly ? { ...options, completed: true } : options, today);
  const selectable = shown.filter(q => !q.done && !q.wontDo).map(q => q.id);
  const visiblePicks = selectable.filter(id => picked?.includes(id));
  function changeOptions(next: SmartList) {
    setOptions(next);
    setPicked(null);
    setMoveStatus('');
  }
  const inGoal = (q: Quest) => !!q.goalId && state.goals.some((g) => g.id === q.goalId);
  const goals = state.goals.filter((g) => shown.some((q) => q.goalId === g.id));
  const groups = (() => {
    if (grouping === 'project') return [] as Array<[string, Quest[]]>;
    const map = new Map<string, Quest[]>();
    const key = (q: Quest) => grouping === 'none' ? 'Все задачи' : grouping === 'sphere' ? spheres.find(s => s.id === q.sphere)?.name ?? 'Без сферы' : grouping === 'priority' ? (q.priority ? `Приоритет ${q.priority}` : 'Без приоритета') : grouping === 'deadline' ? (calendarItem(q)?.day ?? 'Без срока') : (q.tickTickSharedAt ? 'TickTick' : 'Play Your Life');
    shown.forEach(q => { const name = key(q); map.set(name, [...(map.get(name) ?? []), q]); });
    return [...map.entries()];
  })();
  const loose = shown.filter((q) => !inGoal(q));
  const focus = focusByTask(state);
  const withoutDate = shown.filter(q => matchesTaskStatus(q, 'undated', today));
  function move(ids: string[]) {
    if (!ids.length || !/^\d{4}-\d{2}-\d{2}$/.test(moveDay)) return;
    const change = (current: GameState) => ids.reduce((result, id) => {
      const task = result.quests.find(q => q.id === id);
      if (!task || (task.ownerId && task.ownerId !== ownerId) || task.done || task.wontDo || task.planning?.archivedAt) throw new Error('В списке есть недоступная задача. Проверь выбор.');
      const day = calendarItem(task)?.day;
      const shiftDays = day ? (Date.parse(moveDay) - Date.parse(day)) / 86400000 : 0;
      return day ? shiftDays ? updateTaskSettings(result, id, { shiftDays }) : result : updateTaskSettings(result, id, { dueAt: moveDay });
    }, current);
    try {
      change(state);
      onChange(current => {
        try { return change(current); } catch { queueMicrotask(() => setMoveStatus('Список изменился. Повтори перенос.')); return current; }
      });
      setPicked(null);
      setMoveStatus(`Дата назначена · ${ids.length}`);
    } catch (error) { setMoveStatus(error instanceof Error ? error.message : 'Не удалось перенести задачи.'); }
  }
  const row = (q: Quest) => {
    const c = taskContribution(state, q);
    const focused = focus.get(q.id) ?? 0;
    const item = calendarItem(q);
    const deadline = deadlineText(q, today);
    const late = matchesTaskStatus(q, 'overdue', today);
    const goal = q.goalId ? state.goals.find(g => g.id === q.goalId) : undefined;
    const stage = goal?.stages?.find(s => s.id === q.stageId);
    const cardClass = q.wontDo ? 'gtl-item is-wontdo' : q.done ? 'gtl-item is-done' : late ? 'gtl-item is-late' : 'gtl-item';
    return (
      <div className={cardClass} data-task-id={q.id}>
        {picked && !q.done && !q.wontDo && <input type="checkbox" aria-label={`Выбрать «${q.name}»`} checked={picked.includes(q.id)} onChange={event => setPicked(event.target.checked ? [...picked, q.id] : picked.filter(id => id !== q.id))} />}
        <button type="button" className="gtl-row" onClick={() => onOpen(q.id)}>
          <span className="gtl-card-top"><span className="gtl-name"><span>{q.pinned ? '📌 ' : ''}{q.tickTickSharedAt ? '⟳ ' : ''}{q.name}</span>{pendingTaskIds?.has(q.id) && <small className="gtl-pending">На устройстве · ждёт отправки</small>}<TaskLabelBadge labelId={q.labelId} labels={state.taskLabels} />{focused > 0 && <small className="gtl-focus">⏱ {formatFocus(focused)}</small>}</span><span className="gtl-xp">+{c.xp} XP</span></span>
          <span className="gtl-card-meta">
            <span className={late ? 'gtl-due is-late' : 'gtl-due'}><i className="task-marker task-marker-deadline" />{short(item?.day)}{item?.start && " · " + item.start}{deadline && <small>{deadline}</small>}</span>
            <span className="gtl-duration"><i className="task-marker task-marker-duration" />{q.startsAt && q.dueAt ? `${q.startsAt.slice(11,16)}–${q.dueAt.slice(11,16)}` : q.estimateMinutes ? `${q.estimateMinutes} мин` : "без длительности"}</span>
            <span className="gtl-project"><i className="task-marker task-marker-project" />{goal?.name ?? "Без проекта"}{stage ? ` · ${stage.name}` : ""}</span>
          </span>
          <span className="gtl-card-tags"><small>{q.priority ? `Приоритет: ${q.priority}` : "Без приоритета"}</small><small>Сфера: {spheres.find(s => s.id === q.sphere)?.name ?? q.sphere}</small>{q.tickTickSharedAt && <small className="gtl-source">Из TickTick</small>}<small>{q.done ? "Выполнено" : q.wontDo ? "Не делаем" : late ? "Просрочено" : "Активна"}</small></span>
        </button>
        {q.wontDo ? <span className="gtl-wontdo" aria-label="Не делаем">⊘</span> : q.done ? <span className="gtl-ok" aria-label="Выполнено">✓</span> : null}
      </div>
    );
  };
  const ordered = (list: Quest[], label: string) => (
    <TaskReorderList
      tasks={list}
      label={label}
      onReorder={(sourceId, targetId, placement) => onChange((latest) => reorderTaskList(latest, list.map((task) => task.id), sourceId, targetId, placement))}
      renderTask={row}
      enabled={sort === 'manual'}
    />
  );
  return (
    <section className="gtl gtl-smart" aria-label="Задачи по проектам и этапам">
      <div className="gtl-head">
        <h2>{options.flat ? 'Единый список' : 'Задачи по проектам'}</h2>
        <div className="gtl-tools">
          <label className="gtl-done"><input type="checkbox" checked={completedOnly || showDone} disabled={completedOnly} onChange={(e) => changeOptions({ ...options, completed: e.target.checked })} /> Выполненные</label>
          <label className="gtl-done">Группировка
            <select aria-label="Группировка задач" value={grouping} onChange={(e) => setGrouping(e.target.value as typeof grouping)}>
              <option value="project">По проектам</option><option value="none">Без группировки</option><option value="sphere">По сферам</option><option value="priority">По приоритету</option><option value="deadline">По сроку</option><option value="source">По источнику</option>
            </select>
          </label>
          <label className="gtl-done">Порядок
            <select aria-label="Сортировка списка задач" value={sort} onChange={(e) => changeOptions({ ...options, sort: e.target.value })}>
              <option value="pinned">Закреплённые сверху</option><option value="manual">Вручную</option>
              <option value="time">По времени</option><option value="priority">По приоритету</option>
              <option value="estimate">Сначала короткие</option><option value="deadline">По дедлайну</option>
            </select>
          </label>
          <div className="gtl-filter" role="group" aria-label="Источник задач">
            {filters.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => changeOptions({ ...options, source: id })}>{label}</button>
            ))}
          </div>
        </div>
      </div>
      <SmartFilters ownerId={ownerId} state={state} shown={shown} value={options} change={changeOptions} changeState={onChange} />
      <div className="quick-task-actions">
        <button type="button" className="secondary-button" aria-pressed={picked !== null} onClick={() => setPicked(picked ? null : [])}>{picked ? 'Выйти из выбора' : 'Выбрать несколько'}</button>
        {picked && <><button type="button" className="secondary-button" disabled={!selectable.length}
          onClick={() => setPicked(visiblePicks.length === selectable.length ? [] : selectable)}>
          {visiblePicks.length === selectable.length && selectable.length > 0 ? 'Снять выбор' : 'Выбрать все найденные'}</button>
          <label>Перенести на <input type="date" value={moveDay} onChange={event => setMoveDay(event.target.value)} /></label><button type="button" className="primary-button" disabled={!visiblePicks.length || !moveDay} onClick={() => move(visiblePicks)}>Перенести ({visiblePicks.length})</button></>}
      </div>
      {picked && <TaskBatch tasks={shown.filter(q => visiblePicks.includes(q.id))}
        invert={() => setPicked(selectable.filter(id => !visiblePicks.includes(id)))}
        apply={(action,value) => {
          try {
            const next = applyBatch(state, ownerId, visiblePicks, action, value);
            onChange(current => {
              if (current === state) return next;
              if (current.quests !== state.quests) {
                queueMicrotask(() => setMoveStatus('Список изменился. Повтори действие.'));
                return current;
              }
              return applyBatch(current, ownerId, visiblePicks, action, value);
            });
            setPicked(null);
            setMoveStatus(batchActions[action] + ' · ' + visiblePicks.length);
          } catch (error) { setMoveStatus((error as Error).message); }
        }} />}
      {moveStatus && <p role="status">{moveStatus}</p>}
      {statusFilter !== 'undated' && withoutDate.length > 0 && <details className="gtl-goal">
        <summary>Не запланировано · {withoutDate.length}</summary>
        <label>Назначить на <input type="date" value={moveDay} onChange={event => setMoveDay(event.target.value)} /></label>
        <ul>{withoutDate.map(task => <li key={task.id}>
          <button type="button" className="text-button" onClick={() => onOpen(task.id)}>{task.name}</button>{' '}
          <button type="button" className="secondary-button" aria-label={`Назначить дату для «${task.name}»`} disabled={!moveDay} onClick={() => move([task.id])}>Назначить дату</button>
        </li>)}</ul>
      </details>}
      {!goals.length && !loose.length && <p className="gtl-empty">{quests.length ? 'Нет задач по выбранным условиям.' : 'Задач пока нет. Нажми «＋ Новая задача».'}</p>}
      {grouping !== 'project' && shown.length > 0 && <div className="gtl-custom-groups">{groups.map(([name, list]) => <details key={name} className="gtl-goal" open><summary><strong>{name}</strong> · {list.filter(q => !q.done && !q.wontDo).length} активных · {list.filter(q => q.done).length} выполнено</summary><div className="gtl-stage">{ordered(list, `Группа ${name}`)}</div></details>)}</div>}
      {grouping === 'project' && options.flat && shown.length > 0 && <div className="gtl-stage">{ordered(shown, 'Единый список')}</div>}
      {!options.flat && goals.map((goal) => {
        const sphere = spheres.find((s) => s.id === goal.sphere);
        const groups: [string, string, Quest[]][] = [
          ...(goal.stages ?? []).map((s): [string, string, Quest[]] => [s.id, s.name, shown.filter((q) => q.goalId === goal.id && q.stageId === s.id)]),
          ['', 'Без этапа', shown.filter((q) => q.goalId === goal.id && !(goal.stages ?? []).some((s) => s.id === q.stageId))],
        ];
        return (
          <article key={goal.id} className="gtl-goal">
            <h3>{sphere?.icon} {goal.name}</h3>
            {groups.filter(([, , list]) => list.length).map(([sid, name, list]) => (
              <div key={sid || 'none'} className="gtl-stage">
                <h4>{name} <small>{list.length}</small></h4>
              {ordered(list, `Задачи этапа ${name}`)}
              </div>
            ))}
          </article>
        );
      })}
      {!options.flat && loose.length > 0 && (
        <article className="gtl-goal">
          <h3>Без проекта</h3>
          <div className="gtl-stage">{ordered(loose, 'Задачи без проекта')}</div>
        </article>
      )}
    </section>
  );
}
