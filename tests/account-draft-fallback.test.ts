import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountSave } from '../src/accountPersistence.ts';
import type { SaveDriver } from '../src/accountPersistence.ts';
import type { AccountDraftStore } from '../src/accountDraftStore.ts';
import { newAccountGame } from '../src/accountGame.ts';
import type { GameState } from '../src/game.ts';
import { saveTask } from '../src/planning.ts';

const prefix = 'play-your-life-account:u1:draft:';
const rejectLocal: Storage = {
  length: 0, key: () => null, getItem: () => null, removeItem: () => {}, clear: () => {},
  setItem: () => { throw new Error('quota'); },
};
function task(state: GameState, id: string) {
  return saveTask(state, { id, name: id, sphere: 'health', difficulty: 'Medium', sourceType: 'USER_CREATED', ownerId: 'u1', rewardCoins: 0 });
}
function store() {
  const values = new Map<string, string>();
  let fail = false;
  const indexed: AccountDraftStore = {
    async read(prefix) {
      return [...values].filter(([key]) => key.startsWith(prefix)).map(([key, raw]) => ({ key, raw }));
    },
    async put(key, raw) {
      if (fail) throw new Error('disk');
      values.set(key, raw);
    },
    async retireIfUnchanged(key, raw, retired) {
      if (fail) throw new Error('disk');
      if (values.get(key) === raw) values.set(key, retired);
    },
    async removeIfUnchanged(key, raw) {
      if (values.get(key) === raw) values.delete(key);
    },
  };
  return { indexed, values, unavailable() { fail = true; } };
}
function driver(state: GameState, revision: number) {
  let row = { state, revision };
  let online = false;
  const driver: SaveDriver = {
    async load() { return row; },
    async create() { throw new Error('unexpected create'); },
    async save(state, rev) {
      if (!online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      if (row.revision !== rev) return null;
      row = { state, revision: rev + 1 };
      return row;
    },
  };
  return { driver, row: () => row, connect() { online = true; } };
}
async function settle() { await new Promise<void>((resolve) => setImmediate(resolve)); }

test('уверенность в резервной копии появляется только после завершения записи', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const cloud = driver(s, 1);
  let release: () => void = () => { throw new Error('write not started'); };
  const indexed = {
    ...db.indexed,
    put(key: string, raw: string) {
      return new Promise<void>((resolve, reject) => {
        release = () => { void db.indexed.put(key, raw).then(resolve, reject); };
      });
    },
  };
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'first', indexed);
  await a.start();
  try {
    a.change(task(s, 'local'));
    assert.equal(a.current.localSaved, false);
    assert.equal(db.values.size, 0);
    release();
    await settle();
    assert.equal(a.current.localSaved, true);
    assert.ok(db.values.has(prefix + 'first'));
  } finally { a.dispose(); }
});

test('после закрытия вкладки резерв сливается с новой версией облака и удаляется после подтверждения', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const offline = driver(s, 1);
  const a = new AccountSave('u1', offline.driver, rejectLocal, 'first', db.indexed);
  await a.start();
  a.change(task(s, 'local'));
  await a.flush();
  await settle();
  assert.equal(a.current.status, 'offline');
  assert.equal(a.current.localSaved, true);
  a.dispose();
  const cloud = driver(task(s, 'remote'), 2);
  cloud.connect();
  const b = new AccountSave('u1', cloud.driver, rejectLocal, 'second', db.indexed);
  try {
    await b.start();
    await settle();
    assert.equal(b.current.status, 'saved');
    assert.equal(cloud.row().revision, 3);
    assert.deepEqual(cloud.row().state.quests.map(q => q.id).sort(), ['local', 'remote']);
    assert.equal(db.values.size, 0);
  } finally { b.dispose(); }
});

test('чужие, битые и не личные резервы не читаются как правки аккаунта и не удаляются', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const entries = [
    [prefix + 'bad', '{'],
    [prefix + 'wrong-owner', JSON.stringify({ userId: 'u2', revision: 1, savedAt: 999, state: task(s, 'foreign') })],
    ['play-your-life-account:u2:draft:own', JSON.stringify({ userId: 'u2', revision: 1, savedAt: 999, state: task(s, 'other') })],
    [prefix + 'demo', JSON.stringify({ userId: 'u1', revision: 1, savedAt: 999, state: { ...s, profile: { ...s.profile, mode: 'demo' } } })],
  ];
  for (const [k,v] of entries) db.values.set(k, v);
  const cloud = driver(s, 3);
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'here', db.indexed);
  try {
    await a.start();
    assert.equal(a.current.status, 'saved');
    assert.equal(a.current.state?.quests.length, 0);
    assert.deepEqual([...db.values], entries);
  } finally { a.dispose(); }
});

test('при отказе обоих хранилищ работа остаётся в памяти, а предупреждение не исчезает', async () => {
  const s = newAccountGame('draft');
  const db = store();
  db.unavailable();
  const cloud = driver(s, 1);
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'here', db.indexed);
  try {
    await a.start();
    a.change(task(s, 'only-ram'));
    await a.flush();
    await settle();
    assert.equal(a.current.localSaved, false);
    assert.equal(a.current.state?.quests[0]?.id, 'only-ram');
    assert.equal(a.pending, true);
    assert.equal(db.values.size, 0);
  } finally { a.dispose(); }
});

test('успешная отправка чистит предыдущий резерв, даже если его обновление не записалось', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const cloud = driver(s, 1);
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'here', db.indexed);
  try {
    await a.start();
    a.change(task(s, 'older'));
    await settle();
    assert.ok(db.values.has(prefix + 'here'));
    db.unavailable();
    a.change(task(s, 'newest'));
    cloud.connect();
    await a.flush();
    await settle();
    assert.equal(a.current.localSaved, true);
    assert.equal(cloud.row().state.quests[0]?.id, 'newest');
    assert.equal(db.values.size, 0);
  } finally { a.dispose(); }
});

test('подтверждение не удаляет резерв, переписанный другой вкладкой после чтения', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const key = prefix + 'other-writer';
  const original = JSON.stringify({ userId: 'u1', revision: 1, savedAt: 1, state: task(s, 'old') });
  const updated = JSON.stringify({ userId: 'u1', revision: 1, savedAt: 2, state: task(s, 'new') });
  await db.indexed.put(key, original);
  const cloud = driver(s, 1);
  cloud.connect();
  const a = new AccountSave('u1', {
    ...cloud.driver, async save(state, rev) {
      await db.indexed.put(key, updated);
      return cloud.driver.save(state, rev);
    },
  }, rejectLocal, 'here', db.indexed);
  try {
    await a.start();
    await settle();
    assert.equal(a.current.status, 'saved');
    assert.equal(db.values.get(key), updated);
  } finally { a.dispose(); }
});

test('старая ветка той же ревизии остаётся в карантине и не подменяет облако при втором запуске', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const confirmed = task(s, 'confirmed');
  const oldKey = prefix + 'old';
  const recentKey = prefix + 'most-recent';
  await db.indexed.put(oldKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 1, state: task(s, 'superseded') }));
  await db.indexed.put(recentKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 2, state: confirmed }));
  const cloud = driver(confirmed, 5);
  cloud.connect();
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'first', db.indexed);
  const b = new AccountSave('u1', cloud.driver, rejectLocal, 'second', db.indexed);
  try {
    await a.start();
    await settle();
    assert.equal(db.values.has(recentKey), false);
    assert.equal(JSON.parse(db.values.get(oldKey)!).retired, true);
    assert.equal(JSON.parse(db.values.get(oldKey)!).state.quests[0].id, 'superseded');
    a.dispose();
    await b.start();
    await settle();
    assert.equal(b.current.status, 'saved');
    assert.equal(cloud.row().revision, 5);
    assert.equal(cloud.row().state.quests[0].id, 'confirmed');
  } finally { a.dispose(); b.dispose(); }
});

test('если запись карантина не проходит, обе ветки сохраняются без повторной отправки', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const confirmed = task(s, 'confirmed');
  const oldKey = prefix + 'old';
  const recentKey = prefix + 'most-recent';
  await db.indexed.put(oldKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 1, state: task(s, 'superseded') }));
  await db.indexed.put(recentKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 2, state: confirmed }));
  db.unavailable();
  const cloud = driver(confirmed, 5);
  cloud.connect();
  for (const writer of ['first', 'second']) {
    const instance = new AccountSave('u1', cloud.driver, rejectLocal, writer, db.indexed);
    try {
      await instance.start();
      await settle();
      assert.equal(instance.current.status, 'saved');
      assert.equal(cloud.row().revision, 5);
      assert.equal(db.values.has(recentKey), true);
      assert.equal(db.values.has(oldKey), true);
    } finally { instance.dispose(); }
  }
});

test('карантин не переписывает ветку, которую другая вкладка успела обновить', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const confirmed = task(s, 'confirmed');
  const oldKey = prefix + 'old';
  const recentKey = prefix + 'most-recent';
  const rewritten = JSON.stringify({ userId: 'u1', revision: 5, savedAt: 3, state: task(s, 'new-edit') });
  await db.indexed.put(oldKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 1, state: task(s, 'superseded') }));
  await db.indexed.put(recentKey, JSON.stringify({ userId: 'u1', revision: 5, savedAt: 2, state: confirmed }));
  const cloud = driver(confirmed, 5);
  const adapting = {
    ...db.indexed,
    async retireIfUnchanged(key: string, raw: string, retired: string) {
      await db.indexed.put(key, rewritten);
      await db.indexed.retireIfUnchanged(key, raw, retired);
    },
  };
  const instance = new AccountSave('u1', cloud.driver, rejectLocal, 'first', adapting);
  try {
    await instance.start();
    await settle();
    assert.equal(db.values.get(oldKey), rewritten);
    assert.equal(db.values.has(recentKey), false);
  } finally { instance.dispose(); }
});

test('квота не удаляет уникальный старый черновик после настоящего слияния с ревизией облака', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const confirmed = task(s, 'confirmed');
  const oldKey = prefix + 'old';
  const recentKey = prefix + 'most-recent';
  const olderRaw = JSON.stringify({ userId: 'u1', revision: 1, savedAt: 1, base: s, state: task(s, 'unique-old') });
  const ownRaw = JSON.stringify({ userId: 'u1', revision: 1, savedAt: 2, base: s, state: confirmed });
  await db.indexed.put(oldKey, olderRaw);
  await db.indexed.put(recentKey, ownRaw);
  db.unavailable(); // Запись/карантин отклонены, но удаление по-прежнему возможно.
  const cloud = driver(confirmed, 1);
  cloud.connect();
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'first', db.indexed);
  const b = new AccountSave('u1', cloud.driver, rejectLocal, 'second', db.indexed);
  try {
    await a.start(); // Облако совпадает с новым черновиком, но архивирование старого отклонено.
    await settle();
    assert.equal(a.current.status, 'saved');
    a.change(task(a.current.state!, 'local-edit'));
    await cloud.driver.save(task(confirmed, 'unrelated-cloud'), 1);
    await a.flush();
    await settle();
    assert.equal(cloud.row().revision, 3);
    assert.deepEqual(cloud.row().state.quests.map(q => q.id).sort(), ['confirmed', 'local-edit', 'unrelated-cloud']);
    assert.equal(db.values.get(oldKey), olderRaw);
    assert.equal(db.values.get(recentKey), ownRaw);
    a.dispose();

    await b.start();
    await settle();
    assert.equal(b.current.status, 'conflict');
    assert.equal(cloud.row().revision, 3);
    assert.equal(db.values.get(oldKey), olderRaw);
    assert.equal(db.values.get(recentKey), ownRaw);
  } finally { a.dispose(); b.dispose(); }
});

test('два разных черновика не создают новую облачную игру автоматически', async () => {
  const s = newAccountGame('draft');
  const db = store();
  for (const [id, savedAt] of [['old', 1], ['new', 2]] as const) {
    await db.indexed.put(prefix + id, JSON.stringify({ userId: 'u1', revision: 1, savedAt, state: task(s, id) }));
  }
  let created = false;
  const cloud = { ...driver(s, 1).driver, async load() { return null; }, async create() { created = true; return { revision: 1, state: s }; } };
  const instance = new AccountSave('u1', cloud, rejectLocal, 'first', db.indexed);
  try {
    await instance.start(() => s);
    assert.equal(instance.current.status, 'conflict');
    assert.equal(created, false);
    assert.equal(db.values.size, 2);
  } finally { instance.dispose(); }
});

test('несколько черновиков после холодного офлайн-старта не отправляются при возврате сети', async () => {
  const s = newAccountGame('draft');
  const db = store();
  const cloud = driver(task(s, 'cloud-edit'), 2);
  let online = false;
  let writes = 0;
  const delayed: SaveDriver = {
    ...cloud.driver,
    async load() {
      if (!online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      return cloud.driver.load();
    },
    async save(state, rev) {
      writes++;
      return cloud.driver.save(state, rev);
    },
  };
  for (const [id, savedAt] of [['old', 1], ['new', 2]] as const) {
    await db.indexed.put(prefix + id, JSON.stringify({
      userId: 'u1', revision: 1, savedAt, base: s, state: task(s, id),
    }));
  }
  const oldRaw = db.values.get(prefix + 'old');
  const a = new AccountSave('u1', delayed, rejectLocal, 'first', db.indexed);
  const b = new AccountSave('u1', delayed, rejectLocal, 'second', db.indexed);
  try {
    await a.start();
    assert.equal(a.current.status, 'conflict');
    assert.equal(a.current.remote, null);
    assert.equal(a.current.state?.quests[0]?.id, 'new');
    assert.equal(a.pending, false);
    assert.deepEqual(a.alternateDraftBackups.map(copy => copy.state.quests[0]?.id), ['old']);
    online = true;
    cloud.connect();
    await a.flush();
    await a.synchronize();
    assert.equal(a.current.remote?.revision, 2);
    assert.equal(writes, 0);
    assert.equal(cloud.row().revision, 2);
    a.dispose();

    await b.start();
    assert.equal(b.current.status, 'conflict');
    assert.deepEqual(b.alternateDraftBackups.map(copy => copy.state.quests[0]?.id), ['old']);
    assert.equal(writes, 0);
    assert.equal(db.values.get(prefix + 'old'), oldRaw);
  } finally { a.dispose(); b.dispose(); }
});

test('старая локальная копия облачной версии не блокирует обычную отправку свежего черновика', async () => {
  const base = task(newAccountGame('draft'), 'confirmed');
  const db = store();
  const cloud = driver(base, 2);
  cloud.connect();
  const next = task(base, 'pending');
  await db.indexed.put(prefix + 'base', JSON.stringify({
    userId: 'u1', revision: 2, savedAt: 1, state: base,
  }));
  await db.indexed.put(prefix + 'pending', JSON.stringify({
    userId: 'u1', revision: 2, savedAt: 2, base, state: next,
  }));
  const a = new AccountSave('u1', cloud.driver, rejectLocal, 'first', db.indexed);
  try {
    await a.start();
    await settle();
    assert.equal(a.current.status, 'saved');
    assert.equal(cloud.row().revision, 3);
    assert.deepEqual(cloud.row().state.quests.map(q => q.id).sort(), ['confirmed', 'pending']);
    assert.deepEqual(a.alternateDraftBackups, []);
  } finally { a.dispose(); }
});
