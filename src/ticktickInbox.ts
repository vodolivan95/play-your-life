import { importLinks } from './attachments/ticktick.ts';
import { validTaskLabels } from './taskLabels.ts';
import { dateKey, spheres, syncGoalTasks } from './game.ts';
import type { GameState, Goal, GoalStage, Quest, TaskLabel } from './game.ts';
import { saveTask } from './planning.ts';
import {
  listKey,
  matchSphereLists,
  localFingerprint,
  remoteFields,
  remoteFingerprint,
  remotePayload,
} from './ticktick.ts';
import type { RemoteTask, TickTickConnection } from './ticktick.ts';

export type IncomingTask = {
  remote: RemoteTask;
  projectId: string;
  /** Сфера, списка которой задача содержит; подсказка для выбора. */
  sphere: string;
  /** Сфера определена по сохранённому сопоставлению списка. */
  sphereAssigned?: boolean;
  goalId?: string;
  /** Копия с тем же названием и описанием, но другим ID/датой — показать для ручной проверки. */
  possibleDuplicate?: boolean;
};
/** Контекст разбора из сферы, цели или открытого этапа. */
export type IncomingScope = {
  sphereId: string;
  goalId?: string;
  stageId?: string;
};

/** Сравниваем список, а не подсказку item.sphere: один список может быть у нескольких сфер. */
export function incomingForScope(incoming: IncomingTask[], connection: TickTickConnection, scope?: IncomingScope): IncomingTask[] {
  if (!scope) return incoming;
  const projectId = connection.sphereLists?.[scope.sphereId];
  return incoming.filter(item => item.projectId === projectId ||
    (item.sphereAssigned && item.sphere === scope.sphereId && (!item.goalId || !scope.goalId || scope.goalId === item.goalId)));
}

export type IncomingChoice = {
  linkLocalId?: string;
  labels?: TaskLabel[];
  editor?: Partial<Pick<Quest, 'name' | 'notes' | 'startsAt' | 'dueAt' | 'deadlineAt' | 'priority' | 'difficulty' | 'estimateMinutes' | 'details' | 'coverImage' | 'subtasks' | 'repeat' | 'planning' | 'rewardCoins' | 'virtualRewardId' | 'labelId' | 'tickTickSync' | 'weight' | 'required'>>;
  sphere: string;
  /** Пустая строка — одиночная задача без цели (синхронизируется так же). */
  goalId: string;
  stageId?: string;
  /**
   * Время выполнения (интервал «с … до …»), заданное при разборе — так же, как в окне уже
   * принятой задачи (0.48.5/0.48.8): день берётся из TickTick, а время можно задать здесь и
   * оно сразу уйдёт обратно в TickTick. Не заданы — время остаётся таким, какое прислал TickTick.
   */
  startsAt?: string | null;
  dueAt?: string;
};
export type IncomingAccepted = {
  state: GameState;
  connection: TickTickConnection;
  task: Quest;
  /** Тело обновления задачи в TickTick: добавляет цель, этап и служебную метку. */
  remoteUpdate: Record<string, unknown> | null;
};

const idPattern = /^[\w-]{1,100}$/;
export const maxTaskName = 100;
export const dismissedLimit = 2000;

/** Списки TickTick, выбранные для сфер, без повторов. */
export function mappedProjectIds(connection: TickTickConnection) {
  return [
    ...new Set(Object.values(connection.sphereLists ?? {}).filter(Boolean)),
  ];
}

// Ровно полночь (с учётом смещения TickTick) — это не время, а просто календарный день;
// то же правило использует iso() в src/ticktick.ts и hasTime() в src/tasksCalendar.ts.
const midnightAt = /T00:00(:00)?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
/** Дата (и время, если оно задано) задачи TickTick для показа во входящих: «28 октября» или «28 октября, 19:30». */
export function formatIncomingDate(value?: string | null): string {
  if (!value) return '';
  if (midnightAt.test(value)) {
    // Весь день — берём календарный день прямо из даты строки, без перевода через
    // часовой пояс среды: иначе смещение TickTick может сдвинуть день на соседние сутки
    // (тот же класс ошибки, что в remoteFields() src/ticktick.ts, версия 0.48.5).
    const date = new Date(`${value.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${day}, ${time}`;
}

const markerPattern = /\[PYL:([\w-]+)/;
type LocalTaskIdentity = Pick<Quest, 'name' | 'notes'> & Partial<Pick<Quest, 'distributionStatus'>>;
type LocalTaskIndex = ReadonlySet<string> | ReadonlyMap<string, LocalTaskIdentity>;
type Ownership = { gameOwned: boolean; possibleDuplicate: boolean; changedFromSource?: boolean };

function normalized(value?: string | null) {
  return (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function canLinkIncomingTask(task: Quest, connection: TickTickConnection, incoming: IncomingTask): boolean {
  return !task.done && !task.wontDo && !task.planning?.archivedAt && task.tickTickSync !== false
    && !connection.links[task.id]
    && normalized(task.name).toLocaleLowerCase('ru') === normalized(incoming.remote.title).toLocaleLowerCase('ru');
}

function comparableNotes(value?: string | null) {
  return normalized((value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n\s*— PLAY YOUR LIFE —[\s\S]*$/i, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\\?\[PYL:[\w-]+\\?\]/g, ' '));
}
function contentIdentity(name: string, notes?: string | null) {
  return `${normalized(name)}\u0000${comparableNotes(notes)}`;
}
function fingerprintIdentity(fingerprint?: string) {
  if (!fingerprint) return undefined;
  try {
    const parsed: unknown = JSON.parse(fingerprint);
    if (Array.isArray(parsed) && typeof parsed[0] === 'string')
      return contentIdentity(parsed[0], typeof parsed[1] === 'string' ? parsed[1] : '');
    if (parsed && typeof parsed === 'object' && 'name' in parsed && typeof parsed.name === 'string')
      return contentIdentity(parsed.name, 'notes' in parsed && typeof parsed.notes === 'string' ? parsed.notes : '');
  } catch { /* Старый или неполный отпечаток не позволяет безопасно сравнить копии. */ }
  return undefined;
}
/**
 * Метка [PYL:id] только указывает на исходник: изменённое название/описание делает копию новой
 * задачей. Совпадающее содержимое с другим ID помечается возможным дублем; исходник и единственная
 * задача после сбоя сохранения связи не предлагаются как новые.
 */
function gameOwnedFilter(connection: TickTickConnection, remoteByProject: Record<string, RemoteTask[]>, localTasks?: LocalTaskIndex) {
  const linkedByLocal = new Map(Object.entries(connection.links).map(([localId, link]) => [localId, link.remoteId]));
  const markerOwners = new Map<string, Set<string>>();
  const remoteById = new Map<string, RemoteTask>();
  for (const list of Object.values(remoteByProject))
    for (const remote of list ?? []) {
      if (typeof remote?.id === 'string') remoteById.set(remote.id, remote);
      const marker = markerPattern.exec(remote?.content ?? '')?.[1];
      if (!marker || typeof remote.id !== 'string') continue;
      markerOwners.set(marker, (markerOwners.get(marker) ?? new Set<string>()).add(remote.id));
    }
  return (remote: RemoteTask): Ownership => {
    const content = remote.content ?? '';
    if (!content.includes('[PYL:')) return { gameOwned: false, possibleDuplicate: false };
    const marker = markerPattern.exec(content)?.[1];
    if (!marker) return { gameOwned: true, possibleDuplicate: false };
    const linkedRemote = linkedByLocal.get(marker);
    if (linkedRemote === remote.id) return { gameOwned: true, possibleDuplicate: false };
    const localExists = localTasks?.has(marker);
    if (localTasks && !localExists) return { gameOwned: false, possibleDuplicate: false };
    const link = connection.links[marker];
    const sourceRemote = link ? remoteById.get(link.remoteId) : undefined;
    const sourceFields = sourceRemote ? remoteFields(sourceRemote) : undefined;
    const localTask = localTasks instanceof Map ? localTasks.get(marker) : undefined;
    const baseline = sourceFields
      ? contentIdentity(sourceFields.name, sourceFields.notes)
      : fingerprintIdentity(link?.remote) ?? (localTask ? contentIdentity(localTask.name, localTask.notes) : undefined);
    const duplicateCount = markerOwners.get(marker)?.size ?? 1;
    if (baseline) {
      const candidate = remoteFields(remote);
      if (contentIdentity(candidate.name, candidate.notes) !== baseline)
        return { gameOwned: false, possibleDuplicate: false, changedFromSource: true };
      // A saved link proves this is another TickTick object, even when its original is no longer
      // in the active task response. Never hide a same-content copy merely because it is alone.
      if (link && link.remoteId !== remote.id)
        return { gameOwned: false, possibleDuplicate: true };
      return duplicateCount > 1
        ? { gameOwned: false, possibleDuplicate: true }
        : { gameOwned: true, possibleDuplicate: false };
    }
    if (link && link.remoteId !== remote.id)
      return { gameOwned: false, possibleDuplicate: duplicateCount > 1 };
    if (duplicateCount > 1) return { gameOwned: false, possibleDuplicate: true };
    // Один несвязанный экземпляр с живой меткой может быть задачей игры после сбоя записи связи.
    return { gameOwned: true, possibleDuplicate: false };
  };
}

function duplicateContentFilter(remoteByProject: Record<string, RemoteTask[]>) {
  const owners = new Map<string, Set<string>>();
  for (const [projectId, tasks] of Object.entries(remoteByProject))
    for (const remote of tasks ?? []) {
      if (typeof remote?.id !== 'string' || typeof remote.title !== 'string') continue;
      const key = `${projectId}\u0000${contentIdentity(remote.title, remote.content)}`;
      owners.set(key, (owners.get(key) ?? new Set<string>()).add(remote.id));
    }
  return (projectId: string, remote: RemoteTask) =>
    (owners.get(`${projectId}\u0000${contentIdentity(remote.title, remote.content)}`)?.size ?? 0) > 1;
}

export function findIncomingTasks(
  connection: TickTickConnection,
  remoteByProject: Record<string, RemoteTask[]>,
  localTasks?: LocalTaskIndex,
  includeUnmapped = false,
  since?: number,
): IncomingTask[] {
  const linked = new Set(
    Object.values(connection.links).map((link) => link.remoteId),
  );
  const dismissed = new Set(connection.dismissed);
  const seen = new Set<string>();
  const classify = gameOwnedFilter(connection, remoteByProject, localTasks);
  const hasContentPeer = duplicateContentFilter(remoteByProject);
  const found: IncomingTask[] = [];
  const mappedByProject = new Map<string, string>();
  for (const sphere of spheres) {
    const projectId = connection.sphereLists?.[sphere.id];
    if (projectId && !mappedByProject.has(projectId)) mappedByProject.set(projectId, sphere.id);
  }
  const pendingRemoteIds = new Set<string>();
  if (localTasks instanceof Map) {
    for (const [localId, identity] of localTasks) {
      if (identity.distributionStatus === 'inbox') {
        const link = connection.links[localId];
        if (link) pendingRemoteIds.add(link.remoteId);
      }
    }
  }
  // Keep the historical sphere order for callers that render the inbox.  Unmapped
  // lists are appended afterwards so enabling auto-import does not reorder mapped tasks.
  const orderedProjectIds = [
    ...mappedByProject.keys(),
    ...(includeUnmapped ? Object.keys(remoteByProject).filter(projectId => !mappedByProject.has(projectId)) : []),
  ];
  const projectEntries = orderedProjectIds.map(projectId => [projectId, remoteByProject[projectId]] as const);
  for (const [projectId, projectTasks] of projectEntries) {
    const mappedSphere = mappedByProject.get(projectId);
    for (const remote of projectTasks ?? []) {
      if (
        !remote ||
        typeof remote.id !== 'string' ||
        !idPattern.test(remote.id) ||
        seen.has(remote.id) ||
        (linked.has(remote.id) && !pendingRemoteIds.has(remote.id)) ||
        dismissed.has(remote.id) ||
        typeof remote.title !== 'string' ||
        !remote.title.trim() ||
        ((remote.status ?? 0) !== 0 && !(since !== undefined && remote.status === 2 &&
          Date.parse(remote.completedTime ?? '') >= since))
      )
        continue;
      const ownership = classify(remote);
      if (ownership.gameOwned) continue;
      // Не импортируем голую серию повторов как множество новых задач. Копию с меткой,
      // изменённым содержимым или требующую проверки, оставляем видимой во входящих.
      if (remote.repeatFlag?.trim() && !remote.content?.includes('[PYL:') && since === undefined && !pendingRemoteIds.has(remote.id)) continue;
      seen.add(remote.id);
      found.push({
        remote: { ...remote, projectId: remote.projectId || projectId },
        projectId,
        sphere: mappedSphere ?? 'tasks',
        ...(mappedSphere ? { sphereAssigned: true } : { sphereAssigned: false }),
        ...(ownership.possibleDuplicate || (!ownership.changedFromSource && hasContentPeer(projectId, remote)) ? { possibleDuplicate: true } : {}),
      });
    }
  }
  return found;
}

/** All dated mapped-list tasks for the calendar, including tasks far beyond any inbox date range. */
export function findTickTickCalendarTasks(
  connection: TickTickConnection,
  remoteByProject: Record<string, RemoteTask[]>,
  localTasks?: LocalTaskIndex,
  calendarProjects = mappedProjectIds(connection),
): IncomingTask[] {
  const linked = new Set(Object.values(connection.links).map((link) => link.remoteId));
  const seen = new Set<string>();
  const classify = gameOwnedFilter(connection, remoteByProject, localTasks);
  const found: IncomingTask[] = [];
  for (const projectId of calendarProjects) {
    const sphere = spheres.find(s => connection.sphereLists?.[s.id] === projectId);
    for (const remote of remoteByProject[projectId] ?? []) {
      if (!remote || typeof remote.id !== 'string' || !idPattern.test(remote.id) || seen.has(remote.id) ||
        linked.has(remote.id) || typeof remote.title !== 'string' || !remote.title.trim() ||
        ((remote.status ?? 0) !== 0 && remote.status !== 2)) continue;
      const ownership = classify(remote);
      // In the calendar each distinct TickTick ID is an event, even when title and notes repeat.
      // Keep excluding entries identified as PYL-owned to avoid duplicating game-managed tasks.
      if (ownership.gameOwned) continue;
      let fields: ReturnType<typeof remoteFields>;
      try { fields = remoteFields(remote); } catch { continue; }
      if (!fields.dueAt && !fields.startsAt) continue;
      seen.add(remote.id);
      found.push({ remote: { ...remote, projectId: remote.projectId || projectId }, projectId, sphere: sphere?.id ?? 'tasks' });
    }
  }
  return found;
}

/**
 * Обновляет внешний календарь по свежим спискам даже если архивный endpoint недоступен.
 * При ошибке архива не теряем завершённые записи, но активные всегда берём только из свежего ответа.
 */
export function mergeCalendarTasksAfterRefresh(
  previous: IncomingTask[],
  fresh: IncomingTask[],
  historyLoaded: boolean,
): IncomingTask[] {
  if (historyLoaded) return fresh;
  const liveIds = new Set(fresh.map(item => item.remote.id));
  const merged = new Map(fresh.map(item => [item.remote.id, item]));
  for (const item of previous) {
    if (item.remote.status === 2 && !liveIds.has(item.remote.id))
      merged.set(item.remote.id, item);
  }
  return [...merged.values()];
}

/** Входящие, срок или начало которых приходится на точный локальный календарный день сегодня. */
export function incomingForToday(incoming: IncomingTask[], now: Date = new Date()): IncomingTask[] {
  const today = dateKey(now);
  return incoming.filter((item) => {
    const value = item.remote.dueDate || item.remote.startDate;
    if (!value) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && dateKey(date) === today;
  });
}

export type IncomingFilter = 'all' | 'duplicates' | 'today' | 'unassigned';

/** Narrow the inbox without changing the underlying incoming queue or dismissal state. */
export function filterIncomingTasks(
  incoming: IncomingTask[],
  filter: IncomingFilter,
  now: Date = new Date(),
): IncomingTask[] {
  if (filter === 'duplicates') return incoming.filter(item => item.possibleDuplicate);
  if (filter === 'today') return incomingForToday(incoming, now);
  if (filter === 'unassigned') return incoming.filter(item => item.sphereAssigned === false);
  return incoming;
}

/** Цели сферы, в которые можно добавить задачу. */
export function goalsForSphere(state: GameState, sphere: string): Goal[] {
  return state.goals.filter(
    (goal) => goal.sphere === sphere && goal.current < goal.target,
  );
}
/** Этапы цели, в которые ещё можно добавлять задачи. */
export function openStages(goal: Goal | undefined): GoalStage[] {
  return (goal?.stages ?? []).filter((stage) => stage.status !== 'completed');
}

/** Whitelist draft fields: remote identity, completion and reward state cannot be supplied by the editor. */
function editorFields(choice: IncomingChoice) {
  const draft = choice.editor;
  if (!draft) return {};
  return Object.fromEntries((['name', 'notes', 'startsAt', 'dueAt', 'deadlineAt', 'priority', 'difficulty', 'estimateMinutes', 'details', 'coverImage', 'subtasks', 'repeat', 'planning', 'rewardCoins', 'virtualRewardId', 'labelId', 'tickTickSync', 'weight', 'required'] as const)
    .filter(key => Object.hasOwn(draft, key)).map(key => [key, draft[key]])) as IncomingChoice['editor'];
}

/** Применяет время (если задано при разборе) к полям задачи из TickTick; день остаётся как в TickTick. */
function withChoiceTime(fields: ReturnType<typeof remoteFields>, choice: IncomingChoice): ReturnType<typeof remoteFields> {
  if (choice.dueAt === undefined && choice.startsAt === undefined) return fields;
  const dueAt = choice.dueAt !== undefined ? choice.dueAt : fields.dueAt;
  const startsAt = choice.startsAt !== undefined ? (choice.startsAt ?? undefined) : fields.startsAt;
  if (startsAt && dueAt && new Date(startsAt).getTime() > new Date(dueAt).getTime())
    throw new Error('Начало не может быть позже срока.');
  return { ...fields, dueAt, startsAt };
}

export function acceptIncomingTask(
  state: GameState,
  connection: TickTickConnection,
  incoming: IncomingTask,
  choice: IncomingChoice,
  taskId: string = crypto.randomUUID(),
  ownerId = 'local',
): IncomingAccepted {
  // Автоимпорт уже создал единственную Quest и записал связь по remoteId.
  // При распределении обновляем её, а не создаём вторую запись через старый flow.
  const pendingEntry = Object.entries(connection.links).find(([localId, link]) =>
    link.remoteId === incoming.remote.id
      && state.quests.some(task => task.id === localId && task.distributionStatus === 'inbox'));
  if (pendingEntry) {
    if (choice.editor?.repeat && incoming.remote.repeatFlag)
      throw new Error('Повтор уже настроен в TickTick. Второй повтор создаст дубликаты.');
    if (choice.labels) {
      if (!validTaskLabels(choice.labels)) throw new Error('Проверь метки задач.');
      state = { ...state, taskLabels: choice.labels };
    }
    const [pendingId] = pendingEntry;
    const local = state.quests.find(task => task.id === pendingId);
    if (!local) throw new Error('Входящая задача больше не существует в игре. Обнови список.');
    if (!state.spheres[choice.sphere]) throw new Error('Выбери сферу.');
    const goal = choice.goalId ? state.goals.find(g => g.id === choice.goalId) : undefined;
    if (choice.goalId && !goal) throw new Error('Выбери проект или «Без проекта».');
    if (goal && goal.sphere !== choice.sphere) throw new Error('Этот проект относится к другой сфере.');
    const stage = choice.stageId ? goal?.stages?.find(s => s.id === choice.stageId) : undefined;
    if (choice.stageId && !stage) throw new Error('Этап не найден в выбранном проекте.');
    const fields = { ...withChoiceTime(remoteFields(incoming.remote), choice), ...editorFields(choice) };
    const name = fields.name.trim().slice(0, maxTaskName);
    if (!name) throw new Error('У задачи TickTick нет названия.');
    const next = saveTask(state, {
      ...local,
      ...fields,
      ...importLinks(incoming.remote, choice.editor?.details ?? local.details),
      id: local.id,
      name,
      sphere: choice.sphere,
      goalId: goal?.id,
      stageId: stage?.id,
      distributionStatus: 'distributed',
      sphereAssigned: true,
      tickTickTaskId: incoming.remote.id,
      tickTickListId: incoming.projectId,
      tickTickSharedAt: local.tickTickSharedAt ?? new Date().toISOString(),
      syncStatus: 'synced',
      lastSyncedAt: new Date().toISOString(),
      version: (local.version ?? 0) + 1,
    });
    const task = next.quests.find(item => item.id === local.id);
    if (!task) throw new Error('Не удалось распределить задачу.');
    const scoped = { ...connection, projectId: incoming.projectId };
    const payload = remotePayload(task, next, scoped);
    return {
      state: next,
      task,
      remoteUpdate: {
        id: incoming.remote.id,
        projectId: incoming.projectId,
        title: choice.editor ? task.name : incoming.remote.title,
        ...(choice.editor ? { priority: payload.priority } : {}),
        content: payload.content,
        ...(choice.editor || choice.dueAt !== undefined || choice.startsAt !== undefined
          ? { startDate: payload.startDate, dueDate: payload.dueDate, isAllDay: payload.isAllDay, timeZone: payload.timeZone }
          : {}),
      },
      connection: {
        ...connection,
        links: {
          ...connection.links,
          [local.id]: {
            ...connection.links[local.id],
            remoteId: incoming.remote.id,
            local: localFingerprint(task, next),
            remote: remoteFingerprint(incoming.remote),
            goalId: goal?.id,
            projectId: incoming.projectId,
            localModifiedAt: task.updatedAt,
            remoteModifiedAt: incoming.remote.modifiedTime,
          },
        },
      },
    };
  }
  if (choice.linkLocalId) {
    const sameRemote = Object.values(connection.links).some(link => link.remoteId === incoming.remote.id);
    const local = state.quests.find(task => task.id === choice.linkLocalId);
    if (!local || sameRemote || !canLinkIncomingTask(local, connection, incoming)) {
      throw new Error('Эти записи уже связаны или одна из них изменилась. Обнови список.');
    }
    const task = { ...local, tickTickTaskId: incoming.remote.id, tickTickListId: incoming.projectId, tickTickSharedAt: new Date().toISOString() };
    const next = { ...state, quests: state.quests.map(item => item.id === task.id ? task : item) };
    return { state: next, task, remoteUpdate: null, connection: { ...connection, links: { ...connection.links, [task.id]: {
      remoteId: incoming.remote.id, projectId: incoming.projectId, goalId: task.goalId,
      local: localFingerprint(task, next), remote: remoteFingerprint(incoming.remote),
      localModifiedAt: task.updatedAt, remoteModifiedAt: incoming.remote.modifiedTime,
    } } } };
  }
  if (choice.editor?.repeat && incoming.remote.repeatFlag) throw new Error('Повтор уже настроен в TickTick. Второй повтор создаст дубликаты.');
  if (choice.labels) {
    if (!validTaskLabels(choice.labels)) throw new Error('Проверь метки задач.');
    state = { ...state, taskLabels: choice.labels };
  }
  if (!choice.goalId) return acceptSingleTask(state, connection, incoming, choice, taskId, ownerId);
  const goal = state.goals.find((g) => g.id === choice.goalId);
  if (!goal) throw new Error('Выбери проект или «Без проекта».');
  if (goal.sphere !== choice.sphere)
    throw new Error('Этот проект относится к другой сфере.');
  const stage = choice.stageId
    ? goal.stages?.find((s) => s.id === choice.stageId)
    : undefined;
  if (choice.stageId && !stage) throw new Error('Этап не найден в выбранном проекте.');
  if (state.quests.some((q) => q.id === taskId))
    throw new Error('Задача уже добавлена.');
  const fields = { ...withChoiceTime(remoteFields(incoming.remote), choice), ...editorFields(choice) };
  const name = fields.name.trim().slice(0, maxTaskName);
  if (!name) throw new Error('У задачи TickTick нет названия.');
  // saveTask проверяет сроки цели и этапа и сообщает понятную ошибку.
  const next = saveTask(state, {
    ...fields,
    ...importLinks(incoming.remote, choice.editor?.details),
    id: taskId,
    name,
    sphere: goal.sphere,
    difficulty: choice.editor?.difficulty ?? 'Medium',
    goalId: goal.id,
    stageId: stage?.id,
    ...(choice.editor ? { sourceType: 'USER_CREATED' as const, ownerId, rewardCoins: choice.editor.rewardCoins ?? 0 } : {}),
    tickTickSharedAt: new Date().toISOString(),
  });
  const task = next.quests.find((q) => q.id === taskId);
  if (!task) throw new Error('Не удалось добавить задачу.');
  const scoped = { ...connection, projectId: incoming.projectId };
  const payload = remotePayload(task, next, scoped);
  return {
    state: next,
    task,
    // Название и заметку обновляем всегда; день/время — только если его задали при разборе
    // (обычно дата и так уже в TickTick, менять её оттуда не нужно).
    remoteUpdate: {
      id: incoming.remote.id,
      projectId: incoming.projectId,
      title: choice.editor ? task.name : incoming.remote.title,
      ...(choice.editor ? { priority: payload.priority } : {}),
      content: payload.content,
      ...(choice.editor || choice.dueAt !== undefined || choice.startsAt !== undefined
        ? { startDate: payload.startDate, dueDate: payload.dueDate, isAllDay: payload.isAllDay, timeZone: payload.timeZone }
        : {}),
    },
    connection: {
      ...connection,
      links: {
        ...connection.links,
        [task.id]: {
          remoteId: incoming.remote.id,
          local: localFingerprint(task, next),
          remote: remoteFingerprint(incoming.remote),
          goalId: goal.id,
          projectId: incoming.projectId,
          localModifiedAt: task.updatedAt,
          remoteModifiedAt: incoming.remote.modifiedTime,
        },
      },
    },
  };
}

/** Одиночная задача без цели: тоже связывается с TickTick и синхронизируется. */
function acceptSingleTask(
  state: GameState,
  connection: TickTickConnection,
  incoming: IncomingTask,
  choice: IncomingChoice,
  taskId: string,
  ownerId: string,
): IncomingAccepted {
  if (!state.spheres[choice.sphere]) throw new Error('Выбери сферу.');
  if (state.quests.some((q) => q.id === taskId)) throw new Error('Задача уже добавлена.');
  const fields = { ...withChoiceTime(remoteFields(incoming.remote), choice), ...editorFields(choice) };
  const name = fields.name.trim().slice(0, maxTaskName);
  if (!name) throw new Error('У задачи TickTick нет названия.');
  const next = saveTask(state, { ...fields, ...importLinks(incoming.remote, choice.editor?.details), id: taskId, name, sphere: choice.sphere, difficulty: choice.editor?.difficulty ?? 'Medium', sourceType: 'USER_CREATED', ownerId, rewardCoins: choice.editor?.rewardCoins ?? 0, tickTickSharedAt: new Date().toISOString() });
  const task = next.quests.find((q) => q.id === taskId);
  if (!task) throw new Error('Не удалось добавить задачу.');
  const scoped = { ...connection, projectId: incoming.projectId };
  const payload = remotePayload(task, next, scoped);
  return {
    state: next,
    task,
    remoteUpdate: {
      id: incoming.remote.id,
      projectId: incoming.projectId,
      title: choice.editor ? task.name : incoming.remote.title,
      ...(choice.editor ? { priority: payload.priority } : {}),
      content: payload.content,
      ...(choice.editor || choice.dueAt !== undefined || choice.startsAt !== undefined
        ? { startDate: payload.startDate, dueDate: payload.dueDate, isAllDay: payload.isAllDay, timeZone: payload.timeZone }
        : {}),
    },
    connection: {
      ...connection,
      links: {
        ...connection.links,
        [task.id]: { remoteId: incoming.remote.id, local: localFingerprint(task, next), remote: remoteFingerprint(incoming.remote), projectId: incoming.projectId, localModifiedAt: task.updatedAt, remoteModifiedAt: incoming.remote.modifiedTime },
      },
    },
  };
}

/** Определяем входящие назначения отдельно от разрешений на отправку в TickTick. */
export function incomingDefaults(state: GameState, connection: TickTickConnection,
  projects: { id: string; name: string }[], byProject: Record<string, RemoteTask[]>, since?: number) {
  const sphereLists = matchSphereLists(projects, connection.sphereLists);
  const local = new Map(state.quests.map(task => [task.id, task]));
  const shared = state.goals.filter(g => listKey(g.name) === 'общие задачи' && g.current < g.target);
  const sharedLists = new Set(projects.filter(p => ['общие задачи', 'задачи ремонта', 'задачи по ремонту'].includes(listKey(p.name))).map(p => p.id));
  return findIncomingTasks({ ...connection, sphereLists }, byProject, local, true, since).map(item => {
    if (shared.length === 1 && sharedLists.has(item.projectId) && !item.sphereAssigned) {
      return { ...item, sphere: shared[0].sphere, sphereAssigned: true, goalId: shared[0].id };
    }
    return item;
  });
}

// Даты различают повторы. У старых сохранений полночь могла храниться как UTC-момент
// предыдущего дня; сравниваем и календарный день, и точный момент, а не срез строки.
function duplicateKeys(title: string, done: boolean, date?: string | null, remoteDay?: string) {
  const name = normalized(title).toLocaleLowerCase('ru');
  const key = (kind: string, value: string) => JSON.stringify([name, done, kind, value]);
  if (!date) return [key('day', '')];
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return [key('day', date)];
  const moment = new Date(date);
  if (!Number.isFinite(moment.getTime())) return [key('invalid', date)];
  return [...new Set([key('day', remoteDay ?? dateKey(moment)), key('instant', moment.toISOString())])];
}

export function importIncomingTasks(
  state: GameState,
  connection: TickTickConnection,
  incoming: IncomingTask[],
  ownerId = 'local',
) {
  let nextState = state;
  const nextConnection: TickTickConnection = { ...connection, links: { ...connection.links } };
  let imported = 0;
  let failed = 0;
  const held = new Set<string>();
  const known = new Set(state.quests.flatMap(task =>
    duplicateKeys(task.name, task.done, task.done ? task.completedAt : task.dueAt ?? task.startsAt)));
  const candidates = new Map<string, string>();
  for (const { remote } of incoming) {
    const done = remote.status === 2;
    const raw = done ? remote.completedTime : remote.dueDate ?? remote.startDate;
    // remoteFields normalizes all-day values into date-only without a UTC date shift.
    let remoteDay: string | undefined;
    if (!done) {
      try {
        const fields = remoteFields(remote);
        const date = fields.dueAt ?? fields.startsAt;
        if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) remoteDay = date;
      } catch { /* Некорректная запись позднее будет отмечена как failed, не оборвёт весь импорт. */ }
    }
    for (const key of duplicateKeys(remote.title, done, raw, remoteDay)) {
      const other = candidates.get(key);
      if (other && other !== remote.id) held.add(other);
      if (known.has(key) || (other && other !== remote.id)) held.add(remote.id);
      candidates.set(key, remote.id);
    }
  }
  const byRemote = new Map(state.quests.filter(q => q.tickTickTaskId).map(q => [q.tickTickTaskId, q]));
  const links = new Map(Object.entries(connection.links).map(([id, link]) => [link.remoteId, id]));
  for (const item of incoming) {
    const existing = byRemote.get(item.remote.id);
    const linked = links.get(item.remote.id);
    if (linked || existing) held.delete(item.remote.id);
    if (linked && linked !== existing?.id) continue;
    if (!existing && held.has(item.remote.id)) continue;
    if (existing && connection.links[existing.id] && !linked) {
      held.add(item.remote.id);
      continue;
    }
    const pending = existing?.distributionStatus === 'inbox' && !existing.done && !existing.goalId && existing.sphereAssigned === false && item.sphereAssigned;
    if (existing && !pending && linked) continue;
    const before = nextState;
    try {
      const fields = remoteFields(item.remote);
      const id = existing?.id ?? crypto.randomUUID();
      const task = {
        ...fields, ...importLinks(item.remote), id, name: item.remote.title.trim().slice(0, maxTaskName),
        sphere: item.sphere, goalId: item.goalId, difficulty: 'Medium' as const, sourceType: 'USER_CREATED' as const,
        ownerId, rewardCoins: 0, distributionStatus: 'inbox' as const,
        sphereAssigned: item.sphereAssigned !== false, tickTickTaskId: item.remote.id,
        tickTickListId: item.projectId, tickTickSharedAt: new Date().toISOString(),
        syncStatus: 'synced' as const, lastSyncedAt: new Date().toISOString(), version: 1,
      };
      if (!existing || pending) {
        const input = existing ? { ...existing, ...importLinks(item.remote, existing.details), sphere: item.sphere, sphereAssigned: true, goalId: item.goalId } : task;
        nextState = saveTask(nextState, input, { allowOutsidePlanRange: true });
        if (!existing && item.remote.status === 2 && item.remote.completedTime) {
          const completedAt = new Date(item.remote.completedTime).toISOString();
          const created = Date.parse(item.remote.createdTime ?? '');
          nextState = { ...nextState, quests: nextState.quests.map(q => q.id !== id ? q : {
            ...q, done: true, completedAt, rewardLocked: true, rewardClaimed: true,
            rewardClaimedAt: completedAt, tickTickHistoryImported: true, distributionStatus: 'distributed',
            createdAt: Number.isFinite(created) ? new Date(created).toISOString() : completedAt,
          }) };
          if (item.goalId) nextState = syncGoalTasks(nextState, item.goalId);
        }
      }
      const saved = nextState.quests.find(q => q.id === id);
      if (!saved) continue;
      nextConnection.links[id] = {
        remoteId: item.remote.id, projectId: item.projectId,
        goalId: saved.goalId, done: saved.done,
        local: localFingerprint(saved, nextState), remote: remoteFingerprint(item.remote),
        localModifiedAt: saved.updatedAt, remoteModifiedAt: item.remote.modifiedTime,
      };
      links.set(item.remote.id, id);
      imported++;
    } catch {
      nextState = before;
      failed++;
    }
  }
  return { state: nextState, connection: nextConnection, imported, failed, held };
}

export function dismissIncomingTask(
  connection: TickTickConnection,
  remoteId: string,
): TickTickConnection {
  return {
    ...connection,
    dismissed: [...new Set([...connection.dismissed, remoteId])].slice(
      -dismissedLimit,
    ),
  };
}
