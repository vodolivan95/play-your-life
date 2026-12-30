import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, SetStateAction } from 'react';
import {
  spheres,
  dateKey,
  updateGoal,
} from '../game';
import type { GameState, Goal, GoalStage, Quest } from '../game';
import {
  durationLabel,
  formatDate,
  goalStatus,
  saveGoal,
  saveStage,
  saveTask,
  moveStage,
} from '../planning';
import { GoalForm, StageForm, TaskForm } from './PlanningForms';
import TickTickTransfer from './TickTickTransfer';
import { TickTickInboxContent } from './TickTickInboxDialog';
import Icon from './Icon';
import GameArt from './GameArt';
import ProjectArt from './ProjectArt';
import MonthlyFocusPicker from './MonthlyFocusPicker';
import ProjectCopyDialog from './ProjectCopyDialog';
import GoalWorkspace from './GoalWorkspace';
import QuestWizard from './QuestWizard';
import { activeGoalStage, goalProgressValue, projectControl, projectStatusLabels, stageMetrics } from '../goalWorkspace';
import { matchesTaskStatus } from '../taskSummary';
import {
  deadlineLabel,
  goalCardPace,
  goalDaysLeft,
  goalNextStep,
  isPersistentGoal,
  matchesGoalTab,
  goalSortNames,
  goalsSummary,
  isGoalDone,
  pluralDays,
  sortGoals,
} from '../goalsOverview';
import type { GoalSort } from '../goalsOverview';
import {
  MAX_MONTHLY_FOCUS,
  monthlyFocusGoals,
  toggleMonthlyFocus,
} from '../monthlyFocus';
import './GoalsOverview.css';
import { useDeviceSetting } from './useDeviceSetting';
const projectDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const projectTabs = [
  ['all', 'Все'], ['active', 'Активные'], ['persistent', 'Постоянные'],
  ['paused', 'На паузе'], ['done', 'Завершённые'],
] as const;
const shortSort: Record<GoalSort, string> = { due: 'По сроку', progress: 'По прогрессу', created: 'Новые' };
const projectViews = [['cards', 'Карточки'], ['list', 'Список'], ['board', 'Канбан']] as const;
type ProjectView = typeof projectViews[number][0];
const isProjectView = (value: unknown): value is ProjectView => projectViews.some(([id]) => id === value);
type Metric = 'open' | 'overdue';

type Editor =
  | { kind: 'goal' }
  | { kind: 'stage'; stage?: GoalStage }
  | { kind: 'task'; task?: Quest; stageId?: string }
  | { kind: 'transfer'; task?: Quest }
  | { kind: 'inbox' };
function TileIcon({
  kind,
}: {
  kind: 'target' | 'pause' | 'check' | 'list' | 'checkBadge' | 'alert' | 'stats';
}) {
  const paths = {
    target: <><path d="M2 19V6q0-2 2-2h5l3 3h8v12z" fill="#33ddff" stroke="none" /><path d="M3 10h19l-2 9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#147cf1" stroke="#52b7ff" strokeWidth="1" /><path d="m10 12 5 3-5 3z" fill="#e1faff" stroke="none" /></>,
    pause: <><rect x="7" y="5" width="4" height="14" rx="1.5" /><rect x="14" y="5" width="4" height="14" rx="1.5" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9" /></>,
    list: <><rect x="4" y="4" width="16" height="18" rx="3" fill="#b9fff0" stroke="#1cba9a" /><path d="M9 3h6v4H9z" fill="#6ba6c7" stroke="#d7efff" /><path d="m7 11 1 1 2-2m3 1h4m-10 5 1 1 2-2m3 1h4" stroke="#119a83" strokeWidth="1.5" /></>,
    stats: <><path d="M3 16h4v5H3z" fill="#35d8ff"/><path d="M10 12h4v9h-4z" fill="#359dff"/><path d="M17 8h4v13h-4z" fill="#9d67ff"/><path d="M3 11q9 0 17-8m-5 0h5v5" stroke="#bfdfff" /></>,
    checkBadge: <><rect x="4" y="4" width="16" height="16" rx="5" /><path d="M8 12.5l2.5 2.5L16 9" /></>,
    alert: <><path d="m3 7 3-3m12 0 3 3m-14 12-2 2m12-2 2 2" stroke="#ff6c78" /><circle cx="12" cy="13" r="7" fill="#d7efff" stroke="#eb4d63" /><path d="M12 9v4l3 1" stroke="#29446e" /><circle cx="19" cy="19" r="4" fill="#ffd34e" stroke="none"/><path d="M19 17v2m0 1.8v.1" stroke="#674509" strokeWidth="1.3"/></>,
  };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[kind]}
    </svg>
  );
}
export default function GoalsBoard({
  state,
  onChange,
  selectedId,
  onSelect,
  onNew,
  onNewTask,
  onNotify,
  backLabel = '← Все проекты',
  stageId,
  onSphere,
  ownerId,
}: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  selectedId: string | null;
  onSelect: (id: string | null, stageId?: string) => void;
  onNew: (persistent?: boolean) => void;
  onNewTask: () => void;
  onNotify: (message: string) => void;
  backLabel?: string;
  stageId?: string;
  ownerId: string;
  onSphere: (id: string) => void;
}) {
  const [goalFilter, setGoalFilter] = useState('active');
  const [sphereFilter, setSphereFilter] = useState('all');
  const [focusPicker, setFocusPicker] = useState(false);
  const [copySource, setCopySource] = useState<Goal | null>(null);
  const [sort, setSort] = useState<GoalSort>('due');
  const [query, setQuery] = useState('');
  const [view, setView] = useDeviceSetting<ProjectView>(`pyl-project-view:${ownerId}`, 'cards', isProjectView);
  const [metric, setMetric] = useState<Metric | null>(null);
  const [featuredOpen, setFeaturedOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const today = dateKey();
  function filterStatus(tab: string) { setMetric(null); setGoalFilter(tab); }
  function filterMetric(next: Metric) {
    setSphereFilter('all');
    setQuery('');
    setMetric(value => value === next ? null : next);
    setGoalFilter('active');
  }
  const [editor, setEditor] = useState<Editor | null>(null);
  const [taskDraft, setTaskDraft] = useState<Partial<Quest> | null>(null);
  const monthNow = new Date();
  const monthlyFocus = monthlyFocusGoals(state, monthNow);
  const currentMonthlyFocus = monthlyFocus.filter(
    (g) => !isPersistentGoal(g),
  );
  const featuredGoals = currentMonthlyFocus.filter((g) => !isGoalDone(g));
  const monthlyFocusLimitReached = monthlyFocus.length >= MAX_MONTHLY_FOCUS;
  const monthlyFocusLimitMessage = `В этом месяце уже выбрано ${MAX_MONTHLY_FOCUS} из ${MAX_MONTHLY_FOCUS} главных проектов. Сначала уберите один из них.`;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (editor) dialog.current?.showModal();
    else dialog.current?.close();
  }, [editor]);
  const goal = state.goals.find((g) => g.id === selectedId);
  const mainGoal =
    state.goals.find((g) => g.id === state.mainGoalId) ??
    state.goals.find((g) => !g.rewarded) ??
    state.goals[0];
  const tasks = state.quests.filter((q) => q.goalId === goal?.id && !!goal);
  function main(id: string) {
    onChange((s) => ({ ...s, mainGoalId: id })); onNotify('Главный проект выбран');
  }
  function toggleGoalMonthlyFocus(id: string) {
    const isMonthlyFocus = currentMonthlyFocus.some((goal) => goal.id === id);
    const shouldAdd = !isMonthlyFocus;
    try {
      if (shouldAdd && monthlyFocusLimitReached) {
        throw new Error(monthlyFocusLimitMessage);
      }
      toggleMonthlyFocus(state, id, monthNow);
    } catch (e) {
      onNotify(
        e instanceof Error ? e.message : 'Не удалось изменить главные проекты месяца.',
      );
      return;
    }
    onChange((latest) => {
      const latestFocus = monthlyFocusGoals(latest, monthNow);
      const latestSelected = latestFocus.some((goal) => goal.id === id);
      if (
        !latest.goals.some((goal) => goal.id === id) ||
        (shouldAdd && (latestSelected || latestFocus.length >= MAX_MONTHLY_FOCUS)) ||
        (!shouldAdd && !latestSelected)
      ) {
        return latest;
      }
      return toggleMonthlyFocus(latest, id, monthNow);
    });
    onNotify(
      shouldAdd
        ? 'Проект выбран главным проектом месяца.'
        : 'Проект убран из главных проектов месяца.',
    );
  }
  function togglePause(g: Goal) {
    const next = !g.paused;
    onChange((s) => saveGoal(s, { ...g, paused: next, reviewOn: next ? g.reviewOn ?? null : null }));
    onNotify(next ? 'Проект поставлен на паузу.' : 'Проект возобновлён.');
  }
  const monthlyFocusIds = new Set(currentMonthlyFocus.map((g) => g.id));
  const visibleGoals = sortGoals(
    state,
    state.goals.filter(
      (g) =>
        (sphereFilter === 'all' || g.sphere === sphereFilter) &&
        (!query.trim() || [g.name, ...(g.stages ?? []).map(stage => stage.name)]
          .some(label => label.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')))) &&
        (metric ? !isGoalDone(g) && !g.paused && state.quests.some(task =>
          task.goalId === g.id && (metric === 'overdue' ? matchesTaskStatus(task, 'overdue', today)
            : !task.done && !task.wontDo && !task.planning?.archivedAt))
          : (view === 'board' && goalFilter === 'all' ? !isPersistentGoal(g) : matchesGoalTab(g, goalFilter))) &&
        // A collapsed monthly shortlist must not hide a project from search or filters.
        (goalFilter === 'done' || view === 'board' || !!metric || !!query.trim() ||
          sphereFilter !== 'all' || !featuredOpen || !featuredGoals.some(item => item.id === g.id)),
    ),
    sort,
  );
  if (goalFilter === 'paused') {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const reviewDue = (item: Goal) => !!item.reviewOn && new Date(`${item.reviewOn}T12:00:00`) <= today;
    visibleGoals.sort((a, b) => Number(reviewDue(b)) - Number(reviewDue(a)));
  }
  const search = (isMobile: boolean) => <label className={`gl-project-search ${isMobile ? 'gl-search-mobile' : 'gl-search-wide'}`}>
    <Icon name="search" size={18} />
    <input type="search" aria-label="Поиск проектов" placeholder="Поиск проектов" value={query} onChange={e => setQuery(e.target.value)} />
  </label>;
  const summary = goalsSummary(state, state.goals);
  const activeProjectCount = state.goals.filter(g => matchesGoalTab(g, 'active')).length;
  const progress = (g: Goal) => Math.round(goalProgressValue(state, g));
  const listHeading = metric === 'overdue' ? 'Проекты с просроченными задачами' : metric === 'open' ? 'Проекты с открытыми задачами' :
    goalFilter === 'all'
      ? 'Все проекты'
      : goalFilter === 'persistent'
        ? 'Постоянные проекты'
        : goalFilter === 'paused'
        ? 'Проекты на паузе'
        : goalFilter === 'done'
          ? 'Завершённые проекты'
          : 'Активные проекты';
  function renderGoalCard(g: Goal) {
    const sphere = spheres.find((s) => s.id === g.sphere)!;
    const days = goalDaysLeft(g);
    const done = isGoalDone(g);
    const late = !done && !g.paused && days !== undefined && days < 0;
    const next = goalNextStep(state, g);
    const isMain = mainGoal?.id === g.id;
    const isMonthlyFocus = monthlyFocusIds.has(g.id);
    const pace = goalCardPace(state, g);
    const currentStage = !done && !g.paused ? activeGoalStage(state, g) : undefined;
    const stages = g.stages ?? [];
    const currentIndex = stages.findIndex(stage => stage.id === currentStage?.id);
    const nextStage = !done ? stages.slice(currentIndex + 1).find(stage =>
      stage.status !== 'paused' && !stageMetrics(state, g, stage).complete) : undefined;
    const currentTasks = state.quests.filter(q => q.goalId === g.id && !q.wontDo && !q.planning?.archivedAt);
    // «Контроль проектов» (ТЗ «Этап 3», раздел 4) — только для активных, не завершённых проектов:
    // для проекта на паузе/завершённого продвижение намеренно не отслеживается (см. Goal.paused).
    const control = !done && !g.paused ? projectControl(state, g) : undefined;
    return (
      <section
        className={`gl-card ${isMain ? 'is-main' : ''}`}
        key={g.id}
        style={{ '--gl-color': sphere.color } as CSSProperties}
      >
        <div className="gl-head">
          <span className="sphere-icon gl-icon">
            {g.image ? (
              <ProjectArt name={g.name} sphere={g.sphere} image={g.image} />
            ) : (
              <GameArt kind={g.sphere} />
            )}
          </span>
          <div className="gl-title">
            <h2>
              <button
                className="goal-title-link"
                onClick={() => onSelect(g.id)}
              >
                {g.name}
              </button>
            </h2>
            <div className="gl-tags">
              <button
                type="button"
                className={`gl-tag gl-tag-sphere ${sphereFilter === g.sphere ? 'is-active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSphereFilter(sphereFilter === g.sphere ? 'all' : g.sphere);
                }}
              >
                {sphere.name}
              </button>
              {isPersistentGoal(g) && (
                <span
                  className="gl-tag is-persistent"
                  aria-label="Категория: постоянный проект"
                >
                  ∞ Постоянный
                </span>
              )}
              <span
                className={`gl-tag ${late ? 'is-late' : ''} ${g.paused ? 'is-paused' : ''}`}
              >
                {goalStatus(state, g)}
              </span>
              {g.paused && g.reviewOn && <span className="gl-tag">Пересмотреть {new Date(`${g.reviewOn}T12:00:00`).toLocaleDateString('ru-RU')}</span>}
              {isMain && <span className="gl-tag is-main">★ Главная</span>}
              {isMonthlyFocus && (
                <span className="gl-tag is-monthly-focus">
                  ★ Главный проект месяца
                </span>
              )}
              {!g.paused && !done && <span className={`gl-pace gl-pace-${pace.tone}`}>{pace.text}</span>}
            </div>
          </div>
        </div>
        <div className="gl-card-facts">
          <div><small>Начало</small><b>{g.startsAt ? projectDate.format(new Date(g.startsAt)) : 'Не задано'}</b></div>
          <div><small>Окончание</small><b>{g.dueAt ? projectDate.format(new Date(g.dueAt)) : 'Без срока'}</b></div>
          <div className={late ? 'is-late' : undefined}><small>{late ? 'Просрочено' : 'Осталось'}</small><b>{g.paused ? 'На паузе' : !done && days !== undefined ? pluralDays(Math.abs(days)) : done ? deadlineLabel(g) : '—'}</b></div>
        </div>
        <div className="gl-card-stages">
          {([['Текущий этап', currentStage], ['Следующий этап', nextStage]] as const).map(([label, stage]) => (
            <div key={label}>
              <small>{label}</small>
              {stage ? <button type="button" className="text-button" onClick={() => onSelect(g.id, stage.id)}>{stage.name}</button>
                : <b>{done ? 'Проект завершён' : 'Не назначен'}</b>}
            </div>
          ))}
        </div>
        <div className="gl-card-bottom">
          <div className="gl-progress">
            <div className="gl-progress-label">
              <span>
                {currentTasks.filter(q => q.done).length} из {currentTasks.length} задач
              </span>
              <span>Прогресс проекта <b>{progress(g)}%</b></span>
            </div>
            <div
              className="gl-bar"
              role="progressbar"
              aria-label={`Прогресс проекта «${g.name}»`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress(g)}
            >
              <span style={{ width: `${progress(g)}%` }} />
            </div>
          </div>
          <details className="goal-controls">
            <summary aria-label="Действия проекта">⋮</summary>
            <div className="gl-control-menu">
            {next && <p className="gl-next">Следующий шаг: <b>{next.text}</b></p>}
            {control && control.status !== 'advancing' && <small>{projectStatusLabels[control.status]}</small>}
            <button type="button" className="text-button" onClick={() => setCopySource(g)}>Создать по образцу</button>
            <button
              className="text-button main-goal-button"
              aria-pressed={isMain}
              onClick={() => main(g.id)}
            >
              {isMain ? '★ Главный проект' : '☆ Сделать главным'}
            </button>
            <button
              className="text-button main-goal-button"
              aria-pressed={isMonthlyFocus}
              disabled={!isMonthlyFocus && monthlyFocusLimitReached}
              title={
                !isMonthlyFocus && monthlyFocusLimitReached
                  ? monthlyFocusLimitMessage
                  : undefined
              }
              onClick={() => toggleGoalMonthlyFocus(g.id)}
            >
              {isMonthlyFocus
                ? 'Убрать из главных проектов месяца'
                : 'Сделать главным проектом месяца'}
            </button>
            {!isMonthlyFocus && monthlyFocusLimitReached && (
              <small className="gl-monthly-focus-limit">
                {monthlyFocusLimitMessage}
              </small>
            )}
            {g.progressMode !== 'tasks' && (
              <label className="goal-input">
                Текущий прогресс
                <input
                  type="number"
                  min="0"
                  max={g.target}
                  value={g.current}
                  onChange={(e) => {
                    const next = updateGoal(
                      state,
                      g.id,
                      Number(e.target.value),
                    );
                    onChange(next);
                    if (next.xp > state.xp)
                      onNotify(
                        `Проект завершён! +${next.xp - state.xp} XP`,
                      );
                  }}
                />
              </label>
            )}
            <div className="goal-dates-summary">
              <small>
                Срок: {formatDate(g.dueAt)} ·{' '}
                {durationLabel(g.startsAt, g.dueAt)}
              </small>
            </div>
            {control && (
              <div className="goal-control-summary">
                <small>
                  Статус: {projectStatusLabels[control.status]} · последняя активность —{' '}
                  {control.lastActivity
                    ? `${control.daysSinceActivity} дн. назад`
                    : 'не зафиксирована'}
                  {!!control.daysWithoutProgress &&
                    ` · без продвижения ${control.daysWithoutProgress} дн.`}
                </small>
                <small>
                  Задачи: {control.openTasks} открыто, {control.doneTasks} выполнено
                  {control.overdueTasks > 0 && `, ${control.overdueTasks} просрочено`}
                  {control.confirmedPostponements > 0 &&
                    ` · подтверждённых переносов: ${control.confirmedPostponements}`}
                </small>
                {control.nearestDeadline && (
                  <small>Ближайший срок: {formatDate(control.nearestDeadline)}</small>
                )}
                {control.nextTask ? (
                  control.nextTaskBlockedReason && (
                    <small className="goal-control-blocked">
                      Следующий шаг заблокирован: {control.nextTaskBlockedReason}
                    </small>
                  )
                ) : (
                  <small className="goal-control-blocked">Нет следующего шага</small>
                )}
              </div>
            )}
            </div>
          </details>
          <div className="gl-card-actions">
            {!done && (
              <button
                type="button"
                className={`text-button gl-pause-toggle${g.paused ? ' is-paused' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  togglePause(g);
                }}
              >
                {g.paused ? '▶ Возобновить' : 'Ⅱ Пауза'}
              </button>
            )}
            <button
              type="button"
              className="primary-button gl-plan"
              onClick={() => onSelect(g.id)}
            >
              {done
                ? g.projectReview
                  ? 'Открыть практику'
                  : 'Завершить проект'
                : 'Открыть проект'}
              <Icon name="arrow" size={16} />
            </button>
          </div>
        </div>
      </section>
    );
  }
  function renderGoalListRow(g: Goal) {
    const sphere = spheres.find((s) => s.id === g.sphere)!;
    const days = goalDaysLeft(g);
    const done = isGoalDone(g);
    const late = !done && !g.paused && days !== undefined && days < 0;
    const currentTasks = state.quests.filter(q => q.goalId === g.id && !q.wontDo && !q.planning?.archivedAt);
    const completed = currentTasks.filter(q => q.done).length;
    const stages = g.stages ?? [];
    const currentStage = !done && !g.paused ? activeGoalStage(state, g) : undefined;
    const currentIndex = stages.findIndex(stage => stage.id === currentStage?.id);
    const nextStage = !done ? stages.slice(currentIndex + 1).find(stage => stage.status !== 'paused' && !stageMetrics(state, g, stage).complete) : undefined;
    const isMain = mainGoal?.id === g.id;
    return (
      <article className={`gl-list-row${isMain ? ' is-main' : ''}`} key={g.id} style={{ '--gl-color': sphere.color } as CSSProperties}>
        <button type="button" className="gl-list-row-main" onClick={() => onSelect(g.id)} aria-label={`Открыть проект «${g.name}»`}>
          <span className="sphere-icon gl-list-row-icon">{g.image ? <ProjectArt name={g.name} sphere={g.sphere} image={g.image} /> : <GameArt kind={g.sphere} />}</span>
          <span className="gl-list-row-copy">
            <strong>{g.name}</strong>
            <span className="gl-list-row-meta"><span className="gl-tag gl-tag-sphere">{sphere.name}</span><span className={`gl-tag ${late ? 'is-late' : ''} ${g.paused ? 'is-paused' : ''}`}>{goalStatus(state, g)}</span></span>
          </span>
        </button>
        <span className="gl-list-row-facts">
          <span><small>Срок</small><b className={late ? 'is-late' : undefined}>{g.dueAt ? projectDate.format(new Date(g.dueAt)) : 'Без срока'}</b></span>
          <span><small>Текущий этап</small><b>{currentStage?.name ?? (done ? 'Проект завершён' : 'Не назначен')}</b></span>
          <span><small>Следующий этап</small><b>{nextStage?.name ?? 'Не назначен'}</b></span>
          <span><small>Задачи</small><b>{completed} из {currentTasks.length}</b></span>
          <span><small>Прогресс</small><b>{progress(g)}%</b></span>
        </span>
        <span className="gl-list-row-progress" role="progressbar" aria-label={`Прогресс проекта «${g.name}»`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress(g)}><i style={{ width: `${progress(g)}%` }} /></span>
        <details className="goal-controls gl-list-row-menu">
          <summary aria-label={`Действия проекта «${g.name}»`}>⋮</summary>
          <div className="gl-control-menu">
            <button type="button" className="text-button" onClick={() => onSelect(g.id)}>Открыть проект</button>
            {!done && <button type="button" className="text-button" onClick={() => togglePause(g)}>{g.paused ? '▶ Возобновить' : 'Ⅱ Пауза'}</button>}
            <button type="button" className="text-button" onClick={() => setCopySource(g)}>Создать по образцу</button>
          </div>
        </details>
        <button type="button" className="primary-button gl-list-row-open" onClick={() => onSelect(g.id)}>Открыть <Icon name="arrow" size={15} /></button>
      </article>
    );
  }
  return (
    <>
      <div className="gl-topbar">
        {goal ? <button className="text-button back-link" type="button" onClick={() => onSelect(null)}>{backLabel}</button>
          : <><h1>Проекты</h1>{search(false)}</>}
        <div className="gl-topbar-actions">
          <button type="button" className="secondary-button" aria-label="Быстрая задача" onClick={onNewTask}><Icon name="plus" size={16} /> Задача</button>
          <button type="button" className="primary-button" aria-label="Новый проект" onClick={() => onNew(goalFilter === 'persistent')}><Icon name="plus" size={16} /> <span><span className="gl-wide-label">Новый </span>проект</span></button>
        </div>
      </div>
      {selectedId && !goal && <div className="panel"><h2>Проект не найден</h2><p>Проверьте ссылку или выберите проект из своей игры.</p><button className="text-button" onClick={() => onSelect(null)}>Все проекты →</button></div>}
      {!goal && (
        <div className="gl-overview">
          <div className="gl-overview-summary">
            <div className="gl-summary">
              {([
                ['target', 'blue', activeProjectCount, 'Активные проекты'],
                ['list', 'green', summary.activeOpenTasks, 'Открытые задачи'],
                ['alert', 'red', summary.overdueTasks, 'Просроченные задачи'],
              ] as const).map(([icon, color, value, label]) => (
                <button type="button" className="gl-tile gl-tile-action" key={icon}
                  aria-pressed={icon === 'target' ? !metric && goalFilter === 'active' : metric === (icon === 'list' ? 'open' : 'overdue')}
                  onClick={() => {
                    if (icon === 'target') { setQuery(''); setSphereFilter('all'); setFeaturedOpen(false); filterStatus('active'); }
                    else filterMetric(icon === 'list' ? 'open' : 'overdue');
                  }}>
                  <i className={`gl-ico is-${color}`}><TileIcon kind={icon} /></i>
                  <div><b>{value}</b><span>{label}</span></div>
                </button>
              ))}
              <button type="button" className="gl-tile gl-tile-action gl-stats-toggle" aria-label="Статистика проектов"
                aria-expanded={statsOpen} aria-controls="gl-stats-extra" onClick={() => setStatsOpen(!statsOpen)}>
                <i className="gl-ico"><TileIcon kind="stats" /></i><span>Статистика <Icon name="arrow" size={14} /></span>
              </button>
            </div>
            <div id="gl-stats-extra" hidden={!statsOpen}>
              <div className="gl-summary">
                {([
                  ['pause', 'orange', summary.paused, 'Проекты на паузе'],
                  ['check', 'purple', summary.completed, 'Завершённые проекты'],
                  ['checkBadge', 'gold', summary.completedTasksTotal, 'Всего завершено задач'],
                ] as const).map(([icon, color, value, label]) => (
                  <div className="gl-tile" key={icon}>
                    <i className={`gl-ico is-${color}`}><TileIcon kind={icon} /></i>
                    <div><b>{value}</b><span>{label}</span></div>
                  </div>
                ))}
              </div>
            </div>
          </div>

      {goalFilter !== 'done' && state.goals.length > 0 && (
        <div className="gl-featured">
          <div className="gl-featured-head">
            <div>
              <button type="button" className="text-button gl-featured-toggle" aria-expanded={featuredOpen}
                aria-controls="featured-projects" onClick={() => setFeaturedOpen(!featuredOpen)}>
                <span aria-hidden="true">⭐</span> Главные проекты месяца
                <span className="gl-featured-count">{monthlyFocus.length} из {MAX_MONTHLY_FOCUS}</span><Icon name="chevronDown" size={16} />
              </button>
            </div>
            <button type="button" className="text-button gl-featured-picker" onClick={() => setFocusPicker(true)}>Выбрать проекты</button>
          </div>
          <div id="featured-projects" hidden={!featuredOpen}>
            {featuredOpen && (featuredGoals.length > 0
              ? <div className="gl-featured-grid">{featuredGoals.map(renderGoalCard)}</div>
              : <p className="gl-featured-empty muted">Нет активных главных проектов этого месяца.</p>)}
          </div>
        </div>
      )}
      <div className="gl-filters gl-project-filters">
            <div className="tabs goal-tabs" role="group" aria-label="Статус проекта">
              {projectTabs.map(([id, name]) => (
                <button type="button" key={id} className={!metric && goalFilter === id ? 'selected' : ''}
                  aria-pressed={!metric && goalFilter === id} onClick={() => filterStatus(id)}>{name}</button>
              ))}
            </div>
            <label className="gl-mobile-status">
              <select aria-label="Статус проекта" value={metric ? 'metric' : goalFilter} onChange={e => filterStatus(e.target.value)}>
                {metric && <option value="metric" disabled>{metric === 'overdue' ? 'С просроченными' : 'С открытыми'}</option>}
                {projectTabs.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
              </select>
            </label>
            <label className="gl-picker">
              <Icon name="layers" size={17} />
              <select aria-label="Сфера проекта" value={sphereFilter} onChange={e => setSphereFilter(e.target.value)}>
                {[{ id: 'all', name: 'Все сферы' }, ...spheres].map(sp => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
              </select>
            </label>
            <label className="gl-picker">
              <Icon name="plan" size={17} />
              <select aria-label="Сортировка проектов" value={sort} onChange={e => setSort(e.target.value as GoalSort)}>
                {(Object.keys(goalSortNames) as GoalSort[]).map(id => <option key={id} value={id} title={goalSortNames[id]}>{shortSort[id]}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}
      {focusPicker && <MonthlyFocusPicker state={state} onChange={onChange} now={monthNow} onClose={() => setFocusPicker(false)} />}
      {copySource && <ProjectCopyDialog state={state} source={copySource} onClose={() => setCopySource(null)} onSave={(next, id) => {
        onChange(next);
        setCopySource(null);
        onNotify('Проект создан по образцу.');
        onSelect(id);
      }} />}
      {!goal ? (
        <div className={`gl-list gl-view-${view}`}>
          <div className="gl-list-head">
            <h3 className="gl-section-heading">{listHeading} <span className="gl-result-count">{visibleGoals.length}</span></h3>
            <button type="button" className="text-button gl-search-toggle" aria-label="Показать поиск проектов"
              aria-expanded={searchOpen} onClick={() => { if (searchOpen) setQuery(''); setSearchOpen(!searchOpen); }}><Icon name="search" size={20} /></button>
            {searchOpen && search(true)}
            <label className="gl-picker gl-view-picker">
              <select aria-label="Вид проектов" value={view} onChange={e => {
                const next = e.target.value as ProjectView;
                setView(next);
                if (next === 'board') filterStatus('all');
              }}>
                {projectViews.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </div>
          {view === 'board' && visibleGoals.length > 0 ? <div className="gl-board">
            {projectTabs.slice(1).filter(([id]) => id !== 'persistent' || goalFilter !== 'all').map(([id, label]) => {
              const goals = visibleGoals.filter(g => matchesGoalTab(g, id));
              return <section className="gl-board-lane" key={id} aria-label={label}>
                <h4>{label} <span>{goals.length}</span></h4>
                {goals.length > 0 ? goals.map(renderGoalCard) : <p className="muted">Нет проектов</p>}
              </section>;
            })}
          </div> : view === 'list' ? visibleGoals.map(renderGoalListRow) : visibleGoals.map(renderGoalCard)}
          {visibleGoals.length === 0 && (
            <div className="panel empty">
              <span>🎯</span>
              <h3>
                {query.trim() || metric || sphereFilter !== 'all' ? 'Подходящих проектов нет' : goalFilter === 'persistent'
                  ? 'Постоянных проектов пока нет'
                  : goalFilter === 'done'
                  ? 'Твои победы ещё впереди'
                  : goalFilter === 'paused'
                    ? 'Нет проектов на паузе'
                    : 'Начни с того, что важно'}
              </h3>
              <p>
                {query.trim() || metric || sphereFilter !== 'all' ? 'Попробуйте изменить поиск или фильтры.' : goalFilter === 'persistent'
                  ? 'Здесь собраны «Мои подписки» и «Однократные задачи» — они не смешиваются с обычными проектами.'
                  : goalFilter === 'paused'
                  ? 'Поставьте проект на паузу в его карточке, если сейчас не время им заниматься.'
                  : 'Поставь проект, выбери срок и добавь первый реальный шаг.'}
              </p>
            </div>
          )}
        </div>
      ) : (
        <GoalWorkspace ownerId={ownerId} key={`${goal.id}:${stageId ?? 'goal'}`} state={state} goal={goal} stageId={stageId} onChange={onChange}
          onEditGoal={() => setEditor({ kind: 'goal' })} onEditStage={stage => setEditor({ kind: 'stage', stage })}
          onAddTask={stageId => setTaskDraft({ sphere: goal.sphere, goalId: goal.id, stageId })} onEditTask={task => setEditor({ kind: 'task', task })}
          onTransfer={task => setEditor({ kind: 'transfer', task })} onInbox={() => setEditor({ kind: 'inbox' })} onNotify={onNotify} onSelect={onSelect} onSphere={onSphere} />
      )}
      <dialog
        className={editor?.kind === 'inbox' ? 'ticktick-inbox-dialog' : undefined}
        aria-label={
          editor?.kind === 'inbox'
            ? `Разобрать входящие: ${spheres.find((s) => s.id === goal?.sphere)?.name ?? ''}`
            : editor?.kind === 'stage'
            ? 'Настройка этапа'
            : editor?.kind === 'task'
              ? 'Настройка задачи'
              : editor?.kind === 'transfer'
                ? 'Подключение TickTick'
                : 'Настройка проекта'
        }
        ref={dialog}
        onCancel={() => setEditor(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setEditor(null);
        }}
      >
        <div className="dialog-content">
          <button
            className="icon-button modal-close"
            aria-label="Закрыть"
            onClick={() => setEditor(null)}
          >
            <Icon name="close" />
          </button>
          {goal && editor?.kind === 'goal' && (
            <GoalForm
              initial={goal}
              onSave={(input) => {
                onChange(saveGoal(state, input));
                setEditor(null);
                onNotify('Проект обновлён');
              }}
            />
          )}
          {goal && editor?.kind === 'stage' && (
            <StageForm
              goal={goal}
              initial={editor.stage}
              onSave={(input, position) => {
                let next = saveStage(state, goal.id, input);
                const savedId = input.id ?? next.goals.find(g => g.id === goal.id)!.stages!.at(-1)!.id;
                if (position !== undefined) next = moveStage(next, goal.id, savedId, position);
                onChange(next);
                setEditor(null);
                onNotify('Этап сохранён');
              }}
            />
          )}
          {goal && editor?.kind === 'task' && (
            <TaskForm
              onClose={() => setEditor(null)}
              state={state}
              goalId={goal.id}
              stageId={editor.stageId}
              initial={editor.task}
              onSave={(input, labels) => {
                onChange(current => saveTask({ ...current, taskLabels: labels }, input));
                setEditor(null);
                onNotify('Задача добавлена в план');
              }}
            />
          )}
          {goal && editor?.kind === 'transfer' && (
            <TickTickTransfer
              state={state}
              tasks={editor.task ? [editor.task] : tasks}
              onChange={onChange}
              onInbox={() => setEditor({ kind: 'inbox' })}
            />
          )}
          {goal && editor?.kind === 'inbox' && <TickTickInboxContent key={`${goal.id}:${stageId ?? ''}`} state={state} onChange={onChange} scope={{ sphereId: goal.sphere, goalId: goal.id, stageId }} />}
        </div>
      </dialog>
      {taskDraft && (
        <QuestWizard state={state}
          initial={taskDraft}
          taskLabels={state.taskLabels ?? []}
          onClose={() => setTaskDraft(null)}
          onQuest={(input, labels) => {
            onChange((current) => saveTask(
              { ...current, taskLabels: labels ?? current.taskLabels },
              input,
            ));
            setTaskDraft(null);
            onNotify('Задача добавлена в план');
          }}
          onHabit={() => undefined}
        />
      )}
    </>
  );
}
