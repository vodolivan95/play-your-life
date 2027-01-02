import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountSave } from '../src/accountPersistence.ts';
import type { SaveDriver, SaveRow } from '../src/accountPersistence.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { newAccountGame } from '../src/accountGame.ts';

function localStorageStub(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => { values.clear(); },
  };
}

function fixture() {
  const add = (state: ReturnType<typeof newAccountGame>, name: string) =>
    saveCustomQuest(state, { name, sphere: 'sport', difficulty: 'Medium', rewardCoins: 20 }, 'fixture-owner');
  const state = add(add(newAccountGame('Тест'), 'Первая'), 'Вторая');
  let current = { state, revision: 1 };
  let inspect: SaveDriver['load'] = async () => current;
  let writes = 0;
  let reads = 0;
  const engine = new AccountSave('fixture-owner', {
    load: async direct => {
      if (reads++) assert.equal(direct, true);
      return inspect(direct);
    },
    create: async () => { throw new Error('Unexpected create'); },
    save: async next => {
      writes++;
      current = { state: next, revision: current.revision + 1 };
      return current;
    },
  }, localStorageStub(), 'task-inspection-test');
  return { engine, state, writes: () => writes, reads: () => reads, setLoad: (load: SaveDriver['load']) => { inspect = load; } };
}

test('сверка не загружает весь аккаунт в UI и не смешивает одноименные задачи', async t => {
  const f = fixture();
  t.after(() => f.engine.dispose());
  await f.engine.start();
  const [a, b] = f.state.quests;
  const sameTitle = { ...b, name: a.name };
  f.engine.change({ ...f.state, quests: [a, sameTitle, ...f.state.quests.slice(2)] });
  await f.engine.flush();
  const before = f.engine.current;
  const visible = before.state!;
  f.setLoad(async () => ({
    revision: f.engine.knownRevision + 1,
    state: { ...visible, quests: visible.quests.map(task => task.id === b.id ? { ...task, name: 'Другое название' } : task) },
  }));
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'match' });
  assert.deepEqual(await f.engine.inspectConfirmedTask(b.id), { status: 'different' });
  assert.deepEqual(await f.engine.inspectConfirmedTask('absent'), { status: 'missing' });
  assert.equal(f.engine.current, before);
  assert.equal(f.engine.knownRevision, 2);
  assert.equal(f.writes(), 1);
});

test('устаревший ответ, офлайн и битая запись не меняют только что сохранённую задачу', async t => {
  const f = fixture();
  t.after(() => f.engine.dispose());
  await f.engine.start();
  const [a] = f.state.quests;
  f.engine.change({ ...f.state, quests: f.state.quests.map(task => task.id === a.id ? { ...task, name: 'Сохранённая правка' } : task) });
  await f.engine.flush();
  const before = f.engine.current;
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'match' });
  f.setLoad(async () => ({ state: f.state, revision: 1 }));
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'stale' });
  f.setLoad(async () => { throw new Error('private data should not surface'); });
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'unavailable' });
  f.setLoad(async () => ({ state: { ...f.state, quests: null }, revision: 2 }) as unknown as SaveRow);
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'invalid' });
  assert.equal(f.engine.current, before);
  assert.equal(f.writes(), 1);
});

test('локальная правка во время сетевой сверки сохраняет свою очередь и шкалу ревизий', async t => {
  const f = fixture();
  t.after(() => f.engine.dispose());
  await f.engine.start();
  const [a] = f.state.quests;
  let finish!: (row: SaveRow) => void;
  f.setLoad(() => new Promise(resolve => { finish = resolve; }));
  const request = f.engine.inspectConfirmedTask(a.id);
  const local = { ...f.state, quests: f.state.quests.map(task => task.id === a.id ? { ...task, name: 'Ещё не сохранена' } : task) };
  f.engine.change(local);
  finish({ state: f.state, revision: 7 });
  assert.deepEqual(await request, { status: 'superseded' });
  assert.deepEqual(await f.engine.inspectConfirmedTask(a.id), { status: 'not-ready' });
  assert.equal(f.reads(), 2);
  assert.equal(f.engine.current.state, local);
  assert.equal(f.engine.knownRevision, 1);
  assert.equal(f.engine.pending, true);
  assert.equal(f.writes(), 0);
});
