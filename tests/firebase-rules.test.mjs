import { startFocus, pauseFocus, resumeFocus, finishFocus, focusRecords } from '../src/focusSessions.ts';
import { mergeStates } from '../src/stateMerge.ts';
import assert from "node:assert/strict";
import { firebaseSave } from "../src/firebaseSave.ts";
import { completeQuest, reopenQuest } from "../src/game.ts";
import { test, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import { newAccountGame } from "../src/accountGame.ts";
import { quickPlanningTask, moveTaskToDay, logTaskTime, savePlanningSettings, setTaskDependencies } from '../src/planner.ts';
import { acceptSharedInvite, createSharedInvite, createSharedSpace, createSharedTask, subscribeSharedTasks, updateSharedTask } from '../src/sharedTasks.ts';
import { createSharedProjectNode, renameSharedProjectNode, placeSharedTask } from '../src/sharedProjects.ts';
import { syncSharedSphere, activateSharedProjects, shareProjectsForEditing, previewAllSharedProjectCopies, publishAllSharedProjectCopies, withdrawSharedProjectCopy } from '../src/sharedProjectCopies.ts';
import { actualMinutes, moveCount, planningSettings } from '../src/planningData.ts';
const env = await initializeTestEnvironment({
  projectId: "demo-play-your-life",
  firestore: { rules: readFileSync("firestore.rules", "utf8") },
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());
test('вложения изолированы по uid, схема не принимает файл, ключ или подмену диска', async () => {
  const db = env.authenticatedContext('alice').firestore();
  const other = env.authenticatedContext('bob').firestore();
  const path = 'players/alice/attachments/f1';
  const ref = doc(db, path);
  const meta = { id: 'f1', name: 'Файл', mime: 'text/plain', size: 2, key: 'q1', sphere: 'health', kind: 'task',
    driveId: '', itemId: '', eTag: '', path: '', status: 'pending', checksum: 'a'.repeat(64) };
  await assertSucceeds(setDoc(ref, meta));
  await assertFails(getDoc(doc(other, path)));
  await assertFails(setDoc(doc(other, path), meta));
  await assertFails(getDocs(collection(other, 'players/alice/attachments')));
  await assertFails(updateDoc(ref, { bytes: 'data:image/png;base64,QQ==' }));
  await assertFails(updateDoc(ref, { accessToken: 'secret' }));
  await assertFails(updateDoc(ref, { status: 'synced' }));
  await assertSucceeds(updateDoc(ref, { status: 'synced', driveId: 'disk', itemId: 'file', eTag: '1', path: '/01. PLAY YOUR LIFE/01 Здоровье/f' }));
  await assertFails(updateDoc(ref, { driveId: 'else' }));
  await assertFails(deleteDoc(ref));
  const folder = doc(db, 'players/alice/attachmentSettings/catalog');
  await assertSucceeds(setDoc(folder, { rootId: 'A', driveId: 'B', rows: [] }));
  await assertFails(updateDoc(folder, { rootId: 'Z' }));
  await assertFails(getDoc(doc(other, folder.path)));
});
const save = (xp = 0, revision = 1) => ({
  state: { ...newAccountGame("Игрок"), xp },
  revision,
  updatedAt: serverTimestamp(),
});
test("владелец создаёт игру с 0 XP и обновляет только следующую версию", async () => {
  const db = env.authenticatedContext("alice").firestore(),
    ref = doc(db, "players", "alice");
  await assertSucceeds(setDoc(ref, save()));
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(updateDoc(ref, save(20, 2)));
  await assertFails(updateDoc(ref, save(50, 2)));
  await assertFails(setDoc(doc(db, "players", "other"), save()));
});
test("создание аккаунта с уже накопленным локальным прогрессом (игрок успел сыграть до первой синхронизации) переносит прогресс, а не теряет его", async () => {
  const db = env.authenticatedContext("alice").firestore(),
    driver = firebaseSave(db, "alice");
  let local = saveCustomQuest(
    newAccountGame("Алиса"),
    {
      name: "Тест 1",
      sphere: "health",
      difficulty: "Very Hard",
      rewardCoins: 0,
    },
    "alice",
  );
  local = completeQuest(local, local.quests[0].id);
  assert.equal(local.xp, 80);
  const created = await driver.create(local);
  assert.equal(created.state.xp, 80);
  assert.equal(created.state.quests[0].done, true);
  assert.equal(created.state.coinTransactions.length, 1);
  const loaded = await driver.load();
  assert.equal(loaded.state.xp, 80);
  assert.equal(loaded.state.coinTransactions.length, 1);
});
test("другой пользователь не читает и не меняет чужую игру", async () => {
  await assertSucceeds(
    setDoc(
      doc(env.authenticatedContext("alice").firestore(), "players", "alice"),
      save(),
    ),
  );
  const db = env.authenticatedContext("bob").firestore(),
    ref = doc(db, "players", "alice");
  await assertFails(getDoc(ref));
  await assertFails(updateDoc(ref, save(999, 2)));
  await assertFails(deleteDoc(ref));
  await assertSucceeds(setDoc(doc(db, "players", "bob"), save()));
  await assertFails(getDocs(collection(db, "players")));
});
test("анонимный доступ закрыт, демо XP и неверные версии при создании запрещены", async () => {
  const db = env.unauthenticatedContext().firestore(),
    ref = doc(db, "players", "alice");
  await assertFails(getDoc(ref));
  await assertFails(setDoc(ref, save()));
  const own = doc(
    env.authenticatedContext("alice").firestore(),
    "players",
    "alice",
  );
  await assertFails(setDoc(own, save(2450)));
  await assertFails(setDoc(own, save(0, 2)));
  await assertFails(
    setDoc(own, {
      ...save(),
      state: { ...newAccountGame("Игрок"), profile: { mode: "demo" } },
    }),
  );
  await assertFails(setDoc(own, { ...save(), unexpected: "field" }));
});

test("SDK сохраняет выполненный квест и XP между сессиями одного аккаунта", async () => {
  const alice = firebaseSave(
    env.authenticatedContext("alice").firestore(),
    "alice",
  );
  const fresh = await alice.create(newAccountGame("Алиса"));
  assert.equal(fresh.state.xp, 0);
  const withQuest = {
    ...fresh.state,
    quests: [
      {
        id: "read",
        name: "Читать",
        sphere: "growth",
        xp: 20,
        difficulty: "Simple",
        done: false,
      },
    ],
  };
  const planned = await alice.save(withQuest, fresh.revision);
  const completed = completeQuest(planned.state, "read");
  await alice.save(completed, planned.revision);
  const anotherSession = firebaseSave(
    env.authenticatedContext("alice").firestore(),
    "alice",
  );
  const loaded = await anotherSession.load();
  assert.equal(loaded.state.xp, 20);
  assert.equal(loaded.state.spheres.growth.xp, 20);
  assert.equal(loaded.state.quests[0].done, true);
  assert.equal(loaded.state.completed, 1);
  assert.ok(loaded.state.coins > 0);
  assert.equal(loaded.state.events.length, 1);
  assert.equal(await alice.save(withQuest, planned.revision), null);
  const bob = firebaseSave(env.authenticatedContext("bob").firestore(), "bob");
  const separate = await bob.create(newAccountGame("Боб"));
  assert.equal(separate.state.xp, 0);
  await assertFails(
    firebaseSave(env.authenticatedContext("bob").firestore(), "alice").load(),
  );
});

// Регрессия аудита 26.10.2026 (AUD-001): validRecord() в firestore.rules не
// включал сферу "psychology" (десятая сфера, добавлена в 0.53.0) в свой
// список допустимых значений — облачное сохранение любой задачи или привычки
// этой сферы отклонялось правилами (permission-denied) сразу после первого
// такого квеста, хотя клиент не показывал ошибки валидации. Тест ловит это,
// сохраняя и выполняя квест сферы "psychology" через настоящий драйвер.
test("SDK сохраняет выполненный квест сферы «psychology» (десятая сфера, 0.53.0)", async () => {
  const alice = firebaseSave(
    env.authenticatedContext("alice").firestore(),
    "alice",
  );
  const fresh = await alice.create(newAccountGame("Алиса"));
  const withQuest = {
    ...fresh.state,
    quests: [
      {
        id: "reflect",
        name: "Дневник мыслей",
        sphere: "psychology",
        xp: 20,
        difficulty: "Simple",
        done: false,
      },
    ],
  };
  const planned = await alice.save(withQuest, fresh.revision);
  const completed = completeQuest(planned.state, "reflect");
  await alice.save(completed, planned.revision);
  const anotherSession = firebaseSave(
    env.authenticatedContext("alice").firestore(),
    "alice",
  );
  const loaded = await anotherSession.load();
  assert.equal(loaded.state.spheres.psychology.xp, 20);
  assert.equal(loaded.state.quests[0].done, true);
});

import {
  saveCustomQuest,
  saveHabit,
  completeHabit,
} from "../src/personalQuests.ts";
test("квест: транзакционный лимит, лайфкоины и журнал, повтор и подделка баланса запрещены", async () => {
  const db = env.authenticatedContext("alice").firestore(),
    driver = firebaseSave(db, "alice");
  const fresh = await driver.create(newAccountGame("Алиса"));
  let s = saveCustomQuest(
    fresh.state,
    {
      name: "Личный квест",
      sphere: "sport",
      difficulty: "Medium",
      rewardCoins: 100,
      virtualRewardId: "cup_basic",
    },
    "alice",
  );
  let row = await driver.save(s, fresh.revision);
  row = await driver.save(
    completeQuest(row.state, s.quests[0].id),
    row.revision,
  );
  assert.equal(row.state.coins, 100);
  assert.equal(row.state.coinTransactions.length, 1);
  const same = await driver.save(
    completeQuest(row.state, s.quests[0].id),
    row.revision,
  );
  assert.equal(same.state.coins, 100);
  row = await driver.save(
    reopenQuest(same.state, s.quests[0].id),
    same.revision,
  );
  assert.equal(row.state.quests[0].done, false);
  assert.equal(row.state.coins, 100);
  assert.equal(row.state.coinTransactions.length, 1);
  row = await driver.save(
    completeQuest(row.state, s.quests[0].id),
    row.revision,
  );
  assert.equal(row.state.quests[0].done, true);
  assert.equal(row.state.coins, 100);
  assert.equal(row.state.coinTransactions.length, 1);
  assert.equal(row.state.completed, 1);
  const ref = doc(db, "players", "alice"),
    data = (await getDoc(ref)).data();
  await assertFails(
    updateDoc(ref, {
      state: { ...data.state, coins: 999999 },
      recordChanges: [],
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
  const id = `quest:${s.quests[0].id}`;
  await assertFails(
    updateDoc(ref, {
      economyRecords: {
        ...data.economyRecords,
        [id]: { ...data.economyRecords[id], coins: 101 },
      },
      recordChanges: [id],
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(ref, {
      economyRecords: {
        ...data.economyRecords,
        [id]: { ...data.economyRecords[id], completed: false },
      },
      recordChanges: [id],
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(getDoc(doc(bob, "players", "alice")));
});
test("привычка: только 0–10 лайфкоинов, однократное выполнение, история не удаляется", async () => {
  const db = env.authenticatedContext("alice").firestore(),
    driver = firebaseSave(db, "alice");
  const fresh = await driver.create(newAccountGame("Алиса"));
  let s = saveHabit(
    fresh.state,
    {
      title: "Вода",
      sphere: "health",
      iconId: "water",
      targetValue: 2,
      unit: "литра",
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      rewardCoins: 10,
    },
    "alice",
  );
  let row;
  await assert.doesNotReject(async () => {
    row = await driver.save(s, fresh.revision);
  }, "Регистрация привычки");
  const ref = doc(db, "players", "alice"),
    approved = (await getDoc(ref)).data(),
    id = `habit:${s.habits[0].id}`,
    completed = JSON.parse(
      JSON.stringify(completeHabit(row.state, s.habits[0].id, "alice")),
    ),
    day = String(completed.habitCompletions[0].dayOrdinal);
  const payout = {
    state: completed,
    economyRecords: {
      ...approved.economyRecords,
      [id]: {
        ...approved.economyRecords[id],
        locked: true,
        claims: { [day]: true },
      },
    },
    recordChanges: [id],
    rewardProofs: {
      [id]: {
        sourceIndex: 0,
        completionIndex: 0,
        receiptIndex: 0,
        claimDay: day,
      },
    },
    revision: approved.revision + 1,
    updatedAt: serverTimestamp(),
  };
  await assertFails(
    updateDoc(ref, {
      ...payout,
      state: { ...completed, coinTransactions: [] },
    }),
  );
  await assertFails(
    updateDoc(ref, {
      ...payout,
      state: {
        ...completed,
        habits: completed.habits.map((h) => ({ ...h, ownerId: "bob" })),
      },
    }),
  );
  await assertFails(
    updateDoc(ref, {
      ...payout,
      state: {
        ...completed,
        coins: 11,
        habits: completed.habits.map((h) => ({ ...h, rewardCoins: 11 })),
        coinTransactions: completed.coinTransactions.map((t) => ({
          ...t,
          amount: 11,
        })),
      },
      economyRecords: {
        ...payout.economyRecords,
        [id]: { ...payout.economyRecords[id], coins: 11 },
      },
    }),
  );
  const future = String(Number(day) + 1);
  await assertFails(
    updateDoc(ref, {
      ...payout,
      state: {
        ...completed,
        habitCompletions: completed.habitCompletions.map((c) => ({
          ...c,
          dayOrdinal: Number(future),
        })),
      },
      economyRecords: {
        ...payout.economyRecords,
        [id]: { ...payout.economyRecords[id], claims: { [future]: true } },
      },
      rewardProofs: { [id]: { ...payout.rewardProofs[id], claimDay: future } },
    }),
  );
  await assert.doesNotReject(async () => {
    row = await driver.save(
      completeHabit(row.state, s.habits[0].id, "alice"),
      row.revision,
    );
  }, "Ежедневная выплата привычки");
  assert.equal(row.state.coins, 10);
  assert.equal(row.state.habitCompletions.length, 1);
  const same = await driver.save(
    completeHabit(row.state, s.habits[0].id, "alice"),
    row.revision,
  );
  assert.equal(same.state.coins, 10);
  const data = (await getDoc(ref)).data();
  await assertFails(
    updateDoc(ref, {
      economyRecords: {
        ...data.economyRecords,
        [id]: { ...data.economyRecords[id], coins: 11 },
      },
      recordChanges: [id],
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(ref, {
      economyRecords: {
        ...data.economyRecords,
        [id]: { ...data.economyRecords[id], claims: {} },
      },
      recordChanges: [id],
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
});
test("быстрое создание и выполнение, серия из 12 квестов и устаревшая сессия", async () => {
  const driver = firebaseSave(
    env.authenticatedContext("alice").firestore(),
    "alice",
  );
  const fresh = await driver.create(newAccountGame("Алиса"));
  let s = fresh.state;
  for (let i = 0; i < 12; i++) {
    s = saveCustomQuest(
      s,
      {
        name: `Квест ${i}`,
        sphere: "growth",
        difficulty: "Simple",
        rewardCoins: 1,
      },
      "alice",
    );
    s = completeQuest(s, s.quests.at(-1).id);
  }
  const saved = await driver.save(s, fresh.revision);
  assert.equal(saved.state.coins, 12);
  assert.equal(saved.state.completed, 12);
  assert.equal(await driver.save(s, fresh.revision), null);
  const loaded = await driver.load();
  assert.equal(loaded.state.coinTransactions.length, 12);
  assert.equal(loaded.state.coins, 12);
});
test("начисление без журнала или с чужим ownerId запрещено на сервере", async () => {
  const db = env.authenticatedContext("alice").firestore(),
    driver = firebaseSave(db, "alice");
  const fresh = await driver.create(newAccountGame("A"));
  const s = saveCustomQuest(
    fresh.state,
    { name: "Квест", sphere: "health", difficulty: "Simple", rewardCoins: 10 },
    "alice",
  );
  const row = await driver.save(s, fresh.revision);
  const ref = doc(db, "players", "alice"),
    data = (await getDoc(ref)).data(),
    key = `quest:${s.quests[0].id}`;
  await assertFails(
    updateDoc(ref, {
      state: { ...data.state, coins: 10 },
      economyRecords: {
        ...data.economyRecords,
        [key]: { ...data.economyRecords[key], completed: true, locked: true },
      },
      recordChanges: [key],
      rewardProofs: {},
      revision: data.revision + 1,
      updatedAt: serverTimestamp(),
    }),
  );
  const stolen = {
    ...row.state,
    quests: row.state.quests.map((q) => ({ ...q, ownerId: "bob" })),
  };
  await assert.rejects(driver.save(stolen, row.revision));
});

test('SDK сохраняет цель, этапы, заметки, прогресс и однократные награды в той же игре', async () => {
  const { saveGoal, saveStage, saveTask, moveStage, finishStage } = await import('../src/planning.ts');
  const { goalProgressValue } = await import('../src/goalWorkspace.ts');
  const driver = firebaseSave(env.authenticatedContext('alice').firestore(), 'alice');
  const fresh = await driver.create(newAccountGame('Алиса'));
  let state = saveGoal(fresh.state, { name: 'Личная цель', sphere: 'english', target: 100, reward: 200, progressMode: 'tasks', motivation: 'Моя мотивация' });
  const goalId = state.goals[0].id;
  state = saveStage(state, goalId, { name: 'Первый этап', notes: 'Мои заметки', status: 'active' });
  state = saveStage(state, goalId, { name: 'Второй этап', status: 'planned', completionMode: 'manual', startsAt: '2026-01-01T12:00:00Z', dueAt: '2027-12-31T12:00:00Z' });
  const [stageId, secondId] = state.goals[0].stages.map(s => s.id);
  state = saveTask(state, { name: 'Первый шаг', sphere: 'english', difficulty: 'Micro', goalId, stageId, required: true, weight: 2 });
  const taskId = state.quests[0].id;
  const planned = await driver.save(state, fresh.revision);
  assert.ok(planned);
  // goalProgressValue (0.61.1) учитывает оба этапа цели: второй (ручной, без задач)
  // тоже нужно завершить явно, иначе цель не достигает 100% только из-за того,
  // что выполнена единственная задача первого этапа. Завершаем его до
  // completeQuest, чтобы награда цели выдалась естественно — в тот момент,
  // когда действительно выполнены все условия обоих этапов.
  state = finishStage(planned.state, goalId, secondId);
  state = completeQuest(state, taskId);
  state = moveStage(state, goalId, secondId, 0);
  const completed = await driver.save(state, planned.revision);
  const reopened = firebaseSave(env.authenticatedContext('alice').firestore(), 'alice');
  const loaded = await reopened.load();
  assert.equal(goalProgressValue(loaded.state, loaded.state.goals[0]), 100);
  assert.equal(loaded.state.goals[0].motivation, 'Моя мотивация');
  assert.equal(loaded.state.goals[0].stages[1].notes, 'Мои заметки');
  assert.equal(loaded.state.goals[0].stages[1].status, 'completed');
  assert.equal(loaded.state.quests[0].stageId, stageId);
  assert.equal(loaded.state.events.filter(e => e.goalId === goalId && e.kind === 'goal').length, 1);
  assert.equal(loaded.state.events.find(e => e.kind === 'quest' && e.stageId === stageId).stageProgress, 100);
  assert.deepEqual(completeQuest(loaded.state, taskId), loaded.state);
  assert.equal(await driver.save(state, planned.revision), null);
  assert.equal(loaded.revision, completed.revision);
  await assertFails(getDoc(doc(env.authenticatedContext('bob').firestore(), 'players', 'alice')));
});

// Разделённое сохранение (Issue #34): архив событий и обложки в подколлекциях.
const cover = "data:image/jpeg;base64," + "A".repeat(2000);
test("архив и обложки доступны только владельцу, обложку нельзя подменить", async () => {
  const db = env.authenticatedContext("alice").firestore();
  const month = doc(db, "players", "alice", "history", "2026-07");
  const image = doc(db, "players", "alice", "images", "goal-b2-0a1b2c3d");
  await assertSucceeds(setDoc(month, { events: [], updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(month, { events: [{ id: "legacy" }], updatedAt: serverTimestamp() }));
  const versioned = doc(db, "players", "alice", "history", "2026-07-1-0a1b2c3d");
  await assertSucceeds(setDoc(versioned, { events: [{ id: "v1" }], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(versioned, { events: [{ id: "v2" }], updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(image, { data: cover, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(image, { data: cover, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(image, { data: cover + "B", updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "players", "alice", "history", "июль"), { events: [], updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, "players", "alice", "images", "goal-b2-11111111"), { data: "javascript:alert(1)", updatedAt: serverTimestamp() }));
  await assertFails(setDoc(month, { events: [], extra: 1, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(month));
  await assertFails(getDocs(collection(db, "players", "alice", "images")));
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(getDoc(doc(bob, "players", "alice", "history", "2026-07")));
  await assertFails(getDoc(doc(bob, "players", "alice", "images", "goal-b2-0a1b2c3d")));
  await assertFails(setDoc(doc(bob, "players", "alice", "history", "2026-08"), { events: [], updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(bob, "players", "alice", "images", "goal-b2-0a1b2c3d")));
  await assertSucceeds(deleteDoc(image));
});

test("SDK переносит старую историю и обложки в подколлекции и собирает игру обратно", async () => {
  const db = env.authenticatedContext("alice").firestore();
  const driver = firebaseSave(db, "alice");
  const fresh = await driver.create(newAccountGame("Алиса"));
  const old = new Date(Date.now() - 120 * 86400000).toISOString();
  const state = {
    ...fresh.state,
    goals: [{ id: "g1", name: "Цель с обложкой", sphere: "sport", current: 0, target: 10, created: "2026-10-01", reward: 100, rewarded: false, image: cover }],
    events: [
      { id: "recent", sphere: "sport", title: "Недавнее", xp: 0, date: new Date().toISOString(), kind: "planning" },
      { id: "archived", sphere: "sport", title: "Старое", xp: 0, date: old, kind: "planning" },
    ],
  };
  const saved = await driver.save(state, fresh.revision);
  assert.ok(saved);
  const main = (await getDoc(doc(db, "players", "alice"))).data();
  assert.deepEqual(main.state.events.map((e) => e.id), ["recent"]);
  assert.equal(Object.keys(main.state.historyIndex).length, 1);
  assert.equal(main.state.goals[0].image, undefined);
  assert.deepEqual(Object.keys(main.state.imageRefs), ["goal:g1"]);
  const loaded = await firebaseSave(db, "alice").load();
  assert.deepEqual(loaded.state.events.map((e) => e.id), ["recent", "archived"]);
  assert.equal(loaded.state.goals[0].image, cover);
  assert.equal(loaded.state.historyIndex, undefined);
  // Удалённая обложка убирается из облака после сохранения.
  const removed = {
    ...loaded.state,
    goals: loaded.state.goals.map((g) => ({ ...g, image: undefined })),
  };
  await driver.save(removed, loaded.revision);
  const again = await firebaseSave(db, "alice").load();
  assert.equal(again.state.goals[0].image, undefined);
  assert.equal((await getDoc(doc(db, "players", "alice", "images", main.state.imageRefs["goal:g1"]))).exists(), false);
  assert.equal(again.state.events.length, 2);
});

test('настройки плана и структурированная история проходят SDK и правила без изменения наград', async () => {
  const uid = 'planner-data';
  const db = env.authenticatedContext(uid).firestore();
  const driver = firebaseSave(db, uid);
  const fresh = await driver.create(newAccountGame('Планировщик'));
  let state = quickPlanningTask(fresh.state, 'Проверить сохранение плана', uid);
  const id = state.quests[0].id;
  state = quickPlanningTask(state, 'Зависимый шаг', uid);
  state = setTaskDependencies(state, state.quests[1].id, [id], uid);
  state = moveTaskToDay(state, id, '2026-11-10', uid);
  state = moveTaskToDay(state, id, '2026-11-11', uid, 'Не хватило времени');
  state = logTaskTime(state, id, 40, uid);
  state = savePlanningSettings(state, { ...planningSettings(state), dailyMinutes: 120 });
  assert.ok(await driver.save(state, fresh.revision));
  const loaded = await firebaseSave(db, uid).load();
  assert.equal(loaded.state.planningSettings.dailyMinutes, 120);
  assert.deepEqual(loaded.state.quests[1].planning.dependencyIds, [id]);
  assert.equal(loaded.state.quests[0].planning.inbox, false);
  assert.equal(actualMinutes(loaded.state, id), 40);
  assert.equal(moveCount(loaded.state, id), 1);
  assert.equal(loaded.state.xp, 0);
  assert.equal(loaded.state.coins, 0);
});

test("конкурентные изменения одного архивного месяца не повреждают историю победившей ревизии", async () => {
  const db = env.authenticatedContext("archive-race").firestore();
  const seedDriver = firebaseSave(db, "archive-race");
  const fresh = await seedDriver.create(newAccountGame("Алиса"));
  const old = new Date(Date.now() - 120 * 86400000).toISOString();
  const seeded = await seedDriver.save({
    ...fresh.state,
    events: [{ id: "race-event", sphere: "health", title: "Исходное событие", xp: 0, date: old, kind: "planning" }],
  }, fresh.revision);
  assert.ok(seeded);

  const driverA = firebaseSave(db, "archive-race");
  const driverB = firebaseSave(db, "archive-race");
  const [loadedA, loadedB] = await Promise.all([driverA.load(), driverB.load()]);
  const stateA = { ...loadedA.state, events: loadedA.state.events.map((event) => ({ ...event, title: "Правка устройства A" })) };
  const stateB = { ...loadedB.state, events: loadedB.state.events.map((event) => ({ ...event, title: "Правка устройства B" })) };
  const [savedA, savedB] = await Promise.all([
    driverA.save(stateA, loadedA.revision),
    driverB.save(stateB, loadedB.revision),
  ]);
  assert.notEqual(Boolean(savedA), Boolean(savedB), "должна пройти ровно одна устаревшая запись");
  const winner = savedA ?? savedB;
  const current = await firebaseSave(db, "archive-race").load();
  assert.equal(current.state.events[0].title, winner.state.events[0].title);
  const stored = (await getDoc(doc(db, "players", "archive-race"))).data();
  for (const [month, signature] of Object.entries(stored.state.historyIndex)) {
    const archiveId = `${month}-${signature}`;
    assert.ok((await getDoc(doc(db, "players", "archive-race", "history", archiveId))).exists());
  }
});

test('Сайт и Android — два клиента, прямое чтение и обратная запись с теми же правилами', async () => {
  const uid = 'web-phone-sync';
  const site = firebaseSave(env.authenticatedContext(uid).firestore(), uid);
  const phone = firebaseSave(env.authenticatedContext(uid).firestore(), uid, true);
  const fresh = await site.create(newAccountGame('Игрок'));
  const posted = await site.save(quickPlanningTask(fresh.state, 'С сайта', uid), fresh.revision);
  const received = await phone.load(true);
  assert.equal(received.revision, posted.revision);
  assert.equal(received.state.quests[0].name, 'С сайта');
  const sent = await phone.save(quickPlanningTask(received.state, 'С телефона', uid), received.revision);
  const loaded = await site.load();
  assert.equal(loaded.revision, sent.revision);
  assert.deepEqual(loaded.state.quests.map(q => q.name).sort(), ['С сайта', 'С телефона']);
  const denied = firebaseSave(env.authenticatedContext('outsider').firestore(), uid, true);
  await assertFails(denied.load(true));
});

test('Фокус — восстановление паузы на телефоне, конфликт завершений и повторный вход', async () => {
  const uid = 'focus-sync';
  const client = (phone = false) => firebaseSave(env.authenticatedContext(uid).firestore(), uid, phone);
  const site = client(), phone = client(true);
  const fresh = await site.create(newAccountGame('Фокус'));
  const state = quickPlanningTask(fresh.state, 'Проверка', uid);
  const taskId = state.quests[0].id;
  const at = min => new Date(Date.UTC(2026, 5, 1, 10, min));
  const started = startFocus(state, {taskId, minutes:25}, at(0), 'shared');
  const paused = pauseFocus(started, at(3));
  assert.ok(await site.save(paused, fresh.revision));
  const base = await phone.load(true);
  assert.deepEqual(base.state.focusSession, paused.focusSession);
  const saved = finishFocus(resumeFocus(base.state, at(8)), {}, at(10));
  assert.ok(await phone.save(saved, base.revision));
  const offline = finishFocus(paused, {}, at(12));
  assert.equal(await site.save(offline, base.revision), null);
  const remote = await site.load();
  const merged = mergeStates(paused, offline, remote.state);
  assert.ok(await site.save(merged, remote.revision));
  const restored = await client().load();
  assert.equal(restored.state.focusSession, undefined);
  assert.deepEqual(focusRecords(restored.state).map(r => [r.seconds,r.pausedSeconds]), [[300,300]]);
});


test('импорт завершённой истории TickTick с сайта сохраняется в Firebase и читается на Android без начисления наград', async () => {
  const uid = 'history-ticktick';
  const site = firebaseSave(env.authenticatedContext(uid).firestore(), uid);
  const phone = firebaseSave(env.authenticatedContext(uid).firestore(), uid, true);
  const initial = await site.create(newAccountGame('Игрок'));
  const { saveTask } = await import('../src/planning.ts');
  let history = initial.state;
  const at = '2026-10-02T09:00:00.000Z';
  for (const id of ['history-1', 'history-2', 'history-3']) {
    history = saveTask(history, { id, name: id, sphere: 'health', difficulty: 'Medium', sourceType: 'USER_CREATED', ownerId: uid, rewardCoins: 0, tickTickTaskId: id });
    history = { ...history, quests: history.quests.map(q => q.id !== id ? q : {
      ...q, done: true, completedAt: at, rewardLocked: true, rewardClaimed: true,
      rewardClaimedAt: at, tickTickHistoryImported: true, distributionStatus: 'distributed', createdAt: at,
    }) };
  }
  const written = await site.save(history, initial.revision);
  assert.ok(written);
  const actual = await phone.load(true);
  assert.equal(actual.state.quests.filter(q => q.tickTickHistoryImported && q.done).length, 3);
  assert.equal(actual.state.coins, initial.state.coins);
  assert.equal(actual.state.xp, initial.state.xp);
  assert.equal(actual.state.completed, initial.state.completed);
  assert.deepEqual(actual.state.coinTransactions ?? [], initial.state.coinTransactions ?? []);
  const stored = (await getDoc(doc(env.authenticatedContext(uid).firestore(), 'players', uid))).data();
  assert.ok(actual.state.quests.every(q => stored.economyRecords['quest:' + q.id].completed));
  assert.equal(new Set(actual.state.quests.map(q => q.id)).size, 3);
});

test('только проект «Совместные задачи» доступен двум участникам, история неизменяема, чужой аккаунт закрыт', async () => {
  const aliceDb = env.authenticatedContext('shared-alice').firestore();
  const bobDb = env.authenticatedContext('shared-bob').firestore();
  const outsiderDb = env.authenticatedContext('shared-outsider').firestore();
  const spaceId = await createSharedSpace(aliceDb, 'shared-alice', 'Совместный проект', 'Алиса');
  const code = await createSharedInvite(aliceDb, spaceId, 'shared-alice');
  await assert.rejects(acceptSharedInvite(aliceDb, code, 'shared-alice', 'Алиса'), /другого пользователя/);
  assert.equal(await acceptSharedInvite(bobDb, code, 'shared-bob', 'Боб'), spaceId);
  await assert.rejects(acceptSharedInvite(outsiderDb, code, 'shared-outsider', 'Третий'), /использовано/);
  const taskId = await createSharedTask(aliceDb, spaceId, 'shared-alice', 'Купить продукты');
  const task = (await getDoc(doc(aliceDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data();
  await updateSharedTask(bobDb, spaceId, 'shared-bob', { id: taskId, ...task }, { done: true, completedAt: new Date().toISOString() }, 'Задача выполнена');
  assert.equal((await getDoc(doc(bobDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data().done, true);
  const completed = (await getDoc(doc(aliceDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data();
  await updateSharedTask(aliceDb, spaceId, 'shared-alice', { id: taskId, ...completed }, { done: false, completedAt: undefined }, 'Снята отметка');
  const reopened = (await getDoc(doc(bobDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data();
  assert.equal(reopened.done, false);
  assert.equal(reopened.completedAt, undefined);
  await assertFails(getDoc(doc(outsiderDb, 'sharedSpaces', spaceId)));
  await assertFails(getDoc(doc(outsiderDb, 'sharedSpaces', spaceId, 'tasks', taskId)));
  const history = await getDocs(collection(aliceDb, 'sharedSpaces', spaceId, 'history'));
  assert.equal(history.size, 3);
  await assertFails(deleteDoc(doc(aliceDb, 'sharedSpaces', spaceId, 'history', history.docs[0].id)));
});


test('оба участника получают одну отметку в реальном времени, личная сфера не передаётся', async () => {
  const ownerId = 'shared-live-owner';
  const guestId = 'shared-live-guest';
  const owner = env.authenticatedContext(ownerId).firestore();
  const guest = env.authenticatedContext(guestId).firestore();
  await assertSucceeds(setDoc(doc(owner, 'players', ownerId), save()));
  await assertFails(getDoc(doc(guest, 'players', ownerId)));
  const id = await createSharedSpace(owner, ownerId, 'Тест совместной сферы', 'Владелец');
  await acceptSharedInvite(guest, await createSharedInvite(owner, id, ownerId), guestId, 'Участник');
  const taskId = await createSharedTask(owner, id, ownerId, 'Тест обмена');
  const path = ['sharedSpaces', id, 'tasks', taskId];
  const before = { id: taskId, ...(await getDoc(doc(owner, ...path))).data() };
  assert.equal(before.sphere, 'together');
  const finishedAt = '2026-12-26T15:00:00.000Z';
  let unsubscribe;
  let timer;
  const seen = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Гость не получил обновление задачи')), 8000);
    unsubscribe = subscribeSharedTasks(guest, id, tasks => {
      const match = tasks.find(task => task.id === taskId && task.done);
      if (match) resolve(match);
    }, reject);
  });
  // Attach the rejection handler immediately even if the send is slower.
  seen.catch(() => {});
  try {
    await updateSharedTask(owner, id, ownerId, before, { done: true, completedAt: finishedAt }, 'Выполнено владельцем');
    assert.equal((await seen).revision, 2);
    await updateSharedTask(guest, id, guestId, before, { done: true, completedAt: '2026-12-26T15:00:01.000Z' }, 'Повтор участником');
    const after = (await getDoc(doc(owner, ...path))).data();
    assert.equal(after.completedAt, finishedAt);
    assert.equal(after.revision, 2);
    const history = await getDocs(collection(guest, 'sharedSpaces', id, 'history'));
    assert.equal(history.size, 2);
    assert.ok(history.docs.every(item => item.data().taskId === taskId));
    await assertFails(getDoc(doc(guest, 'players', ownerId)));
  } finally {
    clearTimeout(timer);
    unsubscribe?.();
  }
});

test('совместные проекты, этапы и размещение задачи доступны ровно участникам пары', async () => {
  const alice = env.authenticatedContext('pair-alice').firestore();
  const bob = env.authenticatedContext('pair-bob').firestore();
  const outsider = env.authenticatedContext('pair-outsider').firestore();
  const anonymous = env.unauthenticatedContext().firestore();
  const id = await createSharedSpace(alice, 'pair-alice', 'Двое');
  await assertFails(createSharedProjectNode(alice, id, 'pair-alice', 'Нужна пара'));
  const invite = await createSharedInvite(alice, id, 'pair-alice');
  await acceptSharedInvite(bob, invite, 'pair-bob', 'Боб');
  const pid = await createSharedProjectNode(alice, id, 'pair-alice', 'Ремонт');
  const sid = await createSharedProjectNode(bob, id, 'pair-bob', 'Проектирование', pid);
  const tid = await createSharedTask(alice, id, 'pair-alice', 'Смета');
  await placeSharedTask(bob, id, 'pair-bob', tid, { projectId: pid, stageId: sid });
  const path = ['sharedSpaces', id];
  assert.equal((await getDoc(doc(alice, ...path, 'taskPlacements', tid))).data().stageId, sid);
  assert.equal((await getDoc(doc(bob, ...path, 'projects', pid))).data().name, 'Ремонт');
  await renameSharedProjectNode(bob, id, 'pair-bob', { id: pid, name: 'Ремонт', revision: 1 }, 'Новый ремонт');
  await assert.rejects(renameSharedProjectNode(alice, id, 'pair-alice', { id: pid, name: 'Ремонт', revision: 1 }, 'Устаревшее'));
  assert.equal((await getDoc(doc(alice, ...path, 'projects', pid))).data().name, 'Новый ремонт');
  await assertFails(placeSharedTask(bob, id, 'pair-bob', 'personal-task-id', { projectId: pid, stageId: sid }));
  const other = await createSharedProjectNode(bob, id, 'pair-bob', 'Другой');
  await assertFails(placeSharedTask(bob, id, 'pair-bob', tid, { projectId: other, stageId: sid }));
  for (const forbidden of [outsider, anonymous]) {
    await assertFails(getDocs(collection(forbidden, ...path, 'projects')));
    await assertFails(getDoc(doc(forbidden, ...path, 'projects', pid, 'stages', sid)));
    await assertFails(getDoc(doc(forbidden, ...path, 'taskPlacements', tid)));
    await assertFails(deleteDoc(doc(forbidden, ...path, 'taskPlacements', tid)));
  }
  await placeSharedTask(alice, id, 'pair-alice', tid, null);
  assert.equal((await getDoc(doc(bob, ...path, 'taskPlacements', tid))).exists(), false);
  assert.equal((await getDoc(doc(bob, ...path, 'tasks', tid))).data().name, 'Смета');
});

test('копия существующего проекта публикуется раз, видна партнёру и отзывается только автором', async () => {
  const author = env.authenticatedContext('copy-author').firestore();
  const partner = env.authenticatedContext('copy-partner').firestore();
  const outsider = env.authenticatedContext('copy-outsider').firestore();
  const id = await createSharedSpace(author, 'copy-author', 'Пара копии');
  const code = await createSharedInvite(author, id, 'copy-author');
  await acceptSharedInvite(partner, code, 'copy-partner', 'Партнёр');
  const source = {
    goals: [
      { id:'private-id', name:'Общий ремонт', sphere:'together', notes:'не отправлять' },
      { id:'second-id', name:'Общая мебель', sphere:'together' },
      { id:'hidden-id', name:'Не показывать', sphere:'health' },
    ],
    quests: [
      { id:'private-task', goalId:'private-id', ownerId:'copy-author', sphere:'together', done:true, name:'Проверить смету', notes:'не отправлять' },
      { id:'private-other-sphere', goalId:'private-id', ownerId:'copy-author', sphere:'health', done:false, name:'Не показывать' },
    ],
  };
  const approved = previewAllSharedProjectCopies(source, 'copy-author');
  assert.deepEqual(approved.map(row => row.name), ['Общий ремонт', 'Общая мебель']);
  await assert.rejects(publishAllSharedProjectCopies(author,id,'copy-author',{...source,goals:source.goals.slice(1)},approved));
  const copies = collection(partner,'sharedSpaces',id,'projectCopies');
  assert.equal((await getDocs(copies)).size, 0);
  const post = () => publishAllSharedProjectCopies(author,id,'copy-author',source,approved);
  const results = await Promise.all([post(),post()]);
  assert.deepEqual(results.sort(), [0,2]);
  const list = await getDocs(copies);
  assert.equal(list.size,2);
  const repair = list.docs.find(row => row.data().name === 'Общий ремонт');
  assert.deepEqual(JSON.parse(repair.data().body), { stages:[], tasks:[{name:'Проверить смету',stage:null,done:true}] });
  assert.doesNotMatch(JSON.stringify(list.docs.map(row => row.data())), /private-id|private-task|не отправлять|Не показывать/i);
  const ref = doc(outsider,'sharedSpaces',id,'projectCopies',list.docs[0].id);
  await assertFails(getDoc(ref));
  await assertFails(withdrawSharedProjectCopy(partner,id,list.docs[0].id));
  await withdrawSharedProjectCopy(author,id,list.docs[0].id);
  assert.equal((await getDocs(copies)).size,1);
});

test('общая корзина: оба участника могут убрать и вернуть задачи друг друга', async () => {
  const ownerId = 'trash-owner';
  const guestId = 'trash-guest';
  const outsiderId = 'trash-outsider';
  const owner = env.authenticatedContext(ownerId).firestore();
  const guest = env.authenticatedContext(guestId).firestore();
  const outsider = env.authenticatedContext(outsiderId).firestore();
  const spaceId = await createSharedSpace(owner, ownerId, 'Тест корзины', 'Владелец');
  await acceptSharedInvite(guest, await createSharedInvite(owner, spaceId, ownerId), guestId, 'Участник');
  for (const [author, authorId, partner, partnerId] of [[owner, ownerId, guest, guestId], [guest, guestId, owner, ownerId]]) {
    const taskId = await createSharedTask(author, spaceId, authorId, 'Общая задача');
    const path = ['sharedSpaces', spaceId, 'tasks', taskId];
    const original = { id: taskId, ...(await getDoc(doc(partner, ...path))).data() };
    await assertFails(updateSharedTask(outsider, spaceId, outsiderId, original, { archived: true }, 'Попытка убрать'));
    await assertSucceeds(updateSharedTask(partner, spaceId, partnerId, original, { archived: true }, 'В корзину'));
    const archived = { id: taskId, ...(await getDoc(doc(author, ...path))).data() };
    assert.equal(archived.archived, true);
    assert.equal(archived.updatedBy, partnerId);
    await assertFails(deleteDoc(doc(partner, ...path)));
    await assertSucceeds(updateSharedTask(author, spaceId, authorId, archived, { archived: false }, 'Восстановлено'));
    const restored = (await getDoc(doc(partner, ...path))).data();
    assert.equal(restored.archived, false);
    assert.equal(restored.name, original.name);
    assert.equal(restored.revision, original.revision + 2);
  }
});

test('оба участника видят все перенесённые проекты и получают изменения задач без перезагрузки', async () => {
  const a = env.authenticatedContext('first').firestore();
  const b = env.authenticatedContext('second').firestore();
  const id = await createSharedSpace(a, 'first', 'Ремонт', 'Автор');
  await acceptSharedInvite(b, await createSharedInvite(a, id, 'first'), 'second', 'Партнёр');
  const source = {
    goals: [{id:'one',name:'Ремонт',sphere:'together', stages:[{id:'s',name:'Старт'}]},
      {id:'two',name:'Мебель',sphere:'together'}, {id:'private',name:'Личное',sphere:'health'}],
    quests: Array.from({length:6}, (_, i) => ({id:'t'+i,goalId:'one',stageId:i ? 's' : undefined,
      ownerId:'first',sphere:'together',name:'Работа '+i,done:false,notes:'Личное'})),
  };
  const approved = previewAllSharedProjectCopies(source, 'first');
  const list = (db, path) => getDocs(collection(db, 'sharedSpaces', id, path));
  await publishAllSharedProjectCopies(a,id,'first',source,approved);
  const copies = (await list(a,'projectCopies')).docs.map(d => ({...d.data(),id:d.id,...JSON.parse(d.data().body)}));
  await assert.rejects(activateSharedProjects(b,id,'second',copies));
  // Simulate a disconnect after creating the empty project, before linking stages.
  const empty = copies.find(row => row.name === 'Мебель');
  await setDoc(doc(a,'sharedSpaces',id,'projects','live_'+empty.id), {
    name:empty.name, revision:1, createdBy:'first',updatedBy:'first',createdAt:serverTimestamp(),updatedAt:serverTimestamp(),
  });
  await assert.rejects(withdrawSharedProjectCopy(a,id,empty.id), /Перенос уже начат/);
  await activateSharedProjects(a,id,'first',copies);
  await shareProjectsForEditing(a,id,'first',source,approved);
  assert.equal((await list(b,'projectCopies')).size,0);
  const projects = await list(b,'projects');
  assert.equal(projects.size,2);
  const later = {...source,goals:[...source.goals,{id:'new',name:'Новый проект',sphere:'together'}]};
  await syncSharedSphere(a,id,'first',later,() => false);
  await syncSharedSphere(a,id,'first',later,() => false);
  assert.deepEqual((await list(b,'projects')).docs.map(row => row.data().name).sort(),['Мебель','Новый проект','Ремонт']);
  const project = projects.docs.find(d => d.data().name === 'Ремонт');
  assert.equal((await list(b,'projects/'+project.id+'/stages')).size,1);
  const placements = await list(b,'taskPlacements');
  assert.equal(placements.size,6);
  assert.equal(placements.docs.filter(d => d.data().stageId === null).length,1);
  const tasks = await list(b,'tasks');
  assert.equal(tasks.size,6);
  assert.ok(tasks.docs.every(d => !d.data().notes));
  const taskId = tasks.docs[0].id;
  for (const [writer, reader, uid, done] of [[b,a,'second',true],[a,b,'first',false]]) {
    const current = await getDoc(doc(writer,'sharedSpaces',id,'tasks',taskId));
    let stop, timer;
    const received = new Promise((resolve,reject) => {
      timer = setTimeout(() => reject(new Error('Нет события обновления')),8000);
      stop = subscribeSharedTasks(reader,id,rows => {
        if (rows.some(t => t.id === taskId && t.done === done && t.revision === current.data().revision + 1)) resolve();
      },reject);
    });
    try {
      await Promise.all([received,updateSharedTask(writer,id,uid,{id:taskId,...current.data()},{done},'Обновление')]);
    } finally { stop(); clearTimeout(timer); }
  }
});
