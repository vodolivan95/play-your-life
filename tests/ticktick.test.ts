import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeQuest, initialState, removeQuest, reopenQuest } from '../src/game.ts';
import { saveGoal, saveTask } from '../src/planning.ts';
import {
  applyTickTickResult,
  newConnection,
  syncTickTick,
  matchSphereLists,
  remoteFields,
  removeTickTickTaskLink,
  remoteFingerprint,
  remotePayload,
  TICKTICK_AUTO_LINK_FROM,
} from '../src/ticktick.ts';
import type { RemoteTask } from '../src/ticktick.ts';
import { isTickTickAutoSyncDue, TICKTICK_AUTO_SYNC_INTERVAL_MS, TICKTICK_CALENDAR_REFRESH_INTERVAL_MS } from '../src/ticktickScheduler.ts';
function setup() {
  const state = initialState();
  state.profile = {
    ...state.profile,
    mode: 'personal',
    onboardingComplete: true,
  };
  state.quests = [{ ...state.quests[0], goalId: 'b2', createdAt: `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z` }];
  const connection = newConnection('https://bridge.example/');
  connection.projectId = 'life';
  connection.sphereLists = { english: 'life' };
  return { state, connection };
}
test('новый повтор в TickTick не создаёт независимую игровую копию', async () => {
  const { state, connection } = setup();
  const task = state.quests[0];
  task.repeat = 'daily';
  const api = upstream();
  let result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const remoteId = result.connection.links[task.id].remoteId;
  api.tasks.get(remoteId)!.repeatFlag = 'RRULE:FREQ=DAILY';
  result = applyTickTickResult(result.state, await syncTickTick(result.state, result.connection, api.request));
  const completed = completeQuest(result.state, task.id);
  assert.equal(completed.quests.length, 1, 'следующий экземпляр ведёт только TickTick');
});
test('после отключения TickTick собственное правило задачи снова создаёт повтор в игре', () => {
  const { state, connection } = setup();
  const task = state.quests[0];
  task.repeat = 'daily';
  task.tickTickRepeatFlag = 'RRULE:FREQ=DAILY';
  task.tickTickSharedAt = '2026-10-01T10:00:00Z';

  const unlinkedStates = [
    { ...state, quests: state.quests.map(removeTickTickTaskLink) },
    applyTickTickResult(state, { connection, changes: [], removed: [], warnings: [] }).state,
  ];
  for (const unlinked of unlinkedStates) {
    assert.equal(unlinked.quests[0].tickTickRepeatFlag, undefined);
    assert.equal(unlinked.quests[0].tickTickSharedAt, undefined);
    const completed = completeQuest(unlinked, task.id);
    assert.equal(completed.quests.filter(q => q.repeatParentId === task.id).length, 1);
  }
  assert.equal(completeQuest(state, task.id).quests.length, 1);
});
test('завершение серии отправляется один раз и не закрывает следующее наступление той же задачи', async () => {
  const { state, connection } = setup();
  const task = state.quests[0];
  task.repeat = 'daily';
  task.dueAt = '2026-10-01';
  const api = upstream();
  let result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const remoteId = result.connection.links[task.id].remoteId;
  const current = api.tasks.get(remoteId)!;
  current.repeatFlag = 'RRULE:FREQ=DAILY';
  // Пользователь успел завершить задачу до получения нового правила.
  const finished = completeQuest(result.state, task.id);
  assert.equal(finished.quests.length, 2);
  let completions = 0;
  const request: typeof api.request = async (path, method, body) => {
    if (path.endsWith('/complete-occurrence')) {
      completions++;
      current.dueDate = '2026-10-02';
      return undefined as never;
    }
    return api.request(path, method, body);
  };
  result = applyTickTickResult(finished, await syncTickTick(finished, result.connection, request));
  result = applyTickTickResult(result.state, await syncTickTick(result.state, result.connection, request));
  assert.equal(result.connection.links[task.id].done, true);
  assert.equal(completions, 1);
  assert.equal(api.calls.filter(call => call.path === '/create').length, 1);
  assert.equal(current.dueDate, '2026-10-02');
});
test('поздно обнаруженная серия TickTick блокирует экспорт потомков и создание новых копий', async () => {
  const { state, connection } = setup();
  const task = state.quests[0];
  task.repeat = 'daily';
  const api = upstream();
  const linked = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const finished = completeQuest(linked.state, task.id);
  const child = finished.quests.find(q => q.repeatParentId === task.id)!;
  const finishedChild = completeQuest(finished, child.id);
  const grandchild = finishedChild.quests.find(q => q.repeatParentId === child.id)!;
  const remote = api.tasks.get(linked.connection.links[task.id].remoteId)!;
  remote.repeatFlag = 'RRULE:FREQ=DAILY';
  remote.dueDate = '2026-10-02';
  const partial = await syncTickTick(finishedChild, linked.connection, api.request, [grandchild.id]);
  assert.equal(partial.connection.links[grandchild.id], undefined);
  const synced = applyTickTickResult(finishedChild, await syncTickTick(finishedChild, partial.connection, api.request));
  assert.equal(api.calls.filter(call => call.path === '/create').length, 1);
  assert.equal(completeQuest(synced.state, grandchild.id).quests.length, 3);
});

test('отметка в пути не закрывает новое наступление, полученное от TickTick', async () => {
  const { state, connection } = setup();
  const task = state.quests[0];
  task.dueAt = '2026-10-01';
  const api = upstream();
  const first = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const remote = api.tasks.get(first.connection.links[task.id].remoteId)!;
  remote.repeatFlag = 'RRULE:FREQ=DAILY';
  const confirmed = applyTickTickResult(first.state, await syncTickTick(first.state, first.connection, api.request));
  remote.dueDate = '2026-10-02';
  const inFlight = await syncTickTick(confirmed.state, confirmed.connection, api.request);
  const completed = completeQuest(confirmed.state, task.id);
  const applied = applyTickTickResult(completed, inFlight);
  assert.equal(applied.connection.links[task.id].remote, confirmed.connection.links[task.id].remote);
  const synced = await syncTickTick(applied.state, applied.connection, api.request);
  assert.equal(synced.connection.links[task.id].done, true);
  assert.equal(api.calls.filter(call => call.path.endsWith('/complete-occurrence')).length, 0);
});

function upstream(initial: RemoteTask[] = []) {
  const tasks = new Map(initial.map((t) => [t.id, { ...t }]));
  const calls: { path: string; method: string; body?: unknown }[] = [];
  async function request<T>(
    path: string,
    method = 'GET',
    body?: unknown,
  ): Promise<T> {
    calls.push({ path, method, body });
    let result: unknown;
    const payload = body as Partial<RemoteTask> & { localId?: string };
    if (/^\/api\/project\/[^/]+\/data$/.test(path))
      result = {
        tasks: [...tasks.values()].filter(
          (t) =>
            t.status !== 2 &&
            t.projectId === decodeURIComponent(path.split('/')[3]),
        ),
      };
    else if (path === '/create') {
      const id = `remote-${tasks.size + 1}`;
      const task = {
        ...payload,
        id,
        projectId: payload.projectId!,
        status: 0,
      } as RemoteTask;
      tasks.set(id, task);
      result = task;
    } else if (path.startsWith('/api/task/')) {
      const id = path.split('/').at(-1)!;
      const task = { ...tasks.get(id), ...payload } as RemoteTask;
      tasks.set(id, task);
      result = task;
    } else {
      const id = path.split('/').at(path.endsWith('/complete') ? -2 : -1)!;
      const task = tasks.get(id);
      if (!task || task.projectId !== decodeURIComponent(path.split('/')[3]))
        throw new Error('Не найдено (404)');
      if (path.endsWith('/complete')) {
        task.status = 2;
        result = null;
      } else if (method === 'DELETE') {
        tasks.delete(id);
        result = null;
      } else result = task;
    }
    return structuredClone(result) as T;
  }
  return { request, tasks, calls };
}
const remote = (id: string, title = 'Из TickTick'): RemoteTask => ({
  id,
  projectId: 'life',
  title,
  content: 'Реальная задача',
  priority: 3,
  status: 0,
});
test('зависимости: завершение TickTick ждёт предшественника без повторной награды и обратного открытия', async () => {
  const { state, connection } = setup();
  state.quests.push({ ...state.quests[0], id: 'prior', name: 'Предшественник', goalId: undefined, startsAt: undefined, dueAt: undefined });
  state.quests[0].planning = { dependencyIds: ['prior'] };
  const api = upstream();
  let current = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const id = state.quests[0].id;
  const remoteId = current.connection.links[id].remoteId;
  api.tasks.get(remoteId)!.status = 2;
  const xp = current.state.xp;
  current = applyTickTickResult(current.state, await syncTickTick(current.state, current.connection, api.request));
  assert.equal(current.state.quests[0].done, false);
  assert.equal(current.state.xp, xp);
  assert.match(current.warnings.join(' '), /предшественники/);
  current = applyTickTickResult(current.state, await syncTickTick(current.state, current.connection, api.request));
  assert.equal(api.tasks.get(remoteId)!.status, 2, 'блокировка не означает намеренную отмену внешнего выполнения');
  const ready = completeQuest(current.state, 'prior');
  current = applyTickTickResult(ready, await syncTickTick(ready, current.connection, api.request));
  assert.equal(current.state.quests[0].done, true);
  const earned = current.state.xp;
  current = applyTickTickResult(current.state, await syncTickTick(current.state, current.connection, api.request));
  assert.equal(current.state.xp, earned);
});
test('фоновая автосинхронизация TickTick выдерживает интервал в пять минут', () => {
  const lastSync = 1_800_000_000_000;
  assert.equal(TICKTICK_AUTO_SYNC_INTERVAL_MS, 5 * 60 * 1000);
  assert.equal(isTickTickAutoSyncDue(lastSync, lastSync + TICKTICK_AUTO_SYNC_INTERVAL_MS - 1), false);
  assert.equal(isTickTickAutoSyncDue(lastSync, lastSync + TICKTICK_AUTO_SYNC_INTERVAL_MS), true);
  assert.equal(isTickTickAutoSyncDue(0, lastSync), true);
});
test('автоматическая сверка открытого календаря TickTick выполняется каждые 15 минут', () => {
  assert.equal(TICKTICK_CALENDAR_REFRESH_INTERVAL_MS, 15 * 60 * 1000);
});
test('подключение принимает только корневой HTTPS адрес и создаёт случайный ключ', () => {
  assert.throws(() => newConnection('http://example.com'));
  assert.throws(() => newConnection('https://login:secret@example.com'));
  assert.throws(() => newConnection('https://example.com/api'));
  const first = newConnection('https://example.com');
  assert.match(first.key, /^[a-f0-9]{64}$/);
  assert.notEqual(first.key, newConnection('https://example.com').key);
});
test('создание и повторная синхронизация не создают копии и не выдают XP', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = result.state;
  connection = result.connection;
  assert.equal(state.xp, 2450);
  assert.equal(Object.keys(connection.links).length, 1);
  result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(api.calls.filter((c) => c.path === '/create').length, 1);
  assert.equal(result.state.xp, 2450);
  assert.equal(result.state, state, 'пустой повторный обмен не создаёт новую ссылку GameState');
});
test('автоматически связывает активные задачи с 1 октября и новые; старые — только по явному запросу', async () => {
  const { state, connection } = setup();
  const base = state.quests[0];
  const task = (id: string, createdAt: string, patch: Partial<typeof base> = {}) => ({
    ...base,
    id,
    goalId: undefined,
    sourceType: 'USER_CREATED' as const,
    ownerId: 'player',
    createdAt,
    ...patch,
  });
  state.quests = [
    task('before-october', '2026-09-30T23:59:59.999Z'),
    task('october-active', `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z`, {
      startsAt: '2026-10-02T09:00:00.000Z',
      dueAt: '2026-10-02T10:30:00.000Z',
    }),
    task('new-active', '2026-11-07T08:00:00.000Z', {
      startsAt: '2026-11-08T12:00:00.000Z',
      dueAt: '2026-11-08T13:00:00.000Z',
    }),
    task('completed', `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z`, { done: true }),
    task('wont-do', `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z`, { wontDo: true }),
    task('sync-disabled', `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z`, { tickTickSync: false }),
    task('system', `${TICKTICK_AUTO_LINK_FROM}T00:00:00.000Z`, { sourceType: 'SYSTEM' }),
  ];
  const api = upstream();
  const applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  assert.deepEqual(Object.keys(applied.connection.links).sort(), ['new-active', 'october-active']);
  assert.equal(applied.state.quests.find((q) => q.id === 'october-active')?.tickTickSharedAt !== undefined, true);
  assert.equal(api.calls.filter((call) => call.path === '/create').length, 2);
  const octoberRemote = api.tasks.get(applied.connection.links['october-active'].remoteId)!;
  assert.equal(remoteFields(octoberRemote).startsAt, '2026-10-02T09:00:00.000Z');
  assert.equal(remoteFields(octoberRemote).dueAt, '2026-10-02T10:30:00.000Z');

  await syncTickTick(applied.state, applied.connection, api.request);
  assert.equal(api.calls.filter((call) => call.path === '/create').length, 2, 'повтор не создаёт копии');

  const manuallyLinked = await syncTickTick(state, connection, api.request, ['before-october']);
  assert.ok(manuallyLinked.connection.links['before-october'], 'старую задачу можно связать явно');
});
test('перенос связанной задачи в другой сопоставленный список не считается удалением', async () => {
  const { state, connection } = setup();
  connection.sphereLists = { english: 'life', health: 'health-list' };
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const id = state.quests[0].id;
  const remoteId = first.connection.links[id].remoteId;
  api.tasks.set(remoteId, { ...api.tasks.get(remoteId)!, projectId: 'health-list' });
  const result = applyTickTickResult(
    first.state,
    await syncTickTick(first.state, first.connection, api.request),
  );
  assert.equal(result.state.quests.length, 1);
  assert.equal(result.connection.links[id].projectId, 'health-list');
  assert.ok(api.calls.some(c => c.path === '/api/project/health-list/data'));
});
test('редактирование в обе стороны, выполнение и повторное открытие не фармят XP', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  const id = state.quests[0].id;
  const rid = connection.links[id].remoteId;
  state = saveTask(state, {
    ...state.quests[0],
    name: 'Новый шаг',
    startsAt: '2027-03-01T10:00:00.000Z',
    dueAt: '2027-03-01T11:00:00.000Z',
    priority: 'high',
  });
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  assert.equal(api.tasks.get(rid)!.title, 'Новый шаг');
  assert.equal(api.tasks.get(rid)!.priority, 5);
  assert.equal(remoteFields(api.tasks.get(rid)!).startsAt, '2027-03-01T10:00:00.000Z');
  assert.equal(remoteFields(api.tasks.get(rid)!).dueAt, '2027-03-01T11:00:00.000Z');
  api.tasks.set(rid, {
    ...api.tasks.get(rid)!,
    title: 'Изменено в TickTick',
    startDate: '2027-03-01T11:30:00+0000',
    dueDate: '2027-03-01T12:00:00+0000',
  });
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  assert.equal(state.quests[0].name, 'Изменено в TickTick');
  assert.equal(state.quests[0].startsAt, '2027-03-01T11:30:00.000Z');
  assert.equal(state.quests[0].dueAt, '2027-03-01T12:00:00.000Z');
  api.tasks.get(rid)!.status = 2;
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  assert.equal(state.xp, 2470);
  assert.equal(state.completed, 1);
  assert.equal(state.quests[0].done, true);
  api.tasks.get(rid)!.status = 0;
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(applied.state.xp, 2470);
  assert.equal(api.tasks.get(rid)!.status, 2);
  assert.equal(applied.state.completed, 1);
});
test('отмена выполнения в игре переоткрывает связанную задачу TickTick', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = applied.state;
  connection = applied.connection;
  const id = state.quests[0].id;
  const remoteId = connection.links[id].remoteId;

  state = completeQuest(state, id);
  applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = applied.state;
  connection = applied.connection;
  assert.equal(api.tasks.get(remoteId)!.status, 2);
  const earned = { xp: state.xp, coins: state.coins, completed: state.completed };

  state = reopenQuest(state, id);
  applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  assert.equal(api.tasks.get(remoteId)!.status, 0);
  assert.equal(applied.state.quests.find((q) => q.id === id)!.done, false);
  assert.equal(applied.connection.links[id].done, false);
  assert.deepEqual({ xp: applied.state.xp, coins: applied.state.coins, completed: applied.state.completed }, earned);
  assert.ok(api.calls.some((call) => call.path === `/api/task/${remoteId}` && (call.body as { status?: number }).status === 0));
});
test('посторонние задачи TickTick не импортируются и не изменяются', async () => {
  const { state, connection } = setup();
  state.quests = [];
  const api = upstream([remote('foreign')]);
  const result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(result.state.quests.length, 0);
  assert.equal(Object.keys(result.connection.links).length, 0);
  assert.equal(api.calls.length, 0);
  assert.deepEqual(api.tasks.get('foreign'), remote('foreign'));
});
test('одновременная правка сохраняет локальный план, подтверждённое выполнение выигрывает', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  const rid = connection.links[state.quests[0].id].remoteId;
  state = saveTask(state, { ...state.quests[0], name: 'Локальная правка' });
  api.tasks.get(rid)!.title = 'Удалённая правка';
  api.tasks.get(rid)!.status = 2;
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(applied.state.quests[0].name, 'Локальная правка');
  assert.equal(applied.state.quests[0].done, true);
  assert.equal(applied.state.xp, state.xp + 20);
  assert.equal(applied.warnings.length, 1);
});
test('одиночная задача без цели создаётся в TickTick, а системные задачи не передаются', async () => {
  const { state, connection } = setup();
  const base = state.quests[0];
  state.quests = [
    { ...base, id: 'solo', goalId: undefined, stageId: undefined, sourceType: 'USER_CREATED' },
    { ...base, id: 'sys', goalId: undefined, stageId: undefined, sourceType: 'SYSTEM' },
  ];
  const api = upstream();
  const result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  assert.ok(result.connection.links.solo);
  assert.equal(result.connection.links.sys, undefined);
  assert.equal(api.calls.filter((c) => c.path === '/create').length, 1);
});
test('перенос срока и переименование в TickTick отражаются в игре', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = result.state;
  connection = result.connection;
  const id = state.quests[0].id;
  const remote = api.tasks.get(connection.links[id].remoteId)!;
  remote.dueDate = '2026-11-20T09:00:00+0000';
  remote.title = 'Перенесено в TickTick';
  result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const q = result.state.quests.find((x) => x.id === id)!;
  assert.equal(q.name, 'Перенесено в TickTick');
  assert.equal(new Date(q.dueAt!).toISOString().slice(0, 10), '2026-11-20');
  // Обратно: перенос в игре уходит в TickTick.
  state = saveTask(result.state, { ...q, dueAt: '2026-12-01T09:00:00.000Z' });
  connection = result.connection;
  await syncTickTick(state, connection, api.request);
  assert.match(String(api.tasks.get(connection.links[id].remoteId)!.dueDate), /^2026-12-01/);
});
test('разные даты, ранее записанные в базу связи, исправляются без повторной записи в TickTick', async () => {
  const { state, connection } = setup();
  const api = upstream();
  const linked = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const id = linked.state.quests[0].id;
  const link = linked.connection.links[id];
  const task = api.tasks.get(link.remoteId)!;
  task.dueDate = '2026-11-28T17:00:00+0300';
  link.remote = remoteFingerprint(task);
  api.calls.length = 0;
  const next = applyTickTickResult(linked.state, await syncTickTick(linked.state, linked.connection, api.request));
  assert.equal(next.state.quests[0].dueAt, '2026-11-28T14:00:00.000Z');
  assert.ok(api.calls.every(call => call.method === 'GET'));
});
test('удалённая в TickTick задача удаляется и в игре, без награды и повторного создания', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = result.state;
  connection = result.connection;
  const xp = state.xp;
  api.tasks.clear();
  result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(result.state.quests.length, 0);
  assert.equal(result.state.xp, xp);
  assert.equal(api.calls.filter((c) => c.path === '/create').length, 1);
  const again = applyTickTickResult(result.state, await syncTickTick(result.state, result.connection, api.request));
  assert.equal(again.state.quests.length, 0);
  assert.equal(api.calls.filter((c) => c.path === '/create').length, 1);
});
test('локальное удаление по умолчанию удаляет задачу и в TickTick, обратно она не приходит', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = removeQuest(result.state, state.quests[0].id);
  connection = result.connection;
  result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(result.state.quests.length, 0);
  assert.equal(api.tasks.size, 0);
  const repeated = applyTickTickResult(
    result.state,
    await syncTickTick(result.state, result.connection, api.request),
  );
  assert.equal(repeated.state.quests.length, 0);
});
test('удаление в TickTick работает только для связанной задачи при включённой настройке', async () => {
  let { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  connection = { ...first.connection, deleteRemote: true };
  state = removeQuest(first.state, state.quests[0].id);
  await syncTickTick(state, connection, api.request);
  assert.equal(api.tasks.size, 0);
  assert.equal(api.calls.filter((c) => c.method === 'DELETE').length, 1);
});
test('изменённый во время запроса текст не затирается ответом TickTick', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = first.state;
  connection = first.connection;
  const rid = connection.links[state.quests[0].id].remoteId;
  api.tasks.get(rid)!.title = 'Старый ответ сервера';
  const result = await syncTickTick(state, connection, api.request);
  const edited = saveTask(state, {
    ...state.quests[0],
    name: 'Новейшая правка',
  });
  first = applyTickTickResult(edited, result);
  assert.equal(first.state.quests[0].name, 'Новейшая правка');
  assert.equal(first.state.xp, state.xp);
  const retried = applyTickTickResult(
    first.state,
    await syncTickTick(first.state, first.connection, api.request),
  );
  assert.equal(api.tasks.get(rid)!.title, 'Новейшая правка');
  assert.equal(retried.state.quests[0].name, 'Новейшая правка');
});
test('повреждённый снимок связи не прерывает синхронизацию', async () => {
  let { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = saveTask(first.state, { ...first.state.quests[0], name: 'Правка в игре' });
  connection = first.connection;
  const id = state.quests[0].id;
  const remoteId = connection.links[id].remoteId;
  connection.links[id] = { ...connection.links[id], remote: 'legacy-invalid-snapshot' };
  api.tasks.get(remoteId)!.title = 'Правка в TickTick';

  const result = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  assert.equal(api.tasks.get(remoteId)!.title, 'Правка в игре');
  assert.equal(result.state.quests[0].name, 'Правка в игре');
  assert.match(result.warnings[0], /конфликт полей/);
});
test('выполнение TickTick двигает цель, перенесённый срок задачи остаётся синхронизированным', async () => {
  let { state, connection } = setup();
  state.quests = [];
  state = saveGoal(state, {
    name: 'Короткая цель',
    sphere: 'english',
    target: 100,
    reward: 100,
    progressMode: 'tasks',
    startsAt: '2027-03-01T00:00:00.000Z',
    dueAt: '2027-03-02T00:00:00.000Z',
  });
  const goal = state.goals.at(-1)!;
  state = saveTask(state, {
    name: 'Шаг',
    sphere: 'english',
    difficulty: 'Medium',
    goalId: goal.id,
    startsAt: '2027-03-01T09:00:00.000Z',
    dueAt: '2027-03-01T10:00:00.000Z',
  });
  const api = upstream();
  let result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = result.state;
  connection = result.connection;
  const rid = connection.links[state.quests[0].id].remoteId;
  api.tasks.get(rid)!.dueDate = '2027-03-03T00:00:00+0000';
  result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(result.state.quests[0].dueAt, '2027-03-03');
  assert.equal(result.warnings.length, 0);
  api.tasks.get(rid)!.dueDate = '2027-03-01T10:00:00+0000';
  api.tasks.get(rid)!.status = 2;
  result = applyTickTickResult(
    result.state,
    await syncTickTick(result.state, result.connection, api.request),
  );
  assert.equal(result.state.goals.at(-1)!.current, 100);
  assert.equal(result.state.xp - state.xp, 120);
});

test('удаление уже недоступной задачи не блокирует остальные задачи', async () => {
  let { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = removeQuest(first.state, state.quests[0].id);
  connection = { ...first.connection, deleteRemote: true };
  api.tasks.clear();
  const result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(Object.keys(result.connection.links).length, 0);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.state.xp, state.xp);
});

test('история выполненных задач не создаёт отдельные запросы при каждом обновлении', async () => {
  let { state, connection } = setup();
  const api = upstream();
  let applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  state = applied.state;
  connection = applied.connection;
  api.tasks.get(connection.links[state.quests[0].id].remoteId)!.status = 2;
  applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const before = api.calls.length;
  await syncTickTick(applied.state, applied.connection, api.request);
  assert.equal(api.calls.length - before, 1);
  assert.equal(api.calls.at(-1)!.path, '/api/project/life/data');
});

test('в TickTick создаются только новые подзадачи, а не цели, этапы и самостоятельные квесты', async () => {
  const { state, connection } = setup();
  state.quests.push({
    ...state.quests[0],
    id: 'standalone',
    name: 'Самостоятельный квест',
    goalId: undefined,
  });
  state.quests.push({
    ...state.quests[0],
    id: 'orphan',
    goalId: 'unknown-goal',
  });
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(api.tasks.size, 1);
  assert.equal(api.calls.filter((c) => c.method === 'POST').length, 1);
  assert.equal(api.calls.find((c) => c.method === 'POST')!.path, '/create');
  const before = api.calls.length;
  const next = saveTask(first.state, {
    name: 'Новая подзадача',
    sphere: 'english',
    difficulty: 'Medium',
    goalId: 'b2',
  });
  const second = applyTickTickResult(
    next,
    await syncTickTick(next, first.connection, api.request),
  );
  assert.equal(api.tasks.size, 2);
  assert.equal(
    api.calls.slice(before).filter((c) => c.path === '/create').length,
    1,
  );
  assert.equal(second.state.goals.length, state.goals.length);
  assert.equal(
    api.calls.some((c) => c.method === 'POST' && c.path.includes('/project')),
    false,
  );
});

test('старые связи самостоятельных задач отключаются без изменения или удаления TickTick', async () => {
  const { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const converted = {
    ...first.state,
    quests: first.state.quests.map((q) => ({ ...q, goalId: undefined })),
  };
  const before = api.calls.length;
  const result = applyTickTickResult(
    converted,
    await syncTickTick(
      converted,
      { ...first.connection, deleteRemote: true },
      api.request,
    ),
  );
  assert.equal(api.tasks.size, 1);
  assert.equal(Object.keys(result.connection.links).length, 0);
  assert.equal(result.state.quests.length, 1);
  assert.equal(result.state.xp, state.xp);
  assert.equal(
    api.calls.slice(before).some((c) => c.method !== 'GET'),
    false,
  );
});

test('ответ TickTick не завершает задачу, отвязанную от цели во время запроса', async () => {
  const { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  api.tasks.get(Object.values(first.connection.links)[0].remoteId)!.status = 2;
  const pending = await syncTickTick(
    first.state,
    first.connection,
    api.request,
  );
  const detached = {
    ...first.state,
    quests: first.state.quests.map((q) => ({ ...q, goalId: undefined })),
  };
  const result = applyTickTickResult(detached, pending);
  assert.equal(result.state.quests[0].done, false);
  assert.equal(result.state.xp, state.xp);
});

test('сопоставление по названиям учитывает эмодзи и регистр, сохраняет ручной выбор и пропускает неоднозначность', () => {
  const mappings = matchSphereLists(
    [
      { id: 'health-list', name: '❤️ ЗДОРОВЬЕ ' },
      { id: 'english-list', name: 'Английский' },
      { id: 'sport-1', name: 'Спорт' },
      { id: 'sport-2', name: '🏃 Спорт' },
    ],
    { english: 'manual-list', finance: '' },
  );
  assert.equal(mappings.health, 'health-list');
  assert.equal(mappings.english, 'manual-list');
  assert.equal(mappings.finance, '');
  assert.equal(mappings.sport, undefined);
  assert.equal(mappings.hobby, undefined);
});
function withHealthGoal(state: ReturnType<typeof initialState>) {
  let next = saveGoal(state, {
    name: 'Забота о здоровье',
    sphere: 'health',
    target: 100,
    reward: 200,
    progressMode: 'tasks',
  });
  const goalId = next.goals.at(-1)!.id;
  for (const name of ['Прогулка 30 минут', 'Утренняя зарядка'])
    next = saveTask(next, {
      name,
      sphere: 'health',
      difficulty: 'Medium',
      goalId,
    });
  return next;
}
test('подзадачи здоровья и английского попадают в свои списки, выполнение обновляет только нужную цель', async () => {
  const fixture = setup();
  let state = fixture.state;
  const connection = fixture.connection;
  state = withHealthGoal(state);
  connection.sphereLists = { health: 'health-list', english: 'english-list' };
  const api = upstream();
  let applied = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const english = applied.state.quests.find((q) => q.sphere === 'english')!;
  const health = applied.state.quests.find((q) => q.sphere === 'health')!;
  assert.equal(
    api.tasks.get(applied.connection.links[english.id].remoteId)!.projectId,
    'english-list',
  );
  const healthRemote = applied.connection.links[health.id].remoteId;
  assert.equal(api.tasks.get(healthRemote)!.projectId, 'health-list');
  api.tasks.get(healthRemote)!.status = 2;
  const before = applied.state;
  applied = applyTickTickResult(
    applied.state,
    await syncTickTick(applied.state, applied.connection, api.request),
  );
  assert.equal(applied.state.goals.at(-1)!.current, 50);
  assert.equal(applied.state.spheres.health.xp - before.spheres.health.xp, 20);
  assert.equal(applied.state.spheres.english.xp, before.spheres.english.xp);
  assert.equal(applied.state.quests.find((q) => q.id === health.id)!.done, true);
  assert.equal(
    applied.state.quests.find((q) => q.id === english.id)!.done,
    false,
  );
});
test('без сопоставления сферы новая задача не отправляется в старый общий список', async () => {
  const fixture = setup();
  let state = fixture.state;
  const connection = fixture.connection;
  state = withHealthGoal(state);
  connection.sphereLists = { health: 'health-list' };
  const api = upstream();
  const result = await syncTickTick(state, connection, api.request);
  assert.equal(api.tasks.size, 2);
  assert.ok(
    [...api.tasks.values()].every((q) => q.projectId === 'health-list'),
  );
  assert.equal(result.warnings.length, 1);
  assert.equal(
    Object.keys(result.connection.links).some((id) => id === 'english-1'),
    false,
  );
  assert.equal(
    api.calls.some((c) => c.path.includes('/life/')),
    false,
  );
});
test('сферы могут использовать один существующий список без повторных запросов и дублей', async () => {
  const fixture = setup();
  let state = fixture.state;
  const connection = fixture.connection;
  state = withHealthGoal(state);
  connection.sphereLists = { english: 'shared', health: 'shared' };
  const api = upstream();
  let result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  assert.equal(api.tasks.size, 3);
  assert.equal(
    api.calls.filter((c) => c.path === '/api/project/shared/data').length,
    1,
  );
  result = applyTickTickResult(
    result.state,
    await syncTickTick(result.state, result.connection, api.request),
  );
  assert.equal(api.tasks.size, 3);
  assert.equal(Object.keys(result.connection.links).length, 3);
});
test('смена сопоставления направляет новые подзадачи в новый список и сохраняет старые связи', async () => {
  const { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const next = saveTask(first.state, {
    name: 'Новая подзадача английского',
    sphere: 'english',
    difficulty: 'Medium',
    goalId: 'b2',
  });
  const result = applyTickTickResult(
    next,
    await syncTickTick(
      next,
      { ...first.connection, sphereLists: { english: 'new-english' } },
      api.request,
    ),
  );
  assert.equal(result.connection.links['english-1'].projectId, 'life');
  assert.equal(api.tasks.size, 2);
  assert.equal(
    api.tasks.get(result.connection.links[next.quests.at(-1)!.id].remoteId)!
      .projectId,
    'new-english',
  );
});
test('старые сохранённые связи читаются из прежнего списка без создания новых задач', async () => {
  const { state, connection } = setup();
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const legacy = structuredClone(first.connection);
  delete legacy.sphereLists;
  for (const link of Object.values(legacy.links)) delete link.projectId;
  const remoteId = legacy.links['english-1'].remoteId;
  api.tasks.get(remoteId)!.status = 2;
  const result = applyTickTickResult(
    first.state,
    await syncTickTick(first.state, legacy, api.request),
  );
  assert.equal(result.state.quests[0].done, true);
  assert.equal(result.connection.links['english-1'].projectId, 'life');
  assert.equal(api.tasks.size, 1);
});
test('ошибка одного списка не мешает отправке задач в другой', async () => {
  const fixture = setup();
  let state = fixture.state;
  const connection = fixture.connection;
  state = withHealthGoal(state);
  connection.sphereLists = { english: 'life', health: 'health-list' };
  const api = upstream();
  const request = async <T>(
    path: string,
    method?: string,
    body?: unknown,
  ): Promise<T> => {
    if (path === '/api/project/life/data') throw new Error('Список недоступен');
    return api.request<T>(path, method, body);
  };
  const result = await syncTickTick(state, connection, request);
  assert.equal(api.tasks.size, 2);
  assert.equal(Object.keys(result.connection.links).length, 2);
  assert.equal(result.warnings.length, 1);
});

test('названия списков с фотографии сопоставляют девять сфер, английский предпочитает «Английский язык», работа остаётся отдельно', () => {
  const names = [
    'Здоровье',
    'Спорт',
    'Саморазвитие',
    'Английский язык',
    'Финансы',
    'Работа',
    'Совместные задачи',
    'Вождение',
    'Задачи',
    'Досуг и хобби',
  ];
  const projects = names.map((name, i) => ({ id: `list-${i}`, name }));
  projects.push({ id: 'legacy-english', name: 'Английский' });
  const mapping = matchSphereLists(projects);
  assert.equal(Object.keys(mapping).length, 9);
  assert.equal(mapping.english, 'list-3');
  assert.equal(mapping.health, 'list-0');
  assert.equal(Object.values(mapping).includes('list-5'), false);
});

test('передача выбранной конкретной задачи не создаёт другие задачи той же цели или списка', async () => {
  const { state, connection } = setup();
  state.goals.find((g) => g.id === 'b2')!.stages = [
    { id: 'listening', name: '100 часов аудирования' },
  ];
  state.quests[0] = {
    ...state.quests[0],
    stageId: 'listening',
    name: 'Аудирование 1 час',
    startsAt: '2026-10-04T11:00:00Z',
    dueAt: '2026-10-04T12:00:00Z',
  };
  state.quests.push({
    ...state.quests[0],
    id: 'other',
    name: 'Другой конкретный шаг',
  });
  const api = upstream();
  const result = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request, [state.quests[0].id]),
  );
  assert.equal(api.tasks.size, 1);
  const task = [...api.tasks.values()][0];
  assert.equal(task.title, 'Аудирование 1 час');
  assert.match(task.content!, /Этап: 100 часов аудирования/);
  // Момент должен быть ровно тем же, что и в игре — строка отдаётся в смещении часового пояса
  // игрока (а не всегда в UTC), поэтому сравниваем сами моменты, а не буквальный текст.
  assert.equal(new Date(task.startDate!).getTime(), new Date('2026-10-04T11:00:00Z').getTime());
  assert.equal(new Date(task.dueDate!).getTime(), new Date('2026-10-04T12:00:00Z').getTime());
  assert.equal(result.connection.links.other, undefined);
  assert.equal(result.state.xp, state.xp);
  await syncTickTick(result.state, result.connection, api.request, [
    state.quests[0].id,
  ]);
  assert.equal(api.tasks.size, 1);
});
test('ограниченная передача сохраняет связи остальных задач и пустой выбор ничего не отправляет', async () => {
  const { state, connection } = setup();
  state.quests.push({
    ...state.quests[0],
    id: 'second',
    name: 'Вторая задача',
  });
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const before = structuredClone(first.connection.links.second);
  const result = await syncTickTick(
    first.state,
    first.connection,
    api.request,
    [state.quests[0].id],
  );
  assert.deepEqual(result.connection.links.second, before);
  const calls = api.calls.length;
  await syncTickTick(state, connection, api.request, []);
  assert.equal(api.calls.length, calls);
});
// 20 октября 2026: TickTick шлёт дату-время в своём смещении (например +0300 для Москвы).
// Полночь в этом смещении — это задача без конкретного времени, просто календарный день; его
// нужно брать прямо из строки, а не пересчитывать в UTC — иначе день съезжает на соседние сутки
// (полночь по Москве — это 21:00 предыдущих суток в UTC). Регрессия на баг с «Запишись к
// стоматологу» (дата TickTick 28-е показывалась в игре как 27-е), см. AGENTS.md.
test('remoteFields: полночь по смещению TickTick — календарный день без сдвига, время не теряется', () => {
  assert.equal(
    remoteFields({ id: 'r', projectId: 'p', title: 'Т', dueDate: '2026-10-28T00:00:00+0300' }).dueAt,
    '2026-10-28',
  );
  assert.equal(
    remoteFields({ id: 'r', projectId: 'p', title: 'Т', dueDate: '2026-10-28T19:30:00+0300' }).dueAt,
    new Date('2026-10-28T19:30:00+0300').toISOString(),
  );
});
test('перенос срока связанной задачи в TickTick на завтра обновляет локальный календарный день', async () => {
  const { state, connection } = setup();
  const id = state.quests[0].id;
  state.quests[0] = { ...state.quests[0], dueAt: '2026-11-06' };
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const remoteId = first.connection.links[id].remoteId;
  api.tasks.set(remoteId, {
    ...api.tasks.get(remoteId)!,
    startDate: '2026-11-07T00:00:00+0300',
    dueDate: '2026-11-07T00:00:00+0300',
  });

  const next = applyTickTickResult(
    first.state,
    await syncTickTick(first.state, first.connection, api.request),
  );
  const updated = next.state.quests.find((q) => q.id === id)!;
  // TickTick присылает startDate == dueDate для однодневной задачи; локально это только срок.
  assert.equal(updated.startsAt, undefined);
  assert.equal(updated.dueAt, '2026-11-07');
});
test('срок, перенесённый в TickTick за дедлайн проекта, синхронизируется вместо старой просрочки', async () => {
  const { state, connection } = setup();
  const id = state.quests[0].id;
  state.goals = state.goals.map((goal) =>
    goal.id === 'b2' ? { ...goal, dueAt: '2026-11-10' } : goal,
  );
  state.quests[0] = { ...state.quests[0], dueAt: '2026-11-06' };
  const api = upstream();
  const first = applyTickTickResult(
    state,
    await syncTickTick(state, connection, api.request),
  );
  const remoteId = first.connection.links[id].remoteId;
  api.tasks.set(remoteId, {
    ...api.tasks.get(remoteId)!,
    dueDate: '2026-11-14T00:00:00+0300',
  });

  const next = applyTickTickResult(
    first.state,
    await syncTickTick(first.state, first.connection, api.request),
  );

  assert.equal(next.state.quests.find((q) => q.id === id)?.dueAt, '2026-11-14');
  assert.throws(
    () => saveTask(next.state, { ...next.state.quests.find((q) => q.id === id)!, dueAt: '2026-11-15' }),
    /выходят за срок проекта/,
    'обычная ручная правка по-прежнему уважает дедлайн проекта',
  );
});
test('remotePayload: срок без времени уходит в TickTick тем же днём и как весь день', () => {
  const { state, connection } = setup();
  const task = { ...state.quests[0], dueAt: '2026-10-28', startsAt: undefined };
  const payload = remotePayload(task, state, connection);
  assert.equal(payload.isAllDay, true);
  assert.match(payload.dueDate!, /^2026-10-28T00:00:00[+-]\d{4}$/);
});
test('remotePayload: срок с конкретным временем уходит в TickTick с тем же временем и isAllDay=false', () => {
  const { state, connection } = setup();
  const dueAt = new Date('2026-10-28T19:30:00+0300').toISOString();
  const task = { ...state.quests[0], dueAt, startsAt: undefined };
  const payload = remotePayload(task, state, connection);
  assert.equal(payload.isAllDay, false);
  assert.equal(new Date(payload.dueDate!).getTime(), new Date(dueAt).getTime());
});
test('правка не связанного с приоритетом поля не повышает «Нет» приоритет TickTick до «Среднего»', async () => {
  let { state, connection } = setup();
  const api = upstream();
  const applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = applied.state;
  connection = applied.connection;
  const id = state.quests[0].id;
  const rid = connection.links[id].remoteId;
  // В TickTick задачу перевели на «Нет приоритета» (0). Игра не может отличить его от «Среднего» (3) —
  // localFingerprint()/remoteFingerprint() дают 'normal' для обоих, поэтому это не выглядит изменением.
  api.tasks.set(rid, { ...api.tasks.get(rid)!, priority: 0 });
  // Правим только название — приоритет в игре не трогаем.
  state = saveTask(state, { ...state.quests[0], name: 'Переименовано в игре' });
  await syncTickTick(state, connection, api.request);
  assert.equal(api.tasks.get(rid)!.title, 'Переименовано в игре');
  // Приоритет в самом TickTick остаётся «Нет» (0), а не пересчитанным из местного 'normal' в «Средний» (3).
  assert.equal(api.tasks.get(rid)!.priority, 0);
});
test('явная правка приоритета в игре по-прежнему уходит в TickTick', async () => {
  let { state, connection } = setup();
  const api = upstream();
  const applied = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  state = applied.state;
  connection = applied.connection;
  const id = state.quests[0].id;
  const rid = connection.links[id].remoteId;
  state = saveTask(state, { ...state.quests[0], priority: 'high' });
  await syncTickTick(state, connection, api.request);
  assert.equal(api.tasks.get(rid)!.priority, 5);
});

async function linkedDevices() {
  const { state, connection } = setup();
  const id = state.quests[0].id;
  state.quests[0].dueAt = '2026-12-17';
  const api = upstream();
  const first = applyTickTickResult(state, await syncTickTick(state, connection, api.request));
  const remoteId = first.connection.links[id].remoteId;
  async function exchange(local: typeof state, links = first.connection) {
    return applyTickTickResult(local, await syncTickTick(local, links, api.request));
  }
  return { api, id, first, exchange, remote: () => api.tasks.get(remoteId)! };
}

test('устаревший телефон после офлайна не открывает выполненную на сайте задачу', async () => {
  const { api, id, first, exchange, remote } = await linkedDevices();
  const old = structuredClone(first.state);
  const closed = await exchange(completeQuest(first.state, id));
  api.calls.length = 0;
  const repaired = await exchange(old, closed.connection);
  const again = await exchange(repaired.state, repaired.connection);
  assert.equal(remote().status, 2);
  assert.equal(again.state.quests[0].done, true);
  assert.equal(again.state.xp, closed.state.xp);
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

test('устаревшая отмена не открывает повторно закрытую задачу', async () => {
  const { api, id, first, exchange, remote } = await linkedDevices();
  const done = await exchange(completeQuest(first.state, id));
  const undone = structuredClone(reopenQuest(done.state, id));
  const reopened = await exchange(undone, done.connection);
  assert.equal(remote().status, 0);
  const closed = await exchange(completeQuest(reopened.state, id), reopened.connection);
  api.calls.length = 0;
  const repaired = await exchange(undone, closed.connection);
  assert.equal(remote().status, 2);
  assert.equal(repaired.state.quests[0].done, true);
  assert.equal(repaired.state.xp, done.state.xp);
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

for (const side of ['сайте', 'TickTick']) test('старая копия не отменяет перенос на ' + side, async () => {
  const { api, first, exchange, remote } = await linkedDevices();
  const old = structuredClone(first.state);
  if (side === 'TickTick') remote().dueDate = '2026-12-22';
  const moved = await exchange(side === 'TickTick' ? first.state :
    saveTask(first.state, { ...first.state.quests[0], dueAt: '2026-12-22' }));
  assert.equal(remoteFields(remote()).dueAt, '2026-12-22');
  api.calls.length = 0;
  const repaired = await exchange(old, moved.connection);
  const again = await exchange(repaired.state, repaired.connection);
  assert.equal(remoteFields(remote()).dueAt, '2026-12-22');
  assert.equal(again.state.quests[0].dueAt, '2026-12-22');
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
  const back = saveTask(again.state, { ...again.state.quests[0], dueAt: '2026-12-17' });
  await exchange(back, again.connection);
  assert.equal(remoteFields(remote()).dueAt, '2026-12-17', 'явный перенос назад работает');
});

test('при конфликте интервал TickTick сохраняется целиком, независимая правка названия отправляется', async () => {
  const { first, exchange, remote } = await linkedDevices();
  const edited = saveTask(first.state, { ...first.state.quests[0], name: 'План',
    startsAt: '2026-12-18T10:00:00.000Z', dueAt: '2026-12-18T11:00:00.000Z' });
  remote().startDate = '2026-12-21T15:00:00.000Z';
  remote().dueDate = '2026-12-21T17:00:00.000Z';
  const result = await exchange(edited);
  assert.equal(remote().title, 'План');
  assert.equal(remoteFields(remote()).startsAt, '2026-12-21T15:00:00.000Z');
  assert.equal(result.state.quests[0].dueAt, '2026-12-21T17:00:00.000Z');
});

test('задачу закрыли после загрузки списка — проверка перед записью блокирует POST', async () => {
  const { api, first, remote } = await linkedDevices();
  const state = saveTask(first.state, { ...first.state.quests[0], name: 'Правка с телефона' });
  api.calls.length = 0;
  const result = await syncTickTick(state, first.connection, async <T>(path: string, method?: string, data?: unknown) => {
    const response = await api.request<T>(path, method, data);
    if (path.endsWith('/data')) remote().status = 2;
    return response;
  });
  assert.equal(applyTickTickResult(state, result).state.quests[0].done, true);
  assert.equal(result.protectedCount, 1);
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

test('серия с новым сроком не возвращается на старую дату после офлайна', async () => {
  const { api, first, exchange, remote } = await linkedDevices();
  remote().repeatFlag = 'RRULE:FREQ=DAILY';
  const synced = await exchange(first.state);
  remote().dueDate = '2026-12-18';
  const moved = await exchange(synced.state, synced.connection);
  api.calls.length = 0;
  const stale = await exchange(synced.state, moved.connection);
  assert.equal(stale.state.quests[0].dueAt, '2026-12-18');
  assert.equal(remote().dueDate, '2026-12-18');
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

test('отдельный перенос начала и снятие дат переживают перезапуск', async () => {
  const { first, exchange, remote } = await linkedDevices();
  const interval = saveTask(first.state, { ...first.state.quests[0], startsAt: '2026-12-15' });
  const result = await exchange(structuredClone(interval));
  assert.equal(remoteFields(remote()).startsAt, '2026-12-15');
  const moved = saveTask(result.state, { ...result.state.quests[0], startsAt: '2026-12-16' });
  const next = await exchange(structuredClone(moved), result.connection);
  assert.equal(remoteFields(remote()).startsAt, '2026-12-16');
  const cleared = saveTask(next.state, { ...next.state.quests[0], startsAt: undefined, dueAt: undefined });
  await exchange(cleared, next.connection);
  assert.equal(remoteFields(remote()).startsAt, undefined);
  assert.equal(remoteFields(remote()).dueAt, undefined);
});

test('выполнение со старой даты не закрывает перенесённую задачу', async () => {
  const { api, first, exchange, remote, id } = await linkedDevices();
  remote().dueDate = '2026-12-24';
  api.calls.length = 0;
  const result = await exchange(completeQuest(first.state, id));
  assert.equal(remote().status, 0);
  assert.match(result.warnings.join(' '), /старой даты/);
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

test('отмена прошлого повтора не создаёт вторую активную задачу рядом с новым ID серии', async () => {
  const { api, first, exchange, remote, id } = await linkedDevices();
  remote().status = 2;
  const closed = await exchange(first.state);
  api.tasks.set('next', { ...remote(), id: 'next', status: 0, repeatFlag: 'RRULE:FREQ=DAILY', dueDate: '2026-12-18' });
  api.calls.length = 0;
  await exchange(reopenQuest(closed.state, id), closed.connection);
  assert.equal(remote().status, 2);
  assert.equal(api.tasks.get('next')!.status, 0);
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});

test('после обновления старая история переносов не разрешает откатить дату из связи предыдущей версии', async () => {
  const { api, id, first, exchange, remote } = await linkedDevices();
  const old = saveTask(first.state, { ...first.state.quests[0], dueAt: '2026-12-18' });
  const earlier = await exchange(old);
  remote().dueDate = '2026-12-22';
  const moved = await exchange(earlier.state, earlier.connection);
  const legacy = moved.connection;
  legacy.links[id].remote = remoteFingerprint(remote());
  api.calls.length = 0;
  const repaired = await exchange(earlier.state, legacy);
  assert.equal(repaired.state.quests[0].dueAt, '2026-12-22');
  assert.deepEqual(api.calls.filter(c => c.method !== 'GET'), []);
});
