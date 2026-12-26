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
import { toggleTaskChecklist } from '../src/taskEditor.ts';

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

const step = (id, title = id, done = false) => ({ id, title, done });

async function checklistClients(t, owner, steps, androidOptions = {}) {
  const web = client(t, owner, 'web', { live: false });
  await web.engine.start(() => newAccountGame('Чек-лист'));
  const seeded = saveCustomQuest(web.engine.current.state, {
    name: 'Чек-лист в двух клиентах', sphere: 'sport', difficulty: 'Medium', rewardCoins: 20, subtasks: steps,
  }, owner, 'shared-checklist');
  web.engine.change(seeded);
  await web.engine.flush();
  assert.equal(web.engine.current.status, 'saved');
  const android = client(t, owner, 'android', { ...androidOptions, live: false });
  await android.engine.start();
  assert.equal(android.engine.current.status, 'saved');
  assert.equal(android.engine.knownRevision, web.engine.knownRevision);
  const id = 'shared-checklist';
  return { web, android, id };
}
const checklist = state => state.quests.find(q => q.id === 'shared-checklist').subtasks ?? [];
const writeChecklist = (engine, id, subtasks) => engine.change(updateTaskSettings(engine.current.state, id, { subtasks }));
async function saveBoth(web, android) {
  await web.engine.flush();
  assert.equal(web.engine.current.status, 'saved');
  await android.engine.flush();
  assert.equal(android.engine.current.status, 'saved');
  await web.engine.refresh();
  assert.equal(web.engine.current.status, 'saved');
  assert.deepEqual(checklist(web.engine.current.state), checklist(android.engine.current.state));
  return (await web.firestoreDriver.load()).state;
}

test('чек-лист: независимые отметки, добавления, правка названия и порядок сходятся по ID', { timeout: 60000 }, async t => {
  const initial = [step('a'), step('b'), step('c')];
  const { web, android, id } = await checklistClients(t, 'checklist-order', initial);
  const markedWeb = toggleTaskChecklist(web.engine.current.state, id, 'a', true);
  const [a, b, c] = checklist(markedWeb);
  web.engine.change(updateTaskSettings(markedWeb, id, { subtasks: [c, a, b] }));
  const markedAndroid = toggleTaskChecklist(android.engine.current.state, id, 'b', true);
  android.engine.change(updateTaskSettings(markedAndroid, id, {
    subtasks: [
      ...checklist(markedAndroid).map(s => s.id === 'a' ? { ...s, title: 'Переименовано на телефоне' } : s),
      step('d', 'Добавлено на телефоне'),
    ],
  }));
  const state = await saveBoth(web, android);
  assert.deepEqual(checklist(state), [
    step('c'), step('a', 'Переименовано на телефоне', true), step('b', 'b', true), step('d', 'Добавлено на телефоне'),
  ]);
  assert.equal(state.quests[0].done, false);
  assert.equal(state.coins, 0);
});

test('чек-лист: конфликт названия, удаление против правки и удаление нетронутой строки', { timeout: 60000 }, async t => {
  const { web, android, id } = await checklistClients(t, 'checklist-competition', [step('a'), step('b'), step('c')]);
  writeChecklist(web.engine, id, [step('a', 'С сайта'), step('b', 'Правка на сайте'), step('c')]);
  writeChecklist(android.engine, id, [step('a', 'С телефона')]);
  const state = await saveBoth(web, android);
  assert.deepEqual(checklist(state), [step('a', 'С телефона'), step('b', 'Правка на сайте')]);
});

test('чек-лист: две перестановки выбирают порядок текущей записи, не теряя правку другого клиента', { timeout: 60000 }, async t => {
  const { web, android, id } = await checklistClients(t, 'checklist-two-orders', [step('a'), step('b'), step('c')]);
  writeChecklist(web.engine, id, [step('c', 'Текст с сайта'), step('b'), step('a')]);
  writeChecklist(android.engine, id, [step('b'), step('a'), step('c')]);
  const state = await saveBoth(web, android);
  assert.deepEqual(checklist(state), [step('b'), step('a'), step('c', 'Текст с сайта')]);
});

test('чек-лист: удаление всех пунктов не восстанавливает нетронутые строки', { timeout: 60000 }, async t => {
  const { web, android, id } = await checklistClients(t, 'checklist-remove-all', [step('a'), step('b')]);
  writeChecklist(web.engine, id, [step('a', 'Правка на сайте'), step('b')]);
  writeChecklist(android.engine, id, []);
  assert.equal(android.engine.current.state.quests[0].subtasks, undefined);
  const state = await saveBoth(web, android);
  assert.deepEqual(checklist(state), [step('a', 'Правка на сайте')]);
});

test('чек-лист: совместные отметки не платят автоматически; потерянный ответ не дублирует награду', { timeout: 60000 }, async t => {
  let dropAcknowledgement = false;
  let firstConfirmed = null;
  let saveAttempts = 0;
  const replayCommits = [];
  const { web, android, id } = await checklistClients(t, 'checklist-single-reward', [step('a'), step('b')], {
    wrapDriver: driver => ({
      ...driver,
      save: async (state, revision, progress) => {
        if (state.quests[0]?.done) saveAttempts++;
        const row = await driver.save(state, revision, (step, committed) => {
          if (firstConfirmed && committed) replayCommits.push(step);
          return progress?.(step, committed);
        });
        if (row?.state.quests[0].done && dropAcknowledgement) {
          dropAcknowledgement = false;
          // Capture the authoritative state before the engine can start any retry.
          firstConfirmed = await driver.load(true);
          assert.equal(firstConfirmed.revision, row.revision);
          throw Object.assign(new Error('Emulator only: lost acknowledgement'), { code: 'unavailable' });
        }
        return row;
      },
    }),
  });
  web.engine.change(toggleTaskChecklist(web.engine.current.state, id, 'a', true));
  android.engine.change(toggleTaskChecklist(android.engine.current.state, id, 'b', true));
  const checked = await saveBoth(web, android);
  assert.equal(checklist(checked).every(item => item.done), true);
  assert.equal(checked.quests[0].done, false);
  assert.equal(checked.xp, 0);
  assert.equal(checked.coins, 0);
  assert.equal((checked.coinTransactions ?? []).length, 0);
  assert.equal(checked.events.filter(event => event.kind === 'quest' && event.sourceId === id).length, 0);

  dropAcknowledgement = true;
  android.engine.change(completeQuest(android.engine.current.state, id));
  await android.engine.flush();
  await waitForSave(android.engine, s => s.status === 'saved' && s.state?.quests[0].done,
    'Автоповтор не подтвердил завершение');
  await android.engine.flush();
  await web.engine.refresh();
  const finalRow = await web.firestoreDriver.load(true);
  const confirmed = finalRow.state;
  assert.equal(web.engine.current.state.quests[0].done, true);
  assert.equal(confirmed.coins, 20);
  assert.equal(confirmed.coinTransactions.length, 1);
  const [payment] = confirmed.coinTransactions;
  assert.deepEqual(
    { id: payment.transactionId, sourceId: payment.sourceId, type: payment.type, amount: payment.amount },
    { id: `quest:${id}`, sourceId: id, type: 'QUEST_REWARD', amount: 20 },
  );
  assert.equal(confirmed.events.filter(event => event.kind === 'quest' && event.sourceId === id).length, 1);
  assert.equal(confirmed.quests[0].rewardClaimed, true);
  assert.equal(confirmed.completed, 1);
  assert.equal(dropAcknowledgement, false, 'Ответ на успешное сохранение действительно был потерян');
  assert.ok(firstConfirmed, 'Завершение уже было записано до повторного запроса');
  assert.ok(saveAttempts >= 1); // Driver attempts are not monetary operations.
  const proof = state => ({
    coins: state.coins,
    xp: state.xp,
    completed: state.completed,
    payments: state.coinTransactions,
    taskEvents: state.events.filter(event => event.kind === 'quest' && event.sourceId === id),
  });
  assert.deepEqual(proof(confirmed), proof(firstConfirmed.state));
  assert.equal(finalRow.revision - firstConfirmed.revision, replayCommits.length);
  for (const [i, step] of replayCommits.entries()) {
    assert.equal(step.revision, firstConfirmed.revision + i + 1);
    assert.deepEqual(proof(step.state), proof(firstConfirmed.state), 'Повторный коммит не меняет награду или событие');
  }
});
