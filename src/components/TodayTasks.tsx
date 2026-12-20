import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState, Quest } from '../game';
import DayGuide from './DayGuide';
import { timeLabel } from '../dailyTools';
import { dependencyBlockers } from '../taskDependencies';
import { reminderPlan } from '../taskReminders';
import { addDays, questsForCalendarDay } from '../tasksCalendar';
import { taskContribution } from '../taskSettings';
import TaskLabelBadge from './TaskLabelBadge';
import TaskReorderList from './TaskReorderList';
import { reorderTaskList } from '../planning';
import { isBoolean, useDeviceSetting } from './useDeviceSetting';
import './GoalTaskList.css';

const short = (day: string) =>
  new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
  });

/** Вкладка «Задачи на сегодня» повторяет задачи календаря ровно за выбранный день. */
export default function TodayTasks({
  state,
  quests,
  pendingTaskIds,
  today,
  ownerId,
  onOpen,
  onChange,
  onComplete,
  onMove,
  onCreate,
}: {
  state: GameState;
  quests: Quest[];
  pendingTaskIds?: ReadonlySet<string>;
  today: string;
  ownerId: string;
  onOpen: (id: string) => void;
  onChange: Dispatch<SetStateAction<GameState>>;
  onComplete: (task: Quest) => void;
  onMove: (task: Quest, day: string) => void;
  onCreate: (initial?: Partial<Quest>) => void;
}) {
  const [showDone, setShowDone] = useDeviceSetting(`pyl-today-completed:${ownerId}`, true, isBoolean);
  const [sort, setSort] = useDeviceSetting<Sort>(`pyl-today-sort:${ownerId}`, 'time', isSort);
  const [view,setView] = useState('');
  const [moveId, setMoveId] = useState<string>();
  const weekday = new Date(`${today}T12:00:00`).getDay();
  const weekend = addDays(today, (6 - weekday + 7) % 7 || 7);
  const scheduledToday = questsForCalendarDay(quests, today);
  const scheduledIds = new Set(scheduledToday.map((task) => task.id));
  const manualOrder = quests.filter((task) => scheduledIds.has(task.id));
  const tasks = (sort === 'order' ? manualOrder : scheduledToday).filter(q => {
    if (!showDone && q.done) return false;
    const timed = q.startsAt?.includes('T') || q.dueAt?.includes('T');
    if (view === 'timed') return timed;
    if (view === 'flex') return !timed;
    if (view === 'main') return q.planning?.mainDay === today;
    if (view === 'ready') return !q.done && !dependencyBlockers(quests,q).length;
    return true;
  });
  if (sort === 'time') tasks.sort((a, b) => Number(b.planning?.mainDay === today) - Number(a.planning?.mainDay === today));
  const reorder = (sourceId: string, targetId: string, placement: 'before' | 'after' | 'end') =>
    onChange(latest => reorderTaskList(latest, tasks.map(task => task.id), sourceId, targetId, placement));

  const row = (q: Quest) => {
    const c = taskContribution(state, q);
    const schedule = timeLabel(q, today);
    const context = [c.goal?.name, c.stage?.name,
      q.subtasks?.length ? 'Пункты ' + q.subtasks.filter(s => s.done).length + '/' + q.subtasks.length : '',
      q.estimateMinutes && q.estimateMinutes + ' мин',
      !q.done && reminderPlan(q).offsets.length > 0 && 'Сигнал',
      q.priority === 'high' && (q.planning?.urgent ? 'Критичный' : 'Высокий'),
    ].filter(Boolean).join(' · ');
    const index = tasks.indexOf(q);
    return (
      <div className={q.done ? 'gtl-item is-done' : 'gtl-item'}>
        <button type="button" className="gtl-row" onClick={() => onOpen(q.id)}>
          <span className="gtl-name">
            <span>
              {q.planning?.mainDay === today ? '★ ' : q.pinned ? '📌 ' : ''}
              {q.tickTickSharedAt ? '⟳ ' : ''}
              {q.name}
            </span>
            {pendingTaskIds?.has(q.id) && <small className="gtl-pending">На устройстве · ждёт отправки</small>}
            <TaskLabelBadge labelId={q.labelId} labels={state.taskLabels} />
          </span>
          <span className="gtl-due">{schedule}{q.deadlineAt ? ` · срок ${short(q.deadlineAt)}` : ''}</span>
          {(q.targetValue ?? 1) > 1 && <span className="gtl-value">{q.currentValue ?? 0} из {q.targetValue} {q.unit}</span>}
          <span className="gtl-xp">+{c.xp} XP</span>
          {context && <small className="gtl-context">{context}</small>}
        </button>
        {q.done ? (
          <span className="gtl-ok" aria-label="Выполнено">
            ✓
          </span>
        ) : <button type="button" className="secondary-button gtl-complete" aria-label={`Выполнить: ${q.name}`} onClick={() => onComplete(q)}>✓</button>}
        {!q.done && <details className="gtl-row-tools">
          <summary aria-label={`Действия: ${q.name}`}>⋯</summary>
          <div>
            <button type="button" onClick={() => onMove(q, addDays(today, 1))}>На завтра</button>
            <button type="button" onClick={() => onMove(q, weekend)}>На выходные</button>
            <button type="button" onClick={() => setMoveId(moveId === q.id ? undefined : q.id)}>Выбрать дату</button>
            {moveId === q.id && <input type="date" aria-label={`Перенести: ${q.name}`} onChange={event => {
              if (event.currentTarget.value) { onMove(q, event.currentTarget.value); setMoveId(undefined); }
            }} />}
            <button type="button" onClick={() => onMove(q, addDays(today, 7))}>Через неделю</button>
            {sort === 'order' && <>
              <button type="button" disabled={index === 0} onClick={() => reorder(q.id, tasks[index - 1].id, 'before')}>Выше</button>
              <button type="button" disabled={index === tasks.length - 1} onClick={() => reorder(q.id, tasks[index + 1].id, 'after')}>Ниже</button>
              <button type="button" disabled={index === 0} onClick={() => reorder(q.id, tasks[0].id, 'before')}>В начало</button>
            </>}
          </div>
        </details>}
      </div>
    );
  };

  return (
    <section className="gtl gtl-today" aria-label="Задачи на сегодня">
      <div className="gtl-head">
        <h2>Задачи на сегодня</h2>
        <label className="gtl-done gtl-sort-today">Порядок
          <select aria-label="Сортировка задач на сегодня" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="time">По времени</option><option value="order">Вручную</option>
          </select>
        </label>
        <label className="gtl-done gtl-show-done">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Показывать выполненные
        </label>
      </div>
      <DayGuide quests={quests} scheduled={scheduledToday} today={today} ownerId={ownerId} open={onOpen} create={onCreate}/>
      {!!scheduledToday.length && <label className="gtl-done gtl-sort-today">Показать
        <select aria-label="Задачи дня" value={view} onChange={event => setView(event.target.value)}>
          <option value="">Все задачи дня</option><option value="main">Главные</option><option value="timed">С точным временем</option>
          <option value="flex">Без времени</option><option value="ready">Без зависимостей в ожидании</option>
        </select>
      </label>}
      {tasks.length ? (
        <div className="gtl-stage">
          <TaskReorderList
            tasks={tasks}
            label="Задачи на сегодня"
            enabled={sort === 'order'}
            onReorder={reorder}
            renderTask={row}
          />
        </div>
      ) : (
        view && scheduledToday.length ? <div className="gtl-empty">Ничего не найдено. <button className="text-button" type="button" onClick={() => setView('')}>Все задачи дня</button></div> :
        <div className="gtl-empty">
          <p>{scheduledToday.length ? 'Все задачи на сегодня выполнены.' : 'На сегодня ничего не запланировано.'}</p>
          <button type="button" className="text-button" onClick={scheduledToday.length ? () => setShowDone(true) : () => onCreate()}>
            {scheduledToday.length ? 'Показать выполненные' : 'Запланировать задачу'}
          </button>
        </div>
      )}
    </section>
  );
}
type Sort = 'time' | 'order';
const isSort = (value: unknown): value is Sort => value === 'time' || value === 'order';
