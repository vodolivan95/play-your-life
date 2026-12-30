import { validateTaskEditorFields } from './taskEditor.ts';
import { recordTaskSchedule, validTaskPlanning } from './planningData.ts';
import { validDependencyGraph } from './taskDependencies.ts';
import { validProjectImage } from './projectImage.ts';
import {
  dateKey,
  difficulties,
  syncGoalTasks,
  MAX_GOAL_CHECKPOINTS,
  GOAL_CHECKPOINT_TEXT_MAX,
  MAX_GOAL_IF_THEN_RULES,
  GOAL_IF_THEN_TEXT_MAX,
} from './game.ts';
import {
  stageMetrics,
  stageAccess,
  goalProgressValue,
} from './goalWorkspace.ts';
import type { GameState, Goal, GoalStage, Quest } from './game.ts';
export type DurationUnit = 'hours' | 'days' | 'weeks' | 'months';
export type PlanScope = 'day' | 'week' | 'month' | 'year' | 'all';
export function reorderStageTask(
  state: GameState,
  goalId: string,
  stageId: string,
  sourceId: string,
  targetId: string,
  placement: 'before' | 'after' | 'end' = 'before',
): GameState {
  const matches = (task: Quest) => task.goalId === goalId && task.stageId === stageId;
  const source = state.quests.find((task) => task.id === sourceId && matches(task));
  const target = targetId ? state.quests.find((task) => task.id === targetId && matches(task)) : undefined;
  if (!source || (targetId && !target)) return state;
  return reorderTaskList(state, state.quests.filter(matches).map((task) => task.id), sourceId, targetId, placement);
}

/** Reorder visible list members in the persisted quest sequence; an empty target puts the task last. */
export function reorderTaskList(
  state: GameState,
  listIds: readonly string[],
  sourceId: string,
  targetId: string,
  placement: 'before' | 'after' | 'end' = 'before',
): GameState {
  const ordered = listIds.filter((id, index) => listIds.indexOf(id) === index && state.quests.some((task) => task.id === id));
  const from = ordered.indexOf(sourceId);
  if (from < 0 || (placement !== 'end' && !ordered.includes(targetId)) || sourceId === targetId) return state;
  const next = [...ordered];
  next.splice(from, 1);
  const to = placement === 'end' ? next.length : next.indexOf(targetId) + (placement === 'after' ? 1 : 0);
  next.splice(to, 0, sourceId);
  if (next.every((id, index) => id === ordered[index])) return state;
  let index = 0;
  const ids = new Set(ordered);
  const tasksById = new Map(state.quests.map((task) => [task.id, task]));
  return { ...state, quests: state.quests.map((task) => ids.has(task.id) ? tasksById.get(next[index++])! : task) };
}
export function localDateTime(date = new Date()) {
  return `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
export function toISO(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Укажи корректную дату.');
  return date.toISOString();
}
/** Keep the original precision when a minute-based date input is unchanged. */
export function preserveDateInput(value: string, original?: string) {
  return original && value === localDateTime(new Date(original))
    ? original
    : toISO(value);
}
export function durationEnd(start: string, amount: number, unit: DurationUnit) {
  const date = new Date(start);
  if (
    Number.isNaN(date.getTime()) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 1200 ||
    !Number.isInteger(amount)
  )
    throw new Error('Длительность — целое число от 1 до 1200.');
  if (unit === 'hours') date.setTime(date.getTime() + amount * 3600000);
  else if (unit === 'days' || unit === 'weeks')
    date.setDate(date.getDate() + amount * (unit === 'weeks' ? 7 : 1));
  else {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + amount);
    date.setDate(
      Math.min(
        day,
        new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(),
      ),
    );
  }
  return date.toISOString();
}
export function formatDate(value?: string) {
  return value
    ? new Date(value).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Без срока';
}
export function durationLabel(startsAt?: string, dueAt?: string) {
  if (!startsAt || !dueAt) return 'Гибкий срок';
  const hours =
    (new Date(dueAt).getTime() - new Date(startsAt).getTime()) / 3600000;
  return hours < 24
    ? `${Number(hours.toFixed(1))} ч`
    : `${Math.ceil(hours / 24)} дн.`;
}
export function goalStatus(
  state: Pick<GameState, 'quests'>,
  goal: Goal,
  now = new Date(),
) {
  // До 0.62.x использовалось goal.current напрямую: для целей с этапами
  // (progressMode 'tasks') это кэш, который обновляет syncGoalTasks только
  // при завершении/удалении задачи — добавление, изменение или удаление
  // этапа его не трогает (см. goalWorkspace.ts, стр. 5.2/31.1 аудита
  // 26.10.2026, AUD-002), так что статус мог разойтись с живым прогрессом
  // на экранах, использующих goalProgressValue. goalProgressValue верна для
  // обоих режимов цели.
  // Проект на паузе: задачи не завершаются, срок и серия активности не
  // учитываются (см. комментарий к Goal.paused в game.ts) — поэтому статус
  // «на паузе» важнее просроченного срока, но завершённый проект остаётся
  // завершённым независимо от паузы.
  return goalProgressValue(state, goal) >= 100
    ? 'Достигнут'
    : goal.paused
      ? 'На паузе'
      : goal.dueAt && new Date(goal.dueAt) < now
        ? 'Срок прошёл'
        : goal.startsAt && new Date(goal.startsAt) > now
          ? 'Запланирован'
          : 'В процессе';
}
function checkRange(
  startsAt?: string,
  dueAt?: string,
  parent?: { startsAt?: string; dueAt?: string },
) {
  for (const value of [startsAt, dueAt])
    if (value && Number.isNaN(new Date(value).getTime()))
      throw new Error('Проверь даты.');
  if (startsAt && dueAt && new Date(dueAt) <= new Date(startsAt))
    throw new Error('Срок окончания должен быть позже начала.');
  if (parent?.startsAt)
    for (const value of [startsAt, dueAt])
      if (value && new Date(value) < new Date(parent.startsAt))
        throw new Error('Задача или этап не могут начинаться до начала проекта.');
  if (parent?.dueAt)
    for (const value of [startsAt, dueAt])
      if (value && new Date(value) > new Date(parent.dueAt))
        throw new Error(
          'Задача или этап выходят за срок проекта. Сначала измени срок проекта.',
        );
}
export function planEvent(
  state: GameState,
  goalId: string,
  title: string,
  stageId?: string,
): GameState {
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) return state;
  const stage = goal.stages?.find((s) => s.id === stageId);
  return {
    ...state,
    events: [
      {
        id: crypto.randomUUID(),
        sphere: goal.sphere,
        title,
        xp: 0,
        date: new Date().toISOString(),
        kind: 'planning',
        goalId,
        stageId,
        goalProgress: goalProgressValue(state, goal),
        ...(stage
          ? { stageProgress: stageMetrics(state, goal, stage).progress }
          : {}),
      },
      ...state.events,
    ],
  };
}
export function saveGoal(
  state: GameState,
  input: Pick<Goal, 'name' | 'sphere' | 'target' | 'reward'> & Partial<Goal>,
): GameState {
  const existing = input.id
    ? state.goals.find((g) => g.id === input.id)
    : undefined;
  if (
    !input.name.trim() ||
    input.name.trim().length > 100 ||
    !validProjectImage(input.image) ||
    !state.spheres[input.sphere] ||
    !Number.isFinite(input.target) ||
    input.target < 1 ||
    input.target > 1000000 ||
    !Number.isFinite(input.reward) ||
    input.reward < 100 ||
    input.reward > 500
  )
    throw new Error('Проверь название, сферу, целевое значение и награду.');
  checkRange(input.startsAt, input.dueAt);
  if (existing) {
    for (const task of state.quests.filter((q) => q.goalId === existing.id))
      checkRange(task.startsAt, task.dueAt, input);
    for (const stage of existing.stages ?? [])
      checkRange(stage.startsAt, stage.dueAt, input);
    if (
      input.sphere !== existing.sphere &&
      state.quests.some((q) => q.goalId === existing.id)
    )
      throw new Error(
        'Для проекта с задачами сфера сохраняется, чтобы учёт XP оставался верным.',
      );
  }
  const mode = input.progressMode ?? existing?.progressMode ?? 'manual';
  const goal: Goal = {
    ...(existing ?? {}),
    ...input,
    id: existing?.id ?? crypto.randomUUID(),
    name: input.name.trim(),
    created: existing?.created ?? dateKey(),
    current: existing?.current ?? 0,
    rewarded: existing?.rewarded ?? false,
    target: mode === 'tasks' ? 100 : input.target,
    progressMode: mode,
  };
  if (existing && mode === 'tasks' && existing.progressMode !== 'tasks') {
    goal.current = (existing.current / existing.target) * 100;
    goal.manualProgress = {
      current: existing.current,
      target: existing.target,
    };
  }
  if (existing && mode === 'manual' && existing.progressMode === 'tasks') {
    goal.current = existing.manualProgress?.current ?? 0;
    goal.target = input.target;
  }
  if (mode === 'manual' && goal.current > goal.target)
    throw new Error(
      'Целевое значение не может быть меньше уже достигнутого прогресса.',
    );
  let next: GameState = {
    ...state,
    goals: existing
      ? state.goals.map((g) => (g.id === goal.id ? goal : g))
      : [...state.goals, goal],
    mainGoalId: state.mainGoalId ?? goal.id,
  };
  if (mode === 'tasks') next = syncGoalTasks(next, goal.id);
  if (existing)
    next = planEvent(
      next,
      goal.id,
      existing.dueAt !== goal.dueAt || existing.startsAt !== goal.startsAt
        ? 'Изменён срок проекта'
        : 'Изменены настройки проекта',
    );
  return next;
}
function findGoal(state: GameState, goalId: string): Goal {
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error('Проект не найден.');
  return goal;
}
/** Контрольная точка — измеримый промежуточный результат проекта, отдельно от этапов и задач. */
export function addGoalCheckpoint(
  state: GameState,
  goalId: string,
  text: string,
): GameState {
  const goal = findGoal(state, goalId);
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > GOAL_CHECKPOINT_TEXT_MAX)
    throw new Error('Проверь текст контрольной точки.');
  const checkpoints = goal.checkpoints ?? [];
  if (checkpoints.length >= MAX_GOAL_CHECKPOINTS)
    throw new Error(`Не больше ${MAX_GOAL_CHECKPOINTS} контрольных точек на проект.`);
  return {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            checkpoints: [
              ...checkpoints,
              { id: crypto.randomUUID(), text: trimmed, done: false },
            ],
          }
        : g,
    ),
  };
}
export function toggleGoalCheckpoint(
  state: GameState,
  goalId: string,
  checkpointId: string,
): GameState {
  const goal = findGoal(state, goalId);
  if (!goal.checkpoints?.some((c) => c.id === checkpointId))
    throw new Error('Контрольная точка не найдена.');
  return {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            checkpoints: g.checkpoints!.map((c) =>
              c.id === checkpointId ? { ...c, done: !c.done } : c,
            ),
          }
        : g,
    ),
  };
}
export function removeGoalCheckpoint(
  state: GameState,
  goalId: string,
  checkpointId: string,
): GameState {
  const goal = findGoal(state, goalId);
  if (!goal.checkpoints?.some((c) => c.id === checkpointId))
    throw new Error('Контрольная точка не найдена.');
  return {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? { ...g, checkpoints: g.checkpoints!.filter((c) => c.id !== checkpointId) }
        : g,
    ),
  };
}
/** Правило «Если — То» (implementation intentions) — заранее решённая реакция на препятствие. */
export function addGoalIfThenRule(
  state: GameState,
  goalId: string,
  ifText: string,
  thenText: string,
): GameState {
  const goal = findGoal(state, goalId);
  const trimmedIf = ifText.trim();
  const trimmedThen = thenText.trim();
  if (
    !trimmedIf ||
    !trimmedThen ||
    trimmedIf.length > GOAL_IF_THEN_TEXT_MAX ||
    trimmedThen.length > GOAL_IF_THEN_TEXT_MAX
  )
    throw new Error('Проверь текст правила «Если — То».');
  const rules = goal.ifThenRules ?? [];
  if (rules.length >= MAX_GOAL_IF_THEN_RULES)
    throw new Error(`Не больше ${MAX_GOAL_IF_THEN_RULES} правил «Если — То» на проект.`);
  return {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            ifThenRules: [
              ...rules,
              { id: crypto.randomUUID(), ifText: trimmedIf, thenText: trimmedThen },
            ],
          }
        : g,
    ),
  };
}
export function removeGoalIfThenRule(
  state: GameState,
  goalId: string,
  ruleId: string,
): GameState {
  const goal = findGoal(state, goalId);
  if (!goal.ifThenRules?.some((r) => r.id === ruleId))
    throw new Error('Правило не найдено.');
  return {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? { ...g, ifThenRules: g.ifThenRules!.filter((r) => r.id !== ruleId) }
        : g,
    ),
  };
}
export function saveStage(
  state: GameState,
  goalId: string,
  input: Omit<GoalStage, 'id'> & { id?: string },
): GameState {
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal || !input.name.trim() || input.name.length > 100)
    throw new Error('Укажи название этапа.');
  if (input.id && !goal.stages?.some((s) => s.id === input.id))
    throw new Error('Этап не найден в этом проекте.');
  if (input.prerequisiteId) {
    const visited = new Set([input.id]);
    let id: string | undefined = input.prerequisiteId;
    while (id) {
      if (visited.has(id))
        throw new Error('Этапы не могут зависеть друг от друга по кругу.');
      visited.add(id);
      const prior = goal.stages?.find((s) => s.id === id);
      if (!prior) throw new Error('Предыдущий этап не найден в этом проекте.');
      id = prior.prerequisiteId;
    }
  }
  checkRange(input.startsAt, input.dueAt, goal);
  if (input.id)
    for (const task of state.quests.filter(
      (q) => q.goalId === goalId && q.stageId === input.id,
    ))
      checkRange(task.startsAt, task.dueAt, {
        startsAt: input.startsAt ?? goal.startsAt,
        dueAt: input.dueAt ?? goal.dueAt,
      });
  const old = goal.stages?.find((s) => s.id === input.id);
  const stage = {
    ...old,
    ...input,
    createdAt: old ? old.createdAt : new Date().toISOString(),
    id: input.id ?? crypto.randomUUID(),
    name: input.name.trim(),
  };
  const next: GameState = {
    ...state,
    goals: state.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            stages: input.id
              ? (g.stages ?? []).map((s) => (s.id === stage.id ? stage : s))
              : [...(g.stages ?? []), stage],
          }
        : g,
    ),
  };
  // Регрессия аудита 27.10.2026 (AUD-006, вторая волна AUD-002): goal.current —
  // кэш, который раньше обновлял только syncGoalTasks() при выполнении/удалении
  // задачи. Добавление или правка самого этапа меняли живой goalProgressValue()
  // (например, цель была на 100% по старым этапам, а новый пустой этап под
  // планирование сразу снижает реальный процент), но кэш оставался прежним —
  // и isGoalDone()/карточки целей/карта плана/месячный отчёт, которые читают
  // goal.current напрямую, продолжали показывать старое значение. Синхронизируем
  // здесь же, сразу после правки этапов, как это уже делает saveTask().
  return planEvent(
    syncGoalTasks(next, goalId),
    goalId,
    old
      ? old.dueAt !== stage.dueAt || old.startsAt !== stage.startsAt
        ? 'Изменён срок этапа'
        : `Изменён этап: ${stage.name}`
      : `Добавлен этап: ${stage.name}`,
    stage.id,
  );
}
export function removeStage(
  state: GameState,
  goalId: string,
  stageId: string,
): GameState {
  // См. комментарий в saveStage() выше (AUD-006) — удаление этапа тоже должно
  // обновлять кэш goal.current, иначе цель может «зависнуть» показанной как
  // достигнутая (или наоборот) после удаления этапа, который на самом деле
  // решал исход goalProgressValue().
  return syncGoalTasks(
    {
      ...state,
      goals: state.goals.map((g) =>
        g.id === goalId
          ? {
              ...g,
              stages: (g.stages ?? [])
                .filter((s) => s.id !== stageId)
                .map((s) =>
                  s.prerequisiteId === stageId
                    ? { ...s, prerequisiteId: undefined }
                    : s,
                ),
            }
          : g,
      ),
      quests: state.quests.map((q) =>
        q.goalId === goalId && q.stageId === stageId
          ? { ...q, stageId: undefined }
          : q,
      ),
    },
    goalId,
  );
}
export function saveTask(
  state: GameState,
  input: Pick<Quest, 'name' | 'sphere' | 'difficulty'> & Partial<Quest>,
  options: { allowOutsidePlanRange?: boolean } = {},
): GameState {
  const existing = input.id
    ? state.quests.find((q) => q.id === input.id)
    : undefined;
  const goal = input.goalId
    ? state.goals.find((g) => g.id === input.goalId)
    : undefined;
  if (
    !input.name.trim() ||
    input.name.length > 100 ||
    !state.spheres[input.sphere] ||
    !(input.difficulty in difficulties)
  )
    throw new Error('Проверь название, сферу и сложность задачи.');
  if (input.goalId && !goal) throw new Error('Проект не найден.');
  if (input.labelId && !state.taskLabels?.some((label) => label.id === input.labelId))
    throw new Error('Метка задачи не найдена.');
  const stage = input.stageId
    ? goal?.stages?.find((s) => s.id === input.stageId)
    : undefined;
  if (input.stageId && !stage) throw new Error('Этап не найден.');
  if (
    input.weight !== undefined &&
    (!Number.isFinite(input.weight) || input.weight <= 0 || input.weight > 1000)
  )
    throw new Error('Вес задачи — от 0 до 1000, не включая 0.');
  // A date changed in TickTick is the task's current plan, even if the project
  // or stage window has not yet been extended to match it. Manual edits still
  // enforce those parent windows; the sync path opts into the exception.
  checkRange(
    input.startsAt,
    input.dueAt,
    options.allowOutsidePlanRange ? undefined : goal,
  );
  if (stage && !options.allowOutsidePlanRange)
    checkRange(input.startsAt, input.dueAt, {
      startsAt: stage.startsAt ?? goal?.startsAt,
      dueAt: stage.dueAt ?? goal?.dueAt,
    });
  if (
    input.estimateMinutes !== undefined &&
    (!Number.isFinite(input.estimateMinutes) ||
      input.estimateMinutes < 1 ||
      input.estimateMinutes > 43200)
  )
    throw new Error('Длительность задачи — от 1 минуты до 30 дней.');
  if (
    existing &&
    (existing.rewardLocked || (existing.currentValue ?? 0) > 0) &&
    (input.difficulty !== existing.difficulty ||
      (goal?.sphere ?? input.sphere) !== existing.sphere ||
      (input.rewardCoins ?? existing.rewardCoins) !== existing.rewardCoins ||
      (input.virtualRewardId ?? existing.virtualRewardId) !==
        existing.virtualRewardId)
  )
    throw new Error(
      'После начала прогресса награда, сложность и сфера зафиксированы.',
    );
  if (existing?.done)
    throw new Error(
      'Выполненная задача остаётся в истории; добавь новую для следующего действия.',
    );
  const task: Quest = {
    ...existing,
    ...input,
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    id: existing?.id ?? input.id ?? crypto.randomUUID(),
    name: input.name.trim(),
    sphere: goal?.sphere ?? input.sphere,
    done: false,
    xp: difficulties[input.difficulty as keyof typeof difficulties],
    difficulty: input.difficulty,
  };
  if (task.repeat && !task.startsAt && !task.dueAt) {
    task.dueAt = dateKey();
    checkRange(task.startsAt, task.dueAt, options.allowOutsidePlanRange ? undefined : goal);
    if(stage && !options.allowOutsidePlanRange) checkRange(task.startsAt, task.dueAt, { startsAt: stage.startsAt ?? goal?.startsAt, dueAt: stage.dueAt ?? goal?.dueAt });
  }
  validateTaskEditorFields(task, !options.allowOutsidePlanRange);
  if (!validTaskPlanning(task.planning)) throw new Error('Проверь настройки планирования задачи.');
  let next: GameState = {
    ...state,
    quests: existing
      ? state.quests.map((q) => (q.id === task.id ? task : q))
      : [...state.quests, task],
  };
  if (input.planning !== undefined && !validDependencyGraph(next.quests)) throw new Error('Связь создаёт цикл зависимостей.');
  if (existing?.goalId && existing.goalId !== task.goalId)
    next = syncGoalTasks(next, existing.goalId);
  if (task.goalId) next = syncGoalTasks(next, task.goalId);
  if (task.goalId)
    next = planEvent(
      next,
      task.goalId,
      existing
        ? `Изменена задача: ${task.name}`
        : `Добавлена задача: ${task.name}`,
      task.stageId,
    );
  return recordTaskSchedule(next, existing, task);
}
export function deleteGoal(state: GameState, id: string): GameState {
  return {
    ...state,
    hasCompletedGoal:
      state.hasCompletedGoal || state.goals.some((g) => g.rewarded),
    goals: state.goals.filter((g) => g.id !== id),
    mainGoalId: state.mainGoalId === id ? null : state.mainGoalId,
    quests: state.quests.map((q) =>
      q.goalId === id ? { ...q, goalId: undefined, stageId: undefined } : q,
    ),
  };
}
export function periodBounds(scope: PlanScope, anchor: string) {
  const start = new Date(`${anchor}T00:00:00`);
  if (Number.isNaN(start.getTime())) throw new Error('Выбери дату плана.');
  const end = new Date(start);
  if (scope === 'week') {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end.setTime(start.getTime());
    end.setDate(end.getDate() + 7);
  } else if (scope === 'month') {
    start.setDate(1);
    end.setTime(start.getTime());
    end.setMonth(end.getMonth() + 1);
  } else if (scope === 'year') {
    start.setMonth(0, 1);
    end.setTime(start.getTime());
    end.setFullYear(end.getFullYear() + 1);
  } else end.setDate(end.getDate() + 1);
  return { start, end };
}
export function periodItems(
  state: GameState,
  scope: PlanScope,
  anchor: string,
) {
  const { start, end } = periodBounds(scope, anchor);
  const overlaps = (item: { startsAt?: string; dueAt?: string }) => {
    if (scope === 'all') return true;
    if (!item.startsAt && !item.dueAt) return false;
    const from = new Date(item.startsAt ?? item.dueAt!),
      to = new Date(item.dueAt ?? item.startsAt!);
    return from < end && to >= start;
  };
  const goals = state.goals.filter(overlaps);
  const tasks = state.quests
    .filter((q) => !q.planning?.archivedAt && !q.wontDo && overlaps(q))
    .sort((a, b) =>
      (a.startsAt ?? a.dueAt ?? '9999').localeCompare(
        b.startsAt ?? b.dueAt ?? '9999',
      ),
    );
  return {
    goals,
    tasks,
    unscheduled: state.quests.filter((q) => !q.done && !q.wontDo && !q.planning?.archivedAt && !q.startsAt && !q.dueAt),
    hours:
      tasks
        .filter((q) => !q.done)
        .reduce((sum, q) => sum + (q.estimateMinutes ?? 0), 0) / 60,
    start,
    end,
  };
}
export function isGoalTask(state: GameState, task: Quest): boolean {
  return Boolean(
    task.goalId && state.goals.some((goal) => goal.id === task.goalId),
  );
}
export function taskTransferText(task: Quest, state: GameState) {
  const goal = state.goals.find((g) => g.id === task.goalId);
  const stage = goal?.stages?.find((s) => s.id === task.stageId);
  return [
    task.name,
    goal ? `Проект: ${goal.name}` : '',
    stage ? `Этап: ${stage.name}` : '',
    task.startsAt ? `Начало: ${formatDate(task.startsAt)}` : '',
    task.dueAt ? `Срок: ${formatDate(task.dueAt)}` : '',
    task.estimateMinutes ? `Время: ${task.estimateMinutes} мин` : '',
    task.notes ?? '',
  ]
    .filter(Boolean)
    .join('\n');
}
export function planTransferText(tasks: Quest[], state: GameState) {
  return tasks
    .filter((q) => !q.done && isGoalTask(state, q))
    .map((q) => taskTransferText(q, state))
    .join('\n\n');
}
export function planCalendar(tasks: Quest[], state: GameState) {
  const escape = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  const stamp = (s: string) =>
    new Date(s)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PLAY YOUR LIFE//Life plan//RU',
    'CALSCALE:GREGORIAN',
  ];
  for (const task of tasks.filter((q) => !q.done && (q.startsAt || q.dueAt))) {
    const start = task.startsAt ?? task.dueAt!;
    const end =
      task.dueAt && task.dueAt !== start
        ? task.dueAt
        : new Date(
            new Date(start).getTime() + (task.estimateMinutes ?? 30) * 60000,
          ).toISOString();
    lines.push(
      'BEGIN:VEVENT',
      `UID:${task.id}@play-your-life`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escape(task.name)}`,
      `DESCRIPTION:${escape(taskTransferText(task, state))}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  // RFC 5545: fold lines at 75 UTF-8 octets, without splitting characters.
  const encoder = new TextEncoder();
  return (
    lines
      .map((line) => {
        let folded = '',
          column = 0;
        for (const char of line) {
          const bytes = encoder.encode(char).length;
          if (column + bytes > 75) {
            folded += '\r\n ';
            column = 1;
          }
          folded += char;
          column += bytes;
        }
        return folded;
      })
      .join('\r\n') + '\r\n'
  );
}

export function moveStage(
  state: GameState,
  goalId: string,
  stageId: string,
  position: number,
) {
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error('Проект не найден.');
  const stages = [...(goal.stages ?? [])];
  const index = stages.findIndex((s) => s.id === stageId);
  if (
    index < 0 ||
    !Number.isInteger(position) ||
    position < 0 ||
    position >= stages.length
  )
    throw new Error('Проверь порядок этапов.');
  const [stage] = stages.splice(index, 1);
  stages.splice(position, 0, stage);
  return planEvent(
    {
      ...state,
      goals: state.goals.map((g) => (g.id === goalId ? { ...g, stages } : g)),
    },
    goalId,
    'Изменён порядок этапов',
    stageId,
  );
}
export function duplicateStage(
  state: GameState,
  goalId: string,
  stageId: string,
) {
  const goal = state.goals.find((g) => g.id === goalId),
    stage = goal?.stages?.find((s) => s.id === stageId);
  if (!goal || !stage) throw new Error('Этап не найден.');
  let next = saveStage(state, goalId, {
    ...stage,
    id: undefined,
    name: `${stage.name.slice(0, 90)} (копия)`,
    status: 'planned',
    createdAt: undefined,
    completedAt: undefined,
  });
  const newStage = next.goals.find((g) => g.id === goalId)!.stages!.at(-1)!;
  for (const task of state.quests.filter(
    (q) => q.goalId === goalId && q.stageId === stageId,
  ))
    next = saveTask(next, {
      ...task,
      id: undefined,
      stageId: newStage.id,
      done: false,
      createdAt: undefined,
      currentValue: 0,
      completedAt: undefined,
      rewardClaimed: false,
      rewardClaimedAt: undefined,
      rewardLocked: false,
      tickTickSharedAt: undefined,
    });
  return next;
}
export function finishStage(state: GameState, goalId: string, stageId: string) {
  const goal = state.goals.find((g) => g.id === goalId),
    stage = goal?.stages?.find((s) => s.id === stageId);
  if (!goal || !stage) throw new Error('Этап не найден.');
  const blocked = stageAccess(state, goal, stage);
  if (blocked) throw new Error(blocked);
  if (stage.status === 'completed') return state;
  if (
    stage.completionMode !== 'manual' &&
    !stageMetrics(state, goal, stage).complete
  )
    throw new Error('Сначала выполните все обязательные задачи этапа.');
  const next = saveStage(state, goalId, {
    ...stage,
    status: 'completed',
    completedAt: new Date().toISOString(),
  });
  return planEvent(next, goalId, `Завершён этап: ${stage.name}`, stageId);
}
