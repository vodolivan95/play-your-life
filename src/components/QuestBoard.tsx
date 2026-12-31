import { inAndroidApp } from "../androidBridge";
import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { removeQuest, reopenQuest, restoreRemovedQuest } from "../game";
import type { GameState, Quest } from "../game";
import { focusByTask } from "../focusCore";
import { addDays, calendarItem, parseDay, reconcileCalendar } from "../tasksCalendar";
import {
  duplicateQuest,
  progressQuest,
  questCoins,
  saveCustomQuest,
  saveHabit,
  virtualRewards,
} from "../personalQuests";
import type { Habit } from "../personalQuests";
import { pluralDays } from "../goalsOverview";
import { completedInWeek, matchesTaskStatus } from "../taskSummary";
import type { QuickFilter } from "./MyTasksHeader";
import { findRoutedTask } from "../taskRoutes";
import { updateTaskSettings } from "../taskSettings";
import QuestWizard from "./QuestWizard";
import GoalTaskList from "./GoalTaskList";
import TodayTasks from "./TodayTasks";
import TaskWindow from "./TaskWindow";
import TasksSummary from "./TasksSummary";
import TasksCalendar from "./TasksCalendar";
import TasksAside from "./TasksAside";
import TickTickInbox from "./TickTickInbox";
import { TickTickCalendarTask } from "./TickTickInboxDialog";
import { TickTickContext } from "../tickTickContext";
import type { IncomingTask } from "../ticktickInbox";
import { TICKTICK_CALENDAR_REFRESH_INTERVAL_MS } from "../ticktickScheduler";
import "./QuestBoard.css";
import "./TasksAside.css";
import MyTasksHeader from "./MyTasksHeader";
import "./MyTasksHeader.css";

const AndroidTasks = import.meta.env.VITE_ANDROID_APP === 'true' ? lazy(() => import('./AndroidTasks')) : null;
const PlanningWorkspace = lazy(() => import("./PlanningWorkspace"));

export type TaskView = "workspace" | "today" | "inbox" | "list" | "calendar" | "plan" | "stats";
const modes: [TaskView, string][] = [
  ["workspace", "Мой план"],
  ["today", "Задачи на сегодня"],
  ["inbox", "Входящие"],
  ["list", "Список"],
  ["plan", "План жизни"],
];

export default function QuestBoard({
  state,
  onChange,
  ownerId,
  today,
  onCreate,
  onQuickTask,
  notify,
  initialTaskId = null,
  pendingTaskIds,
  onInitialTaskOpened,
  planContent,
  mode,
  onMode,
}: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  ownerId: string;
  today: string;
  onCreate: (q?: Partial<Quest>, clearDraft?:()=>void) => void;
  onQuickTask: () => void;
  notify: (s: string, action?: { label: string; run: () => void }) => void;
  /** Задача, которую нужно открыть сразу (например, с кнопки «Показать задачу» на главной). */
  initialTaskId?: string | null;
  pendingTaskIds?: ReadonlySet<string>;
  onInitialTaskOpened?: () => void;
  planContent?: ReactNode;
  mode: TaskView;
  onMode: (view: TaskView) => void;
}) {
  const manager = useContext(TickTickContext);
  const [form, setForm] = useState<{
      quest?: Quest;
      habit?: Habit;
      habitMode: boolean;
    } | null>(null),
    [openTask, setOpenTask] = useState<string | null>(null),
    [progress, setProgress] = useState<Quest | null>(null),
    [progressValue, setProgressValue] = useState(0),
    [celebrate, setCelebrate] = useState(''),
    [celebratedId, setCelebratedId] = useState<string>();
  const [calendarTask, setCalendarTask] = useState<{ item: IncomingTask; canAccept: boolean } | null>(null);
  const [myTasksFilter, setMyTasksFilter] = useState<QuickFilter>("all");
  const [myTasksSearch, setMyTasksSearch] = useState("");
  const [unavailableTask, setUnavailableTask] = useState(false);
  const routedTaskId = initialTaskId ? findRoutedTask(state.quests, initialTaskId, ownerId)?.id ?? null : null;
  useEffect(() => {
    if (!initialTaskId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setOpenTask(routedTaskId);
      setUnavailableTask(!routedTaskId);
      onInitialTaskOpened?.();
    });
    return () => { cancelled = true; };
  }, [initialTaskId, onInitialTaskOpened, routedTaskId]);
  const quests = state.quests.filter((q) => (!q.ownerId || q.ownerId === ownerId) && !q.planning?.archivedAt);
  const counts = {
    today: quests.filter(q => matchesTaskStatus(q, 'today', today)).length,
    overdue: quests.filter(q => matchesTaskStatus(q, 'overdue', today)).length,
    completed: quests.filter(q => matchesTaskStatus(q, 'completed', today)).length,
    undated: quests.filter(q => matchesTaskStatus(q, 'undated', today)).length,
  };
  const completedWeek = completedInWeek(quests, today).length;
  const search = myTasksSearch.trim().toLocaleLowerCase("ru-RU");
  const visibleMyTasks = quests.filter(q => {
    if (search && !q.name.toLocaleLowerCase("ru-RU").includes(search)) return false;
    if (myTasksFilter === "all") return true;
    if (myTasksFilter === "inbox") return !q.goalId;
    if (myTasksFilter === "week") {
      const item = calendarItem(q);
      return !!item && (item.spanStartDay ?? item.day) <= addDays(today, 6) && (item.spanEndDay ?? item.day) >= today;
    }
    return matchesTaskStatus(q, myTasksFilter, today);
  });
  const connected = Boolean(
    manager?.connection && manager.connected && state.profile.mode !== "demo",
  );
  const cachedCalendar = Boolean(manager?.offline && manager.restoreBlocked && state.profile.mode !== "demo");
  const managerRef = useRef(manager);
  useEffect(() => { managerRef.current = manager; }, [manager]);
  useEffect(() => {
    if (mode !== "calendar" || !connected) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let reading = false;
    const read = async () => {
      if (stopped || reading) return;
      clearTimeout(timer);
      const current = managerRef.current;
      let busy = current?.busy;
      if (current && !busy && !current.dirty && navigator.onLine && document.visibilityState === "visible") {
        reading = true;
        try { busy = !await current.loadIncoming(true); } finally { reading = false; }
      }
      if (!stopped) timer = setTimeout(read, busy ? 1000 : TICKTICK_CALENDAR_REFRESH_INTERVAL_MS);
    };
    timer = setTimeout(read, 0);
    window.addEventListener("focus", read);
    window.addEventListener("online", read);
    window.addEventListener("pyl-app-resume", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", read);
      window.removeEventListener("online", read);
      window.removeEventListener("pyl-app-resume", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [mode, connected]);
  const calendar = mode === "calendar" && (connected || cachedCalendar) && manager
    ? reconcileCalendar(quests, manager.connection?.links ?? {}, connected ? manager.linkedCalendar : new Map(), manager.calendarTasks)
    : { local: quests, remote: [] };
  const calendarEntries = calendar.remote;
  function apply(action: (s: GameState) => GameState, message: string) {
    onChange(action(state));
    notify(message);
  }
  function startProgress(q: Quest) {
    setProgress(q);
    setProgressValue(q.currentValue ?? 0);
  }
  function finish(q: Quest, value: number) {
    try {
      const next = progressQuest(state, q.id, value, ownerId);
      onChange(next);
      if (!q.done && next.quests.find((i) => i.id === q.id)?.done) {
        setCelebratedId(q.id);
        if (q.rewardClaimed) setCelebrate("Задача снова отмечена выполненной. Награда повторно не начислена.");
        else {
          const item = virtualRewards.find((i) => i.id === q.virtualRewardId);
          setCelebrate(
            state.completed === 0
              ? "🏆 Первый шаг! Твоя первая задача выполнена!"
              : `✓ +${next.xp - state.xp} XP · +${questCoins(q)} лайфкоинов${item ? " · " + item.icon + " " + item.name : ""}`,
          );
        }
      } else notify("Прогресс сохранён");
      setProgress(null);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function duplicateQuestFlow(q: Quest) {
    try {
      apply((s) => duplicateQuest(s, q.id, ownerId), `«${q.name}» продублирована`);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function deleteQuest(q: Quest) {
    if (
      window.confirm(
        "Удалить задачу? История и текущий прогресс этой задачи будут удалены.",
      )
    ) {
      setOpenTask(null);
      onChange(current => removeQuest(current, q.id));
      notify('Задача удалена', { label: 'Отменить', run: () => onChange(current => restoreRemovedQuest(current, q)) });
    }
  }
  const syncAction = mode !== "plan" && connected && manager && (
    <button type="button" className="secondary-button pyl-tasks-sync"
      aria-label={mode === "calendar" ? "Синхронизировать календарь с TickTick" : "Синхронизировать задачи с TickTick"}
      title={mode === "calendar" ? "Обновить связанные задачи и календарные записи TickTick" : "Сверить статусы и сроки связанных задач"}
      disabled={manager.busy || manager.dirty || manager.offline}
      onClick={() => void (mode === "calendar" ? manager.refreshAll() : manager.sync())}
    >{manager.busy ? "Синхронизация…" : mode === "calendar" ? "Обновить календарь" : "Синхронизировать"}</button>
  );
  const actions = (
    <div className="pyl-tasks-actions">
          {mode !== "plan" && <button className="primary-button" onClick={() => onCreate()}>＋ Новая задача</button>}
          <button type="button" className="text-button app-quick-task" onClick={onQuickTask}>Быстрая задача</button>
          {syncAction}
        </div>
  );
  const standalone = inAndroidApp && mode === "calendar";
  return (
    <div className="pyl-quest-board">
      {AndroidTasks && mode !== 'calendar' ? (
        <Suspense fallback={<p role="status">Загрузка задач…</p>}>
          <AndroidTasks key={ownerId} {...{state, ownerId, quests, today, onChange, onCreate, onQuickTask,
            notify, pendingTaskIds, planContent, mode, onMode, connected}} onOpen={setOpenTask}
            toggle={q => {
              if (q.done) apply(s => reopenQuest(s, q.id), 'Отметка снята. Награда сохранена.');
              else if ((q.targetValue ?? 1) > 1) startProgress(q);
              else finish(q, 1);
            }}
          />
        </Suspense>
      ) : <>
      {!standalone && <header className="pyl-tasks-head">
        {mode !== "calendar" && <details className="my-tasks-legacy-modes" open><summary>Список · режимы</summary><nav className="pyl-quest-modes" aria-label="Раздел">
          {[
            { label: 'Списки задач', items: modes.slice(0, 3) },
            { label: 'Представление', items: modes.slice(3) },
          ].map(group => (
            <div key={group.label} role="group" aria-label={group.label} className="pyl-quest-mode-group">
              {group.items.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={mode === id} onClick={() => onMode(id)}>
                  {label}
                  {id === "today" && counts.today ? <b className="pyl-tasks-badge">{counts.today}</b> : null}
                  {id === "inbox" && manager?.incoming.length ? <b className="pyl-tasks-badge">{manager.incoming.length}</b> : null}
                </button>
              ))}
            </div>
          ))}
        </nav></details>}
        {actions}
      </header>}
      {unavailableTask && <div className="pyl-tasks-empty">
        <p role="status">Не удалось открыть задачу по этой ссылке.</p>
        <button type="button" className="text-button" onClick={() => setUnavailableTask(false)}>Понятно</button>
      </div>}
      {mode === "plan" ? planContent : <>
      {mode === "list" && <MyTasksHeader filter={myTasksFilter} onFilter={setMyTasksFilter} search={myTasksSearch} onSearch={setMyTasksSearch} counts={counts} completedWeek={completedWeek} onPlan={() => onMode("plan")} />}
      {(mode === "list" || mode === "inbox") && <TasksSummary quests={quests} today={today} />}
      <div className={`pyl-tasks-layout${standalone ? " cal-standalone" : mode === "workspace" ? " is-planning" : ""}`}>
      <div className="pyl-tasks-main">
      {mode === "workspace" && <Suspense fallback={<p>Загрузка плана…</p>}><PlanningWorkspace state={state} ownerId={ownerId} today={today} onChange={onChange} onOpen={setOpenTask} notify={notify} /></Suspense>}
      {mode === "today" && (
        <><TodayTasks
          state={state}
          quests={quests}
          pendingTaskIds={pendingTaskIds}
          today={today}
          ownerId={ownerId}
          onOpen={setOpenTask}
          onChange={onChange}
          onCreate={initial => onCreate(initial ?? { dueAt: today })}
          onComplete={q => (q.targetValue ?? 1) > 1 ? startProgress(q) : finish(q, 1)}
          onMove={(q, day) => {
            try {
              const days = Math.round((parseDay(day).getTime() - parseDay(today).getTime()) / 86400000);
              if (!days) return;
              const current=state.quests.find(item=>item.id===q.id);
              if(!current || current.done || current.wontDo || current.planning?.archivedAt || current.startsAt!==q.startsAt || current.dueAt!==q.dueAt || pendingTaskIds?.has(q.id)) {
                notify('Задача уже изменилась. Проверьте расписание.'); return;
              }
              onChange(updateTaskSettings(state, q.id, { shiftDays: days }));
              notify(`Задача перенесена на ${new Date(`${day}T12:00:00`).toLocaleDateString('ru-RU')}`);
            } catch (error) { notify((error as Error).message); }
          }}
        /><TasksSummary quests={quests} today={today} /></>
      )}
      {mode === "inbox" &&
        (connected ? (
          <TickTickInbox state={state} onChange={onChange} />
        ) : (
          <p className="pyl-tasks-empty">
            TickTick не подключён. Подключи его в профиле, и новые задачи из
            твоих списков появятся здесь.
          </p>
        ))}
      {mode === "list" && (
        <GoalTaskList key={ownerId} ownerId={ownerId}
          pendingTaskIds={pendingTaskIds}
          state={state}
          quests={visibleMyTasks}
          statusFilter={myTasksFilter === "all" || myTasksFilter === "inbox" || myTasksFilter === "week" ? undefined : myTasksFilter}
          today={today}
          onOpen={setOpenTask}
          onChange={onChange}
        />
      )}
      {mode === "calendar" && (
        <TasksCalendar key={ownerId}
          labels={state.taskLabels}
          focusTotals={focusByTask(state)}
          onSchedule={(q,day,start,end) => {
            const previous = calendarItem(q)?.day;
            const patch = previous ? {shiftDays:(Date.parse(day)-Date.parse(previous))/86400000}
              : start && end ? {startsAt: day+'T'+start, dueAt:day+'T'+end} : {dueAt:day};
            const assign = (s: GameState) => {
              const task = s.quests.find(item=>item.id===q.id);
              if (!task || (task.ownerId && task.ownerId!==ownerId) || task.done || task.wontDo || task.planning?.archivedAt ||
                task.dueAt!==q.dueAt || task.startsAt!==q.startsAt) throw new Error('Задача уже изменилась. Проверьте расписание.');
              return updateTaskSettings(s,q.id,patch);
            };
            try {
              assign(state);
              onChange(s=>{
                try { return assign(s); }
                catch { return s; }
              });
              notify('«'+q.name+'» · '+parseDay(day).toLocaleDateString('ru-RU')+(start?' · '+start:''));
            } catch (e) { notify((e as Error).message); }
          }}
          standalone={standalone}
          syncNotice={cachedCalendar ? "Офлайн · последние загруженные записи TickTick."
            : connected && manager?.inboxError ? "Календарь не обновился. " + manager.inboxError : undefined}
          actions={standalone ? actions : undefined}
          sharedSpace={state.profile.sharedTaskSpaceId} quick={onQuickTask} syncAction={syncAction}
          goals={state.goals}
          onAdd={day => onCreate({ dueAt: day })}
          onComplete={q => (q.targetValue ?? 1) > 1 ? startProgress(q) : finish(q, 1)}
          pendingTaskIds={pendingTaskIds}
          quests={calendar.local}
          today={today}
          ownerId={ownerId}
          onCreate={(day, start, end) => onCreate({ startsAt: `${day}T${start}`, dueAt: `${day}T${end}` })}
          incoming={calendarEntries}
          onOpenIncoming={(remoteId) => {
            const item = calendarEntries.find((task) => task.remote.id === remoteId);
            if (!item) return;
            if (item.localQuestId) {
              setOpenTask(item.localQuestId);
              return;
            }
            const incomingTask = manager?.incoming.find((task) => task.remote.id === remoteId);
            setCalendarTask({ item, canAccept: Boolean(incomingTask) });
          }}
          onOpen={(q) => setOpenTask(q.id)}
          onMove={(q, days) => {
            try {
              onChange(updateTaskSettings(state, q.id, { shiftDays: days }));
              notify(`«${q.name}» перенесена на ${pluralDays(Math.abs(days))} ${days > 0 ? "вперёд" : "назад"}`);
            } catch (e) {
              notify((e as Error).message);
            }
          }}
          onResize={(q, day, start, end) => {
            try {
              const current=state.quests.find(item=>item.id===q.id);
              if (!current || current.done || current.wontDo || current.planning?.archivedAt || current.startsAt!==q.startsAt || current.dueAt!==q.dueAt) {
                notify('Задача уже изменилась. Проверьте расписание.');
                return;
              }
              onChange(updateTaskSettings(state, q.id, { startsAt: `${day}T${start}`, dueAt: `${day}T${end}` }));
            } catch (e) {
              notify((e as Error).message);
            }
          }}
        />

      )}
      </div>
      {mode !== "workspace" && !standalone && <TasksAside state={state} quests={quests} today={today} />}
      </div>
      </>}
      </>}
      {form && (
        <QuestWizard state={state}
          {...form}
          taskLabels={state.taskLabels ?? []}
          onClose={() => setForm(null)}
          onQuest={(q, labels) =>
            apply((s) => saveCustomQuest({ ...s, taskLabels: labels ?? s.taskLabels }, q, ownerId), "Задача сохранена")
          }
          onHabit={(h) =>
            apply((s) => saveHabit(s, h, ownerId), "Привычка сохранена")
          }
        />
      )}
      {calendarTask && (connected || cachedCalendar) && manager && (
        <TickTickCalendarTask
          key={calendarTask.item.remote.id}
          item={calendarTask.item}
          state={state}
          onChange={onChange}
          onClose={() => setCalendarTask(null)}
          onAccept={calendarTask.canAccept && connected && !manager.offline ? async (choice) => {
            notify(await manager.acceptIncoming(calendarTask.item.remote.id, choice));
          } : undefined}
        />
      )}
      {openTask && (!initialTaskId || routedTaskId) && findRoutedTask(state.quests, openTask, ownerId) && (
        <TaskWindow
          key={openTask}
          onOpenRelated={setOpenTask}
          ownerId={ownerId}
          taskId={openTask}
          pendingSync={pendingTaskIds?.has(openTask)}
          state={state}
          today={today}
          onChange={onChange}
          notify={notify}
          onClose={() => setOpenTask(null)}
          onAdvanced={(q) => setForm({ quest: q, habitMode: false })}
          onProgress={(q) => { setOpenTask(null); startProgress(q); }}
          onComplete={(q) => { setOpenTask(null); finish(q, q.targetValue ?? 1); }}
          onUndo={(q) => apply((s) => reopenQuest(s, q.id), "Отметка выполнения снята. Полученная награда остаётся и повторно не начислится.")}
          onDelete={deleteQuest}
          onDuplicate={duplicateQuestFlow}
        />
      )}
      {progress && (
        <div className="pyl-overlay">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="quest-progress-title"
            onSubmit={(e) => {
              e.preventDefault();
              finish(progress, progressValue);
            }}
          >
            <h2 id="quest-progress-title">{progress.name}</h2>
            <label>
              Выполнено ({progress.unit || "шагов"})
              <input
                autoFocus
                type="number"
                required
                min={progress.currentValue ?? 0}
                max={progress.targetValue ?? 1}
                step="any"
                value={progressValue}
                onChange={(e) => setProgressValue(e.target.valueAsNumber)}
              />
            </label>
            <p>
              Цель: {progress.targetValue ?? 1} {progress.unit}
            </p>
            <footer>
              <button type="button" onClick={() => setProgress(null)}>
                Отмена
              </button>
              <button className="primary-button">Сохранить прогресс</button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => finish(progress, progress.targetValue ?? 1)}
              >
                Выполнить полностью
              </button>
            </footer>
          </form>
        </div>
      )}
      {celebrate && (
        <div className="pyl-celebration" role="status">
          <span>✦</span>
          <h2>{celebrate}</h2>
          <button onClick={() => setCelebrate("")}>Продолжить →</button>
          {celebratedId && <button onClick={() => { onChange(current => reopenQuest(current, celebratedId)); setCelebrate(''); }}>Отменить выполнение</button>}
        </div>
      )}
    </div>
  );
}
