import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountSave } from '../src/accountPersistence.ts';
import type { SaveDriver } from '../src/accountPersistence.ts';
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

function fixture(save: SaveDriver['save']) {
  const state = newAccountGame('Тест');
  const row = { state, revision: 1 };
  const driver: SaveDriver = { load: async () => row, create: async () => row, save };
  const storage = localStorageStub();
  const engine = new AccountSave('test-owner', driver, storage, 'retry-test');
  return { engine, storage, next: { ...state, profile: { ...state.profile, name: 'Проверка' } } };
}

function networkError() {
  return Object.assign(new Error('Service temporarily unavailable'), { code: 'unavailable' });
}

test('облачная запись повторяется сама и отправляет последнее изменение', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const names: string[] = [];
  const { engine, storage, next } = fixture(async (state, revision) => {
    names.push(state.profile.name);
    if (names.length === 1) throw networkError();
    return { state, revision: revision + 1 };
  });
  t.after(() => engine.dispose());
  await engine.start();
  engine.change(next);
  await engine.flush();
  assert.equal(engine.current.status, 'offline');
  assert.match(engine.current.message, /Повторим автоматически/);
  assert.equal(storage.length, 2);
  engine.change({ ...next, profile: { ...next.profile, name: 'Последняя правка' } });
  t.mock.timers.tick(1499);
  assert.deepEqual(names, ['Проверка']);
  t.mock.timers.tick(1);
  assert.deepEqual(names, ['Проверка', 'Последняя правка']);
  await Promise.resolve();
  assert.equal(engine.knownRevision, 2);
  assert.equal(engine.current.status, 'saved');
  assert.equal(storage.length, 1);
});

test('интервал растёт, старый таймер не работает после закрытия движка', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const { engine, next } = fixture(async () => { calls++; throw networkError(); });
  t.after(() => engine.dispose());
  await engine.start();
  engine.change(next);
  await engine.flush();
  t.mock.timers.tick(1500);
  assert.equal(calls, 2);
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(2999);
  assert.equal(calls, 2);
  engine.dispose();
  t.mock.timers.tick(1);
  assert.equal(calls, 2);
});

test('отказ в доступе не запускает быстрые повторы и сохраняет черновик', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const { engine, storage, next } = fixture(async () => {
    calls++;
    throw Object.assign(new Error('Permission denied'), { code: 'permission-denied' });
  });
  t.after(() => engine.dispose());
  await engine.start();
  engine.change(next);
  await engine.flush();
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  assert.equal(engine.pending, true);
  assert.equal(storage.length, 2);
  assert.match(engine.current.message, /Firebase отклонил доступ/);
});

test('потерянный ответ не создаёт вторую облачную запись', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let row = { state: newAccountGame('Тест'), revision: 1 };
  let commits = 0;
  const driver: SaveDriver = {
    load: async () => row,
    create: async () => row,
    save: async (state, expectedRevision) => {
      if (row.revision !== expectedRevision) return null;
      row = { state, revision: expectedRevision + 1 };
      commits++;
      throw networkError();
    },
  };
  const engine = new AccountSave('test-owner', driver, localStorageStub(), 'ack-test');
  t.after(() => engine.dispose());
  await engine.start();
  engine.change({ ...row.state, profile: { ...row.state.profile, name: 'Новая версия' } });
  await engine.flush();
  t.mock.timers.tick(1500);
  await engine.flush();
  assert.equal(commits, 1);
  assert.equal(engine.knownRevision, 2);
  assert.equal(engine.current.status, 'saved');
});

test('уникальный старый черновик остаётся, если не удалось записать страховочную копию', async t => {
  const storage = localStorageStub();
  const remote = { state: newAccountGame('Облако'), revision: 1 };
  const old = 'play-your-life-account:test-owner:draft:old';
  const recent = 'play-your-life-account:test-owner:draft:recent';
  storage.setItem(old, JSON.stringify({
    ...remote, userId: 'test-owner', savedAt: 1,
    state: { ...remote.state, profile: { ...remote.state.profile, name: 'Уникальный черновик' } },
  }));
  storage.setItem(recent, JSON.stringify({ ...remote, userId: 'test-owner', savedAt: 2 }));
  const limitedStorage: Storage = {
    get length() { return storage.length; },
    key: index => storage.key(index),
    getItem: key => storage.getItem(key),
    setItem: (key, value) => {
      if (key.includes(':retired:')) throw new Error('Storage quota');
      storage.setItem(key, value);
    },
    removeItem: key => storage.removeItem(key),
    clear: () => storage.clear(),
  };
  const engine = new AccountSave('test-owner', {
    load: async () => remote, create: async () => remote, save: async () => remote,
  }, limitedStorage, 'retention-test');
  t.after(() => engine.dispose());
  await engine.start();
  assert.equal(engine.current.status, 'saved');
  assert.match(storage.getItem(old) ?? '', /Уникальный черновик/);
  assert.equal(storage.getItem(recent), null);
});

test('несколько сигналов синхронизации не запускают чтения параллельно', async t => {
  const row = { state: newAccountGame('Тест'), revision: 1 };
  let release: ((value: typeof row) => void) | undefined;
  let loads = 0;
  const engine = new AccountSave('test-owner', {
    load: async () => {
      loads++;
      return loads === 2 ? new Promise<typeof row>(resolve => { release = resolve; }) : row;
    },
    create: async () => row, save: async () => row,
  }, localStorageStub(), 'read-test');
  t.after(() => engine.dispose());
  await engine.start();
  const refresh = engine.refresh();
  assert.equal(engine.refresh(), refresh);
  assert.equal(engine.refresh(), refresh);
  assert.equal(loads, 2);
  release?.(row);
  await refresh;
  assert.equal(loads, 3);
});

test('устаревший ответ чтения не затирает уже подтверждённую запись', async t => {
  const row = { state: newAccountGame('Тест'), revision: 1 };
  let release: ((value: typeof row) => void) | undefined;
  let loads = 0;
  const engine = new AccountSave('test-owner', {
    load: async () => ++loads === 2 ? new Promise<typeof row>(resolve => { release = resolve; }) : row,
    create: async () => row,
    save: async state => ({ state, revision: 2 }),
  }, localStorageStub(), 'stale-read-test');
  t.after(() => engine.dispose());
  await engine.start();
  const refresh = engine.refresh();
  engine.change({ ...row.state, profile: { ...row.state.profile, name: 'Свежая версия' } });
  await engine.flush();
  assert.equal(engine.knownRevision, 2);
  release?.(row);
  await refresh;
  assert.equal(engine.current.status, 'saved');
  assert.equal(engine.current.state?.profile.name, 'Свежая версия');
});
