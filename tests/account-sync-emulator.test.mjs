import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, onSnapshot } from 'firebase/firestore';
import { AccountSave } from '../src/accountPersistence.ts';
import { newAccountGame } from '../src/accountGame.ts';
import { firebaseSave } from '../src/firebaseSave.ts';
import { completeQuest } from '../src/game.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';

const projectId = 'demo-play-your-life';
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(?:127\.0\.0\.1|localhost):\d+$/,
  'Для этого теста нужен локальный Firestore Emulator; рабочие данные недоступны');
const env = await initializeTestEnvironment({
  projectId,
  firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});
after(() => env.cleanup());

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  };
}

function waitForSave(engine, predicate, label) {
  if (predicate(engine.current)) return Promise.resolve(engine.current);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error(label + ': ' + engine.current.status + ' · ' + engine.current.message));
    }, 15000);
    const unsubscribe = engine.subscribe(snapshot => {
      if (!predicate(snapshot)) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve(snapshot);
    });
  });
}

function client(t, owner, writer, options = {}) {
  const db = env.authenticatedContext(owner).firestore();
  const firestoreDriver = firebaseSave(db, owner);
  const engine = new AccountSave(owner, options.wrapDriver?.(firestoreDriver) ?? firestoreDriver,
    options.storage ?? memoryStorage(), writer);
  const listen = () => onSnapshot(doc(db, 'players', owner), snapshot => {
    // Та же граница событий, что в AccountRoot: только серверные ревизии.
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    const revision = snapshot.get('revision');
    if (typeof revision === 'number' && revision > engine.knownRevision && engine.current.state)
      void engine.flush();
  });
  const unsubscribe = options.live === false ? () => {} : listen();
  const close = () => { unsubscribe(); engine.dispose(); };
  t.after(close);
  return { engine, firestoreDriver, close };
}

function add(state, owner, name) {
  return saveCustomQuest(state, { name, sphere: 'sport', difficulty: 'Medium', rewardCoins: 20 }, owner);
}

test('две установки: создание, перенос и завершение достигают второго клиента автоматически', { timeout: 60000 }, async t => {
  const owner = 'two-client-live';
  const web = client(t, owner, 'web');
  await web.engine.start(() => newAccountGame('Обмен'));
  assert.equal(web.engine.current.status, 'saved');
  const android = client(t, owner, 'android');
  await android.engine.start();
  assert.equal(android.engine.current.status, 'saved');

  const created = add(web.engine.current.state, owner, 'Одна задача');
  const id = created.quests[0].id;
  web.engine.change(created);
  await waitForSave(android.engine, s => s.status === 'saved' && s.state?.quests.some(q => q.id === id),
    'Мобильный клиент не получил новую задачу автоматически');
  assert.equal(android.engine.current.state.quests.length, 1);

  const dueAt = '2099-12-29';
  android.engine.change(updateTaskSettings(android.engine.current.state, id, { dueAt }));
  await waitForSave(web.engine, s => s.status === 'saved' && s.state?.quests.find(q => q.id === id)?.dueAt === dueAt,
    'Сайт не получил перенос автоматически');

  web.engine.change(completeQuest(web.engine.current.state, id));
  await waitForSave(web.engine, s => s.status === 'saved' && s.state?.quests.find(q => q.id === id)?.done,
    'Сайт не подтвердил завершение');
  const finished = await waitForSave(android.engine, s => s.status === 'saved' && s.state?.quests.find(q => q.id === id)?.done,
    'Мобильный клиент не получил завершение автоматически');
  assert.equal(finished.state.quests.length, 1);
  assert.equal(finished.state.coinTransactions.length, 1);
  assert.equal(finished.state.coins, 20);
  assert.equal(finished.state.completed, 1);
  const confirmed = await web.firestoreDriver.load();
  assert.equal(confirmed.state.quests.find(q => q.id === id)?.done, true);
  assert.equal(confirmed.state.coinTransactions.length, 1);
});

test('офлайн-очередь переживает перезапуск и объединяется с более новой облачной версией', { timeout: 60000 }, async t => {
  const owner = 'two-client-reconnect';
  const web = client(t, owner, 'web', { live: false });
  await web.engine.start(() => newAccountGame('Офлайн'));
  const storage = memoryStorage();
  const android = client(t, owner, 'android-before', {
    storage, live: false,
    // Обрывается только отправка этого клиента; облако для сайта работает.
    wrapDriver: driver => ({
      ...driver,
      save: async () => { throw Object.assign(new Error('Offline test'), { code: 'unavailable' }); },
    }),
  });
  await android.engine.start();
  const mobileDraft = add(android.engine.current.state, owner, 'С телефона без сети');
  const mobileId = mobileDraft.quests[0].id;
  android.engine.change(mobileDraft);
  await android.engine.flush();
  assert.equal(android.engine.current.status, 'offline');
  assert.equal(android.engine.current.localSaved, true);
  assert.equal(android.engine.pending, true);
  android.close();

  const webChange = add(web.engine.current.state, owner, 'С сайта');
  const webId = webChange.quests[0].id;
  web.engine.change(webChange);
  await web.engine.flush();
  assert.equal(web.engine.current.status, 'saved');

  const reopened = client(t, owner, 'android-after', { storage, live: false });
  await reopened.engine.start();
  const confirmed = await reopened.firestoreDriver.load();
  assert.equal(reopened.engine.current.status, 'saved');
  assert.equal(reopened.engine.pending, false);
  assert.deepEqual(confirmed.state.quests.map(q => q.id).sort(), [mobileId, webId].sort());
  assert.equal(reopened.engine.knownRevision, confirmed.revision);
});
