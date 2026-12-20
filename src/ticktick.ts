import { completeQuest, questRepeatAncestors, removeQuest, spheres } from './game.ts';
import { dependencyBlockMessage } from './taskDependencies.ts';
import type { GameState, Quest } from './game.ts';
import { isGoalTask, saveTask } from './planning.ts';
import type { TickTickLink } from './ticktickSettings.ts';
export type { TickTickLink } from './ticktickSettings.ts';
export type RemoteTask = {
  id: string;
  projectId: string;
  title: string;
  content?: string;
  startDate?: string | null;
  dueDate?: string | null;
  /** Source timezone from TickTick; calendar entries should remain identical across browser locales. */
  timeZone?: string | null;
  priority?: number;
  status?: number;
  /** RRULE активного повторения TickTick, та же задача меняет dueDate при наступлении следующего повтора (Open API v1 не выдаёт отдельный экземпляр). */
  repeatFlag?: string | null;
};
export type TickTickConnection = {
  auth?: 'firebase';
  revision?: number;
  activated?: boolean; // Previously verified access; protects restores while offline.
  url: string;
  key: string;
  projectId: string; // Legacy single-list setting; retained for existing links.
  sphereLists?: Record<string, string>;
  auto: boolean;
  deleteRemote: boolean;
  links: Record<string, TickTickLink>;
  dismissed: string[];
  lastSync?: string;
};
export const connectionStorageKey = 'play-your-life-ticktick-v1';
export function newConnection(url: string): TickTickConnection {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== '/'
  )
    throw new Error(
      'Укажи адрес HTTPS сервера подключения, без пути и параметров.',
    );
  return {
    url: parsed.origin,
    key: Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join(''),
    projectId: '',
    sphereLists: {},
    auto: true,
    deleteRemote: true,
    links: {},
    dismissed: [],
  };
}
// Preferred existing list names supplied by the user; names are not API IDs.
export const tickTickListNames: Record<string, string> = {
  health: 'Здоровье',
  sport: 'Спорт',
  growth: 'Саморазвитие',
  english: 'Английский язык',
  finance: 'Финансы',
  together: 'Совместные задачи',
  driving: 'Вождение',
  tasks: 'Задачи',
  hobby: 'Досуг и хобби',
  psychology: 'Психология',
  family: 'Семья и отношения',
  career: 'Карьера и бизнес',
};
export function matchSphereLists(
  projects: { id: string; name: string }[],
  current: Record<string, string> = {},
) {
  const normalize = (name: string) =>
    name
      .toLocaleLowerCase('ru-RU')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const mappings = { ...current };
  for (const sphere of spheres) {
    if (Object.hasOwn(current, sphere.id)) continue;
    // Prefer the user's exact list name; fall back to the application label.
    for (const name of [tickTickListNames[sphere.id], sphere.name]) {
      const matches = projects.filter(
        (project) => normalize(project.name) === normalize(name),
      );
      if (matches.length === 1) {
        mappings[sphere.id] = matches[0].id;
        break;
      }
      if (matches.length > 1) break;
    }
  }
  return mappings;
}
export function hasTickTickTargets(connection: TickTickConnection) {
  return (
    Object.values(connection.sphereLists ?? {}).some(Boolean) ||
    Object.values(connection.links).some(
      (link) => link.projectId || connection.projectId,
    )
  );
}
/** Передаются задачи целей и свои задачи игрока (одиночные, без цели); системные и привычки — нет. */
export function canSyncTask(state: GameState, task: Quest): boolean {
  return (
    task.tickTickSync !== false &&
    (isGoalTask(state, task) || task.sourceType === 'USER_CREATED')
  );
}
/** Начиная с этой даты новые и активные задачи автоматически связываются с TickTick. */
export const TICKTICK_AUTO_LINK_FROM = '2026-10-01';
export function shouldAutoLinkTask(
  state: GameState,
  task: Quest,
  explicitlyRequested = false,
): boolean {
  if (task.done || task.wontDo || !canSyncTask(state, task)) return false;
  if (questRepeatAncestors(state.quests, task).some(parent => parent.tickTickRepeatFlag)) return false;
  if (explicitlyRequested) return true;
  const createdDay = task.createdAt?.slice(0, 10) ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(createdDay) && createdDay >= TICKTICK_AUTO_LINK_FROM;
}
function taskProject(connection: TickTickConnection, task: Quest) {
  return connection.sphereLists?.[task.sphere];
}
export async function bridgeRequest<T>(
  connection: TickTickConnection,
  path: string,
  method = 'GET',
  body?: unknown,
  getToken?: () => Promise<string>,
): Promise<T> {
  const credential = connection.auth === 'firebase'
    ? await (getToken ? getToken() : Promise.reject(new Error('Войдите в аккаунт PLAY YOUR LIFE.')))
    : connection.key;
  const response = await fetch(`${connection.url}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${credential}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    let message = 'Сервер TickTick недоступен.';
    let code: string | undefined;
    try {
      const error = (await response.json()) as { error?: string; code?: string };
      message = error.error ?? message;
      if (typeof error.code === 'string' && /^[A-Z_]{3,60}$/.test(error.code)) code = error.code;
    } catch {
      /* Empty upstream errors do not prove success. */
    }
    // Код для диагностики не меняет текст и окончание сообщения: другие проверки опираются на «(статус)».
    throw Object.assign(new Error(`${message} (${response.status})`), { code });
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}
/** Для входящих дат TickTick сохраняем прежнее соглашение о полуночи. Локальные задачи с явным временем календарь обрабатывает отдельно. */
const midnightAt = /T00:00(:00)?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
function iso(value?: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new Error('TickTick вернул некорректную дату.');
  // TickTick присылает дату-время уже в своём смещении (например +0300 для Москвы) — это и есть
  // тот календарный день и час, который нужно показать игроку. Если это ровно полночь, задача
  // без конкретного времени — берём календарный день прямо из строки, не переводя в UTC: иначе
  // JS пересчитает момент в UTC и день сместится на соседние сутки (полночь по Москве — это
  // 21:00 предыдущих суток в UTC). Это одна из причин ошибки «Firebase отклонил доступ» и
  // неверно показанных дат из TickTick (20 октября 2026, см. AGENTS.md). Если время не полночь —
  // это задача с настоящим временем выполнения, и момент переводим в UTC как обычно: так же
  // хранятся локальные задачи со временем, и это даёт верный час при показе в любом часовом поясе.
  return /^\d{4}-\d{2}-\d{2}$/.test(value) || midnightAt.test(value) ? value.slice(0, 10) : date.toISOString();
}
function notes(content?: string) {
  return (content ?? '')
    .split('\n\n— PLAY YOUR LIFE —')[0]
    .replace(/\n?\[PYL:[\w-]+\]/g, '')
    .trim();
}
export function localFingerprint(task: Quest, state?: GameState) {
  return JSON.stringify([
    task.name,
    task.notes?.trim() ?? '',
    task.startsAt ?? null,
    task.dueAt ?? null,
    task.priority ?? 'normal',
    task.goalId ?? null,
    task.stageId ?? null,
    task.estimateMinutes ?? null,
    state?.goals.find((g) => g.id === task.goalId)?.name ?? null,
    state?.goals
      .find((g) => g.id === task.goalId)
      ?.stages?.find((s) => s.id === task.stageId)?.name ?? null,
  ]);
}
export function remoteFields(remote: RemoteTask) {
  const dueAt = iso(remote.dueDate);
  let startsAt = iso(remote.startDate);
  // TickTick часто присылает startDate, равный dueDate, для обычной задачи с одним сроком
  // (без настоящего диапазона). Такое «начало» не несёт смысла и ломает проверку диапазона дат.
  if (startsAt && dueAt && new Date(startsAt).getTime() >= new Date(dueAt).getTime())
    startsAt = undefined;
  return {
    name: remote.title,
    notes: notes(remote.content),
    startsAt,
    dueAt,
    priority: (remote.priority === 5
      ? 'high'
      : remote.priority === 1
        ? 'low'
        : 'normal') as Quest['priority'],
    // Не отправляется обратно в TickTick; только чтобы не путать наступление следующего
    // повтора с переносом (planningData.ts → recordTaskSchedule).
    tickTickRepeatFlag: remote.repeatFlag?.trim().slice(0, 200) || undefined,
  };
}
export function remoteFingerprint(remote: RemoteTask) {
  return localFingerprint({
    ...remoteFields(remote),
    id: remote.id,
    sphere: 'tasks',
    xp: 20,
    difficulty: 'Medium',
    done: false,
  });
}
// Последнее учтённое действие хранится в конце снимка связи, отдельно от полей
// TickTick. Порядок истории (новые события в начале) не зависит от часов устройств.
function syncActions(state: GameState) {
  const actions = new Map<string, GameState['events']>();
  for (const event of state.events) {
    if (!event.sourceId || event.kind !== 'planning') continue;
    if (!event.id.startsWith('reopen-') && (!event.planningChange || event.planningChange.type === 'time')) continue;
    const history = actions.get(event.sourceId) ?? [];
    history.push(event);
    actions.set(event.sourceId, history);
  }
  return actions;
}

function readCheckpoint(value: string): { fields: string; action?: string } {
  try {
    const data = JSON.parse(value);
    if (Array.isArray(data) && typeof data[10] === 'string')
      return { fields: JSON.stringify(data.slice(0, 10)), action: data[10] };
  } catch { /* Старая связь без истории. */ }
  return { fields: value };
}

function checkpoint(value: string, action?: string) {
  const { fields } = readCheckpoint(value);
  return action && fields.endsWith(']') ? fields.slice(0, -1) + ',' + JSON.stringify(action) + ']' : fields;
}

const syncFields = ['name', 'notes', 'startsAt', 'dueAt', 'priority'] as const;
type SyncField = (typeof syncFields)[number];
function fingerprintFields(value: string): Partial<Record<SyncField, unknown>> | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed))
      return Object.fromEntries(syncFields.map((field, index) => [field, parsed[index]])) as Partial<Record<SyncField, unknown>>;
    if (parsed && typeof parsed === 'object')
      return parsed as Partial<Record<SyncField, unknown>>;
  } catch {
    // Older or damaged saved snapshots fall back to the legacy local-wins policy.
  }
  return undefined;
}
export function remotePayload(
  task: Quest,
  state: GameState,
  connection: TickTickConnection,
) {
  const goal = state.goals.find((g) => g.id === task.goalId);
  const stage = goal?.stages?.find((s) => s.id === task.stageId);
  const content = [
    task.notes?.trim() ?? '',
    '',
    '— PLAY YOUR LIFE —',
    goal ? `Проект: ${goal.name}` : '',
    stage ? `Этап: ${stage.name}` : '',
    task.estimateMinutes ? `Выделить: ${task.estimateMinutes} мин` : '',
    `[PYL:${task.id}]`,
  ]
    .filter((line, index) => line || index < 2)
    .join('\n');
  const pad = (n: number) => String(n).padStart(2, '0');
  // Смещение часового пояса этого конкретного момента (с учётом перехода на летнее/зимнее
  // время), в формате TickTick: «+0300». Совпадает с тем, что присылает сам TickTick, и с
  // timeZone ниже — иначе TickTick может неверно истолковать момент (см. комментарий к iso()).
  const offset = (date: Date) => {
    const minutes = -date.getTimezoneOffset();
    const sign = minutes >= 0 ? '+' : '-';
    const abs = Math.abs(minutes);
    return `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
  };
  // Срок без времени (обычная 'YYYY-MM-DD', как хранит игра для задач «на день») — это полночь
  // по местному времени игрока, а не по UTC: иначе при сохранении в TickTick день может
  // съехать на соседние сутки (та же причина, что и в iso()).
  const localStamp = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset(date)}`;
  const bareDate = (value?: string) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const stamp = (value?: string) => {
    if (!value) return null;
    if (bareDate(value)) {
      const [y, m, d] = value.split('-').map(Number);
      return localStamp(new Date(y, m - 1, d, 0, 0, 0));
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : localStamp(date);
  };
  return {
    title: task.name,
    content,
    projectId: connection.projectId,
    startDate: stamp(task.startsAt),
    dueDate: stamp(task.dueAt),
    isAllDay: bareDate(task.dueAt) && (!task.startsAt || bareDate(task.startsAt)),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    priority: task.priority === 'high' ? 5 : task.priority === 'low' ? 1 : 3,
  };
}
/** Столько удалений в одну сторону за один обмен считаются массовыми: без подтверждения они не выполняются. */
export const MASS_REMOVAL_MIN = 4;
export type SyncOptions = {
  /** Ответ на вопрос о массовом удалении: 'confirm' — выполнить, 'keep' — оставить задачи и разорвать связь. */
  removals?: 'confirm' | 'keep';
};
export type HeldRemovals = {
  /** Задачи, которых больше нет в игре: в TickTick будет удалено столько же. */
  inTickTick: { id: string; name: string }[];
  /** Задачи, которых больше нет в TickTick: в игре будет удалено столько же. */
  inGame: { id: string; name: string }[];
};
export type TickTickResult = {
  protectedCount?: number;
  connection: TickTickConnection;
  changes: {
    id: string;
    snapshot: string;
    remote: RemoteTask;
    previousRemote?: string;
  }[];
  /** Локальные задачи, удалённые в TickTick. */
  removed: string[];
  warnings: string[];
  /** Массовые удаления, которые ждут подтверждения пользователя; связи с этими задачами не тронуты. */
  held?: HeldRemovals;
  /** Обмен прерван (нет сети, доступ истёк, лимит запросов); всё сделанное до этого сохранено в результате. */
  stopped?: string;
};
function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
export function isNotFound(error: unknown) {
  return error instanceof Error && error.message.endsWith('(404)');
}
/** Ошибки, при которых нет смысла продолжать остальные задачи: сеть, доступ, лимит запросов, сбой сервера. */
export function stopsWholeSync(error: unknown) {
  if (error instanceof TypeError) return true;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  return (
    error instanceof Error && /\((401|403|429|5\d\d)\)$/.test(error.message)
  );
}
type Pending = {
  localId: string;
  link: TickTickLink;
  projectId: string;
  name: string;
};
/** Общие сведения одного обмена: удаления откладываются до проверки на массовость. */
type Plan = {
  actions: ReturnType<typeof syncActions>;
  protectedCount: number;
  deletions: Pending[];
  orphans: Pending[];
  /** Где найдена каждая задача TickTick среди сопоставленных списков (перенос между списками — не удаление). */
  elsewhere: Map<string, string>;
  nativeSeries: Set<string>;
  uncertainSeries: Set<string>;
  stopped: unknown;
};
function plural(count: number) {
  const tail = count % 100;
  if (tail > 10 && tail < 15) return `${count} задач`;
  if (count % 10 === 1) return `${count} задача`;
  if (count % 10 > 1 && count % 10 < 5) return `${count} задачи`;
  return `${count} задач`;
}
function names(items: { name: string }[]) {
  const shown = items
    .slice(0, 3)
    .map((item) => `«${item.name}»`)
    .join(', ');
  return items.length > 3 ? `${shown} и ещё ${items.length - 3}` : shown;
}
/** Короткая строка для статуса, когда вопрос не задаётся сразу (автоматический обмен). */
export function summarizeHeldRemovals(held: HeldRemovals) {
  const parts = [
    held.inTickTick.length && `в TickTick — ${plural(held.inTickTick.length)}`,
    held.inGame.length && `в игре — ${plural(held.inGame.length)}`,
  ].filter(Boolean);
  return `Обмен остановил массовое удаление (${parts.join(', ')}). Нажмите «Обновить», чтобы подтвердить или отменить.`;
}
export function describeHeldRemovals(held: HeldRemovals) {
  const lines = [
    'Обмен с TickTick остановил массовое удаление, чтобы задачи не пропали по ошибке.',
  ];
  if (held.inTickTick.length)
    lines.push(
      `В игре пропало ${plural(held.inTickTick.length)}: ${names(held.inTickTick)}. Удалить их и в TickTick?`,
    );
  if (held.inGame.length)
    lines.push(
      `В TickTick не найдено ${plural(held.inGame.length)}: ${names(held.inGame)}. Удалить их и в игре?`,
    );
  lines.push(
    '«ОК» — удалить. «Отмена» — оставить всё на месте: удалённое в игре останется в TickTick, а исчезнувшее из TickTick будет создано там заново.',
  );
  return lines.join('\n');
}
async function syncTickTickProject(
  state: GameState,
  connection: TickTickConnection,
  request: <T>(path: string, method?: string, body?: unknown) => Promise<T>,
  allLinks: TickTickConnection['links'],
  taskIds: readonly string[] | undefined,
  tasks: RemoteTask[],
  plan: Plan,
): Promise<TickTickResult> {
  if (!connection.projectId)
    throw new Error('Выбери список TickTick для синхронизации.');
  const project = encodeURIComponent(connection.projectId);
  const result: TickTickResult = {
    connection: {
      ...connection,
      links: { ...connection.links },
      dismissed: [...connection.dismissed],
    },
    changes: [],
    removed: [],
    warnings: [],
  };
  const remoteTasks = new Map(tasks.map((t) => [t.id, t]));
  const syncLink = async (localId: string, link: TickTickLink) => {
    const local = state.quests.find((q) => q.id === localId);
    const path = `/api/project/${project}/task/${encodeURIComponent(link.remoteId)}`;
    if (!local) {
      // Удаление откладывается: решение о массовости принимается по всем спискам сразу.
      plan.deletions.push({
        localId,
        link,
        projectId: connection.projectId,
        name: remoteTasks.get(link.remoteId)?.title ?? 'Задача TickTick',
      });
      return;
    }
    // Existing standalone/imported tasks remain untouched when narrowing the scope.
    if (!canSyncTask(state, local)) {
      result.connection.dismissed.push(link.remoteId);
      delete result.connection.links[localId];
      return;
    }
    // Closed actions remain immutable. Avoid one request per historical quest each minute.
    if (local.done && link.done && !remoteTasks.has(link.remoteId)) return;
    let remote = remoteTasks.get(link.remoteId);
    if (!remote) {
      const moved = plan.elsewhere.get(link.remoteId);
      if (moved && moved !== connection.projectId) {
        // Задачу перенесли в другой сопоставленный список: это не удаление, связь следует за ней.
        result.connection.links[localId] = { ...link, projectId: moved };
        return;
      }
      try {
        remote = await request<RemoteTask>(path);
      } catch (error) {
        // Задача удалена в TickTick: убираем и здесь (выполненные остаются в истории).
        if (isNotFound(error) && !local.done) {
          plan.orphans.push({
            localId,
            link,
            projectId: connection.projectId,
            name: local.name,
          });
          return;
        }
        if (stopsWholeSync(error)) throw error;
        result.warnings.push(
          `${local.name}: ${errorText(error, 'не удалось получить задачу')}. Выполнение и удаление не подтверждены.`,
        );
        return;
      }
    }
    if (remote?.id !== link.remoteId || remote.projectId !== connection.projectId)
      throw new Error('Не удалось подтвердить связь с задачей TickTick.');
    const actions = plan.actions.get(localId) ?? [];
    const baseline = readCheckpoint(link.remote);
    const index = baseline.action ? actions.findIndex(event => event.id === baseline.action) : actions.length;
    // Если контрольного события нет в этой копии, её история устарела или разошлась.
    const pending = index > 0 ? actions.slice(0, index) : [];
    const requestedReopen = !local.done && link.done === true;
    const successor = requestedReopen && tasks.some(task =>
      task.id !== link.remoteId && task.status !== 2 && task.repeatFlag && task.content?.includes(`[PYL:${localId}]`));
    const locallyReopened = requestedReopen && !successor && local.rewardLocked === true &&
      pending.some(event => !event.planningChange && event.id.startsWith('reopen-'));
    const snapshot = localFingerprint(local, state);
    const localChanged = snapshot !== link.local;
    // Перед записью проверяем саму задачу: список мог устареть за время обмена.
    if (remoteTasks.has(link.remoteId) && remote.status !== 2 && (localChanged || local.done) &&
        !(local.done && link.done && remote.repeatFlag)) {
      remote = await request<RemoteTask>(path);
      if (remote?.id !== link.remoteId || remote.projectId !== connection.projectId)
        throw new Error('Не удалось подтвердить связь с задачей TickTick.');
    }
    const remoteWasCompleted = remote.status === 2;
    const remoteChanged = remoteFingerprint(remote) !== baseline.fields;
    const localValues = fingerprintFields(snapshot);
    const baseLocal = fingerprintFields(link.local);
    const currentRemote = fingerprintFields(remoteFingerprint(remote));
    const baseRemote = fingerprintFields(link.remote);
    const remoteValues = remoteFields(remote);
    const repeatChanged = local.tickTickRepeatFlag !== remoteValues.tickTickRepeatFlag;
    if (remoteValues.tickTickRepeatFlag) plan.nativeSeries.add(localId);
    const nextOccurrence = !!remoteValues.tickTickRepeatFlag && remote.status !== 2 && (
      (!!baseRemote && (currentRemote?.startsAt !== baseRemote.startsAt || currentRemote?.dueAt !== baseRemote.dueAt)) ||
      (local.done && link.done === true)
    );
    if (nextOccurrence && (local.done || requestedReopen)) {
      if (repeatChanged) result.changes.push({ id: localId, snapshot, previousRemote: link.remote, remote: { ...remote, status: 0 } });
      if (locallyReopened) result.warnings.push(`${local.name}: TickTick уже перешёл к другому повторению. История не отправлена в новый экземпляр.`);
      result.connection.links[localId] = { ...link, done: true };
      return;
    }
    // Старые связи могли запомнить разные даты игры и TickTick как уже сверенные.
    // Сравниваем нормализованные даты, чтобы другой формат того же момента не вызвал запись.
    const localSchedule = remoteFields({ ...remote, startDate: local.startsAt, dueDate: local.dueAt });
    const scheduleDiffers = localSchedule.startsAt !== remoteValues.startsAt || localSchedule.dueAt !== remoteValues.dueAt;
    const merged = { ...local };
    const conflicts: string[] = [];
    const localMoved = !!baseLocal && (localValues?.startsAt !== baseLocal.startsAt || localValues?.dueAt !== baseLocal.dueAt);
    const remoteMoved = !baseRemote || currentRemote?.startsAt !== baseRemote.startsAt || currentRemote?.dueAt !== baseRemote.dueAt;
    // Начало и конец — один интервал. При двух переносах или отсутствии нового
    // действия берём оба значения TickTick, в том числе при отправке другой правки.
    // У старых связей ещё нет ID события. Проверяем, что перенос действительно
    // начался с подтверждённой даты. Учитываем несколько последовательных правок.
    const startOnly = localValues?.dueAt === baseLocal?.dueAt;
    const previousDate = startOnly ? baseLocal?.startsAt : baseLocal?.dueAt ?? baseLocal?.startsAt;
    const sendSchedule = localMoved && !remoteMoved && pending.some(({ planningChange: change }) =>
      change && change.type !== 'time' && (baseline.action || change.from === (previousDate ?? undefined)));
    const protectSchedule = scheduleDiffers && !sendSchedule;
    const protectDone = remoteWasCompleted && !locallyReopened;
    if (local.done && !remoteWasCompleted && protectSchedule) {
      plan.protectedCount++;
      result.warnings.push(local.name + ' перенесена в TickTick. Выполнение со старой даты не отправлено.');
      return;
    }
    if (protectSchedule) Object.assign(merged, { startsAt: remoteValues.startsAt, dueAt: remoteValues.dueAt });
    if ((protectSchedule && localChanged) || (protectDone && (requestedReopen || localChanged)))
      plan.protectedCount++;
    if (localValues && baseLocal && currentRemote && baseRemote) {
      for (const field of syncFields) {
        if (field === 'startsAt' || field === 'dueAt') continue;
        const changedHere = localValues[field] !== baseLocal[field];
        const changedThere = currentRemote[field] !== baseRemote[field];
        if (!changedHere && changedThere) Object.assign(merged, { [field]: remoteValues[field] });
        else if (changedThere && changedHere && localValues[field] !== currentRemote[field])
          conflicts.push(field);
      }
    } else if (localChanged && remoteChanged) {
      conflicts.push('name', 'notes', 'priority');
    }
    // Не отправляем старую дату даже в составе полного POST с изменённым названием.
    const withoutMove = { ...local, startsAt: baseLocal?.startsAt as string | undefined, dueAt: baseLocal?.dueAt as string | undefined };
    const shouldUpdate = localChanged && (!protectSchedule || localFingerprint(withoutMove, state) !== link.local);
    // Игра знает только три уровня приоритета, и у TickTick «Нет» (0) и «Средний» (3) читаются
    // в игре одинаково как 'normal' — localFingerprint() не может их различить. Если приоритет в
    // игре в этот обмен не менялся, при отправке другой правки (имя, срок, заметка) берём точное
    // значение TickTick как есть, а не пересчитанное из 'normal' обратно в 3 — иначе правка любого
    // другого поля задачи без приоритета («Нет») молча проставляла бы ей в TickTick «Средний».
    const priorityEdited = localValues && baseLocal ? localValues.priority !== baseLocal.priority : localChanged;
    const keepRemotePriority = (payload: ReturnType<typeof remotePayload>, from: RemoteTask) =>
      priorityEdited || from.priority === undefined ? payload : { ...payload, priority: from.priority };
    let reopenedInTickTick = false;
    if (locallyReopened && remoteWasCompleted) {
      remote = await request<RemoteTask>(
        `/api/task/${encodeURIComponent(remote.id)}`,
        'POST',
        { ...keepRemotePriority(remotePayload(merged, state, connection), remote), id: remote.id, status: 0 },
      );
      if (!remote.id)
        throw new Error('TickTick не подтвердил отмену выполнения задачи.');
      remote = { ...remote, status: 0 };
      reopenedInTickTick = true;
    } else if (local.done && remote.status !== 2) {
      if (remoteValues.tickTickRepeatFlag) {
        await request(`${path}/complete-occurrence`, 'POST', {
          startDate: remote.startDate ?? null,
          dueDate: remote.dueDate ?? null,
          repeatFlag: remote.repeatFlag,
        });
      } else {
        await request(`${path}/complete`, 'POST');
      }
      remote = { ...remote, status: 2 };
    }
    if (!local.done && shouldUpdate && !reopenedInTickTick && !protectDone) {
      if (conflicts.length)
        result.warnings.push(`${local.name}: конфликт полей (${conflicts.join(', ')}); для них сохранён вариант PLAY YOUR LIFE, остальные изменения объединены.`);
      remote = await request<RemoteTask>(
        `/api/task/${encodeURIComponent(remote.id)}`,
        'POST',
        { ...keepRemotePriority(remotePayload(merged, state, connection), remote), id: remote.id },
      );
      if (!remote.id)
        throw new Error('Изменение задачи не подтверждено TickTick.');
    }
    const confirmedRemote = remoteFingerprint(remote);
    if (protectDone && localChanged && !local.done) {
      // Правки текста сохраняем локально. POST в закрытую задачу способен вернуть её в активные.
      remote = { ...remote, title: merged.name, content: merged.notes, priority: keepRemotePriority(remotePayload(merged, state, connection), remote).priority };
      if (conflicts.length) result.warnings.push(local.name + ' уже выполнена в TickTick. Правки остались в игре.');
    }
    // Completion wins; reopening an already rewarded action never creates new XP.
    const wasCompleted = !locallyReopened && (
      tasks.find((t) => t.id === link.remoteId)?.status === 2 ||
      remote.status === 2 ||
      remoteWasCompleted
    );
    if (repeatChanged || remoteChanged || wasCompleted || protectSchedule)
      result.changes.push({
        id: localId,
        snapshot,
        previousRemote: link.remote,
        remote: { ...remote, status: wasCompleted ? 2 : remote.status },
      });
    result.connection.links[localId] = {
      remoteId: remote.id,
      local: snapshot,
      remote: checkpoint(confirmedRemote, index < 0 ? baseline.action : actions[0]?.id),
      done: local.done || wasCompleted,
      goalId: local.goalId,
      projectId: connection.projectId,
    };
  };
  for (const [localId, link] of Object.entries(connection.links)) {
    if (plan.stopped) break;
    try {
      await syncLink(localId, link);
    } catch (error) {
      if (stopsWholeSync(error)) {
        plan.stopped = error;
        break;
      }
      // Сбой одной задачи не отменяет уже выполненный обмен остальными.
      const name = state.quests.find((q) => q.id === localId)?.name ?? 'Задача';
      result.warnings.push(
        `${name}: ${errorText(error, 'не удалось обменяться')}. Эта задача будет передана при следующем обмене.`,
      );
    }
  }
  for (const local of state.quests.filter(
    (q) =>
      !q.done &&
      (!taskIds || taskIds.includes(q.id)) &&
      shouldAutoLinkTask(state, q, !!taskIds?.includes(q.id)) &&
      !allLinks[q.id] &&
      taskProject(connection, q) === connection.projectId,
  )) {
    if (plan.stopped) break;
    const ancestors = questRepeatAncestors(state.quests, local);
    if (ancestors.some(parent => plan.nativeSeries.has(parent.id))) {
      result.warnings.push(`${local.name}: повторением управляет TickTick. Локальная задача не отправлена второй раз.`);
      continue;
    }
    if (ancestors.some(parent => plan.uncertainSeries.has(parent.id))) {
      result.warnings.push(`${local.name}: не удалось проверить предыдущее повторение в TickTick. Отправка отложена.`);
      continue;
    }
    try {
      const remote = await request<RemoteTask>('/create', 'POST', {
        ...remotePayload(local, state, connection),
        localId: local.id,
      });
      if (!remote.id)
        throw new Error('TickTick не подтвердил создание задачи.');
      result.connection.links[local.id] = {
        remoteId: remote.id,
        local: localFingerprint(local, state),
        remote: checkpoint(remoteFingerprint(remote), plan.actions.get(local.id)?.[0]?.id),
        goalId: local.goalId,
        projectId: connection.projectId,
      };
      const localDates = remoteFields({ ...remote, startDate: local.startsAt, dueDate: local.dueAt });
      const returnedDates = remoteFields(remote);
      if (remote.status === 2 || localDates.startsAt !== returnedDates.startsAt || localDates.dueAt !== returnedDates.dueAt)
        result.changes.push({
          id: local.id,
          snapshot: localFingerprint(local, state),
          remote,
        });
    } catch (error) {
      if (stopsWholeSync(error)) {
        plan.stopped = error;
        break;
      }
      result.warnings.push(
        `${local.name}: ${errorText(error, 'не удалось создать задачу')}. Повтор — при следующем обмене.`,
      );
    }
  }
  if (!plan.stopped && !result.warnings.length) result.connection.lastSync = new Date().toISOString();
  return result;
}
export async function syncTickTick(
  state: GameState,
  connection: TickTickConnection,
  request: <T>(path: string, method?: string, body?: unknown) => Promise<T> = (
    path,
    method,
    body,
  ) => bridgeRequest(connection, path, method, body),
  taskIds?: readonly string[],
  options: SyncOptions = {},
): Promise<TickTickResult> {
  if (!hasTickTickTargets(connection))
    throw new Error('Сопоставь сферу жизни со списком TickTick.');
  const result: TickTickResult = {
    connection: {
      ...connection,
      links: { ...connection.links },
      dismissed: [...connection.dismissed],
    },
    changes: [],
    removed: [],
    warnings: [],
  }
  const projects = new Set<string>();
  // Читаем все списки, выбранные для сфер: связанная задача могла быть
  // перенесена в другой сопоставленный список, и это не должно выглядеть
  // как удаление в TickTick.
  if (!taskIds && Object.keys(connection.links).length) {
    for (const projectId of Object.values(connection.sphereLists ?? {})) {
      if (projectId) projects.add(projectId);
    }
  }
  const parentIds = new Set<string>();
  for (const task of state.quests) {
    if (
      (taskIds && !taskIds.includes(task.id)) ||
      task.done ||
      !shouldAutoLinkTask(state, task, !!taskIds?.includes(task.id)) ||
      connection.links[task.id]
    )
      continue;
    const project = taskProject(connection, task);
    for (const parent of questRepeatAncestors(state.quests, task)) parentIds.add(parent.id);
    if (project) projects.add(project);
    else
      result.warnings.push(
        `${task.name}: для сферы «${spheres.find((s) => s.id === task.sphere)?.name ?? task.sphere}» не выбран список TickTick. Задача остаётся здесь.`,
      );
  }
  for (const [id, link] of Object.entries(connection.links)) {
    if (taskIds && !taskIds.includes(id) && !parentIds.has(id)) continue;
    const project = link.projectId || connection.projectId;
    if (project) projects.add(project);
  }
  const plan: Plan = {
    actions: syncActions(state), protectedCount: 0,
    deletions: [],
    orphans: [],
    elsewhere: new Map(),
    nativeSeries: new Set(),
    uncertainSeries: new Set(),
    stopped: null,
  };
  // Сначала читаем все списки: так видно, что задача не удалена, а перенесена в другой список.
  const listings = new Map<string, RemoteTask[]>();
  for (const projectId of projects) {
    try {
      const data = await request<{ tasks?: RemoteTask[] }>(
        `/api/project/${encodeURIComponent(projectId)}/data`,
      );
      if (!Array.isArray(data?.tasks))
        throw new Error('TickTick не вернул список задач.');
      listings.set(projectId, data.tasks);
      for (const task of data.tasks) plan.elsewhere.set(task.id, projectId);
    } catch (error) {
      result.warnings.push(
        `Список TickTick ${projectId}: ${errorText(error, 'не удалось обновить задачи')}`,
      );
      if (stopsWholeSync(error)) {
        plan.stopped = error;
        break;
      }
    }
  }
  const nativeIds = new Set([...listings.values()].flat().filter(task => task.repeatFlag?.trim()).map(task => task.id));
  for (const [id, link] of Object.entries(connection.links)) {
    if (nativeIds.has(link.remoteId)) plan.nativeSeries.add(id);
    else if (parentIds.has(id) && !plan.elsewhere.has(link.remoteId) && !plan.stopped) {
      const projectId = link.projectId || connection.projectId;
      if (!projectId) continue;
      try {
        const previous = await request<RemoteTask>(`/api/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(link.remoteId)}`);
        if (previous.repeatFlag?.trim()) plan.nativeSeries.add(id);
      } catch (error) {
        if (!isNotFound(error)) plan.uncertainSeries.add(id);
        if (stopsWholeSync(error)) plan.stopped = error;
      }
    }
  }
  for (const [projectId, tasks] of listings) {
    if (plan.stopped) break;
    const links = Object.fromEntries(
      Object.entries(connection.links).filter(
        ([id, link]) =>
          (!taskIds || taskIds.includes(id)) &&
          (link.projectId || connection.projectId) === projectId,
      ),
    );
    try {
      const batch = await syncTickTickProject(
        state,
        { ...connection, projectId, links },
        request,
        connection.links,
        taskIds,
        tasks,
        plan,
      );
      for (const id of Object.keys(links)) delete result.connection.links[id];
      Object.assign(result.connection.links, batch.connection.links);
      result.connection.dismissed = [
        ...new Set([
          ...result.connection.dismissed,
          ...batch.connection.dismissed,
        ]),
      ];
      result.changes.push(...batch.changes);
      result.removed.push(...batch.removed);
      result.warnings.push(...batch.warnings);
    } catch (error) {
      result.warnings.push(
        `Список TickTick ${projectId}: ${errorText(error, 'не удалось обновить задачи')}`,
      );
    }
  }
  // Задачу, не найденную в своём списке, могли перенести в другой сопоставленный список: это не удаление.
  if (plan.orphans.length && !plan.stopped) {
    const mapped = new Set<string>(
      [
        connection.projectId,
        ...Object.values(connection.sphereLists ?? {}),
        ...Object.values(connection.links).map((link) => link.projectId ?? ''),
      ].filter(Boolean),
    );
    for (const projectId of mapped) {
      if (listings.has(projectId)) continue;
      try {
        const data = await request<{ tasks?: RemoteTask[] }>(
          `/api/project/${encodeURIComponent(projectId)}/data`,
        );
        if (!Array.isArray(data?.tasks)) continue;
        listings.set(projectId, data.tasks);
        for (const task of data.tasks) plan.elsewhere.set(task.id, projectId);
      } catch (error) {
        if (stopsWholeSync(error)) {
          plan.stopped = error;
          break;
        }
      }
    }
    plan.orphans = plan.orphans.filter((item) => {
      const moved = plan.elsewhere.get(item.link.remoteId);
      if (!moved || moved === item.projectId) return true;
      result.connection.links[item.localId] = { ...item.link, projectId: moved };
      return false;
    });
  }
  // Удаления выполняются после всех обменов: массовое удаление требует подтверждения.
  const held: HeldRemovals = { inTickTick: [], inGame: [] };
  const massDeletions = plan.deletions.length >= MASS_REMOVAL_MIN;
  for (const item of plan.deletions) {
    if (plan.stopped) break;
    if (massDeletions && !options.removals) {
      held.inTickTick.push({ id: item.localId, name: item.name });
      continue;
    }
    if (!connection.deleteRemote || (massDeletions && options.removals === 'keep')) {
      result.connection.dismissed.push(item.link.remoteId);
      delete result.connection.links[item.localId];
      continue;
    }
    try {
      await request(
        `/api/project/${encodeURIComponent(item.projectId)}/task/${encodeURIComponent(item.link.remoteId)}`,
        'DELETE',
      );
      delete result.connection.links[item.localId];
    } catch (error) {
      if (isNotFound(error)) {
        result.warnings.push(
          'Удаление в TickTick не подтверждено: задача недоступна.',
        );
        result.connection.dismissed.push(item.link.remoteId);
        delete result.connection.links[item.localId];
      } else if (stopsWholeSync(error)) plan.stopped = error;
      else
        result.warnings.push(
          `${item.name}: ${errorText(error, 'не удалось удалить')}. Удаление будет повторено при следующем обмене.`,
        );
    }
  }
  const massOrphans = plan.orphans.length >= MASS_REMOVAL_MIN;
  for (const item of plan.orphans) {
    if (massOrphans && !options.removals) {
      held.inGame.push({ id: item.localId, name: item.name });
      continue;
    }
    if (massOrphans && options.removals === 'keep') {
      // Связь разрывается, задача остаётся в игре и при следующем обмене создаётся в TickTick заново.
      delete result.connection.links[item.localId];
      continue;
    }
    result.removed.push(item.localId);
    result.connection.dismissed.push(item.link.remoteId);
    delete result.connection.links[item.localId];
  }
  result.protectedCount = plan.protectedCount;
  if (held.inTickTick.length || held.inGame.length) result.held = held;
  if (plan.stopped) {
    result.stopped = errorText(plan.stopped, 'Обмен прерван.');
    result.warnings.push(
      `Обмен прерван: ${result.stopped}. Выполненное сохранено, остальное будет передано позже.`,
    );
  }
  if (!plan.stopped && !result.warnings.length) result.connection.lastSync = new Date().toISOString();
  return result;
}
export function removeTickTickTaskLink(task: Quest): Quest {
  if (!task.tickTickSharedAt && !task.tickTickRepeatFlag) return task;
  const unlinked = { ...task };
  delete unlinked.tickTickSharedAt;
  delete unlinked.tickTickRepeatFlag;
  return unlinked;
}

export function applyTickTickResult(state: GameState, result: TickTickResult) {
  let next = state;
  for (const id of result.removed ?? []) if (next.quests.some((q) => q.id === id && !q.done)) next = removeQuest(next, id);
  const warnings = [...result.warnings];
  const rejected = new Map<string, string>();
  const applied = new Set<string>();
  const blockedCompletions = new Set<string>();
  for (const change of result.changes) {
    let local = next.quests.find((q) => q.id === change.id);
    if (!local || !canSyncTask(next, local)) continue;
    const unchangedSinceRead = localFingerprint(local, next) === change.snapshot;
    const received = remoteFields(change.remote);
    const nativeRepeat = received.tickTickRepeatFlag;
    if (local.done && nativeRepeat && change.remote.status !== 2 && change.previousRemote) {
      const previous = fingerprintFields(change.previousRemote);
      if (previous && ((previous.startsAt ?? undefined) !== received.startsAt ||
          (previous.dueAt ?? undefined) !== received.dueAt)) {
        // Отметка могла появиться после чтения TickTick. Сохраняем дату, к которой она относилась.
        rejected.set(change.id, change.previousRemote);
      }
    }
    if (local.tickTickRepeatFlag !== nativeRepeat) {
      const updated = { ...local };
      if (nativeRepeat) updated.tickTickRepeatFlag = nativeRepeat;
      else delete updated.tickTickRepeatFlag;
      next = { ...next, quests: next.quests.map(task => task.id === updated.id ? updated : task) };
      local = updated;
    }
    if (!local.done && unchangedSinceRead) {
      try {
        next = saveTask(
          next,
          { ...local, ...remoteFields(change.remote) },
          { allowOutsidePlanRange: true },
        );
        applied.add(change.id);
      } catch (error) {
        if (change.previousRemote)
          rejected.set(change.id, change.previousRemote);
        warnings.push(
          `${local.name}: ${error instanceof Error ? error.message : 'проверь сроки проекта'}`,
        );
      }
    } else if (unchangedSinceRead) {
      applied.add(change.id);
    } else if (change.previousRemote) {
      // Keep the old remote baseline too: otherwise a concurrent local edit would be
      // recorded as synced even though the just-finished request wrote an older snapshot.
      rejected.set(change.id, change.previousRemote);
    }
    if (change.remote.status === 2) {
      const task = next.quests.find((q) => q.id === local.id)!;
      const blocked = !task.done && dependencyBlockMessage(next.quests, task);
      if (blocked) { warnings.push(`${local.name}: ${blocked}`); blockedCompletions.add(local.id); }
      else next = completeQuest(next, local.id);
    }
  }
  const connection = {
    ...result.connection,
    links: { ...result.connection.links },
  };
  const linkedIds = new Set(Object.keys(connection.links));
  const linkedAt = new Date().toISOString();
  const quests = next.quests.map((task) => {
    if (linkedIds.has(task.id))
      return task.tickTickSharedAt ? task : { ...task, tickTickSharedAt: linkedAt };
    return removeTickTickTaskLink(task);
  });
  if (quests.some((task, index) => task !== next.quests[index]))
    next = { ...next, quests };
  const actions = syncActions(next);
  for (const [id, link] of Object.entries(connection.links)) {
    const task = next.quests.find((q) => q.id === id);
    if (task && applied.has(id) && !rejected.has(id))
      connection.links[id] = { ...link, local: localFingerprint(task, next), remote: checkpoint(link.remote, actions.get(id)?.[0]?.id ?? readCheckpoint(link.remote).action) };
  }
  for (const [id, remote] of rejected)
    if (connection.links[id])
      connection.links[id] = { ...connection.links[id], remote };
  for (const id of blockedCompletions)
    if (connection.links[id]) connection.links[id] = { ...connection.links[id], done: false };
  return { state: next, connection, warnings };
}
