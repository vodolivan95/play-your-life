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
import { acceptSharedInvite, createSharedInvite, createSharedSpace, createSharedTask, updateSharedTask } from '../src/sharedTasks.ts';
import { actualMinutes, moveCount, planningSettings } from '../src/planningData.ts';
const env = await initializeTestEnvironment({
  projectId: "demo-play-your-life",
  firestore: { rules: readFileSync("firestore.rules", "utf8") },
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());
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
  const { importIncomingTasks } = await import('../src/ticktickInbox.ts');
  const { newConnection } = await import('../src/ticktick.ts');
  const connection = newConnection('https://bridge.example');
  const incoming = [1, 2, 3].map(i => ({
    remote: { id: 'history-' + i, projectId: 'list', title: 'История ' + i,
      status: 2, createdTime: '2026-10-01T10:00:00+0300', completedTime: '2026-10-02T12:00:00+0300' },
    projectId: 'list', sphere: 'health', sphereAssigned: true,
  }));
  const restored = importIncomingTasks(initial.state, connection, incoming, uid);
  assert.equal(restored.imported, 3);
  const written = await site.save(restored.state, initial.revision);
  assert.ok(written);
  const actual = await phone.load(true);
  assert.equal(actual.state.quests.filter(q => q.tickTickHistoryImported && q.done).length, 3);
  assert.equal(actual.state.coins, initial.state.coins);
  assert.equal(actual.state.xp, initial.state.xp);
  assert.equal(actual.state.completed, initial.state.completed);
  assert.deepEqual(actual.state.coinTransactions ?? [], initial.state.coinTransactions ?? []);
  const stored = (await getDoc(doc(env.authenticatedContext(uid).firestore(), 'players', uid))).data();
  assert.ok(actual.state.quests.every(q => stored.economyRecords['quest:' + q.id].completed));
  assert.equal(importIncomingTasks(actual.state, restored.connection, incoming, uid).imported, 0);
});

test('только проект «Совместные задачи» доступен двум участникам, история неизменяема, чужой аккаунт закрыт', async () => {
  const aliceDb = env.authenticatedContext('shared-alice').firestore();
  const bobDb = env.authenticatedContext('shared-bob').firestore();
  const outsiderDb = env.authenticatedContext('shared-outsider').firestore();
  const spaceId = await createSharedSpace(aliceDb, 'shared-alice', 'Совместный проект', 'Алиса');
  const code = await createSharedInvite(aliceDb, spaceId, 'shared-alice');
  assert.equal(await acceptSharedInvite(bobDb, code, 'shared-bob', 'Боб'), spaceId);
  const taskId = await createSharedTask(aliceDb, spaceId, 'shared-alice', 'Купить продукты');
  const task = (await getDoc(doc(aliceDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data();
  await updateSharedTask(bobDb, spaceId, 'shared-bob', { id: taskId, ...task }, { done: true, completedAt: new Date().toISOString() }, 'Задача выполнена');
  assert.equal((await getDoc(doc(bobDb, 'sharedSpaces', spaceId, 'tasks', taskId))).data().done, true);
  await assertFails(getDoc(doc(outsiderDb, 'sharedSpaces', spaceId)));
  await assertFails(getDoc(doc(outsiderDb, 'sharedSpaces', spaceId, 'tasks', taskId)));
  const history = await getDocs(collection(aliceDb, 'sharedSpaces', spaceId, 'history'));
  assert.equal(history.size, 2);
  await assertFails(deleteDoc(doc(aliceDb, 'sharedSpaces', spaceId, 'history', history.docs[0].id)));
});

test("теневой append-only hint изолирован: старый драйвер не видит его и остаётся единственным источником снимка", async () => {
  const disposable = readFileSync("firestore.rules", "utf8").replace(
    "match /players/{userId} {",
    `match /players/{userId} {
      match /taskShadow/{id} {
        allow get: if request.auth != null && request.auth.uid == userId;
        allow create: if request.auth != null && request.auth.uid == userId
          && request.resource.data.keys().hasOnly(['from','to','operationId','count'])
          && request.resource.data.keys().hasAll(['from','to','operationId','count'])
          && request.resource.data.operationId == id
          && request.resource.data.from is int && request.resource.data.from >= 1
          && request.resource.data.to is int && request.resource.data.to == request.resource.data.from + 1
          && request.resource.data.count is int && request.resource.data.count >= 0 && request.resource.data.count <= 50
          && get(/databases/$(database)/documents/players/$(userId)).data.revision == request.resource.data.to;
        allow list, update, delete: if false;
      }`,
  );
  // Emulator-only rules; the checked-in/deployed rules above do not acquire a new collection.
  const exp = await initializeTestEnvironment({ projectId:"demo-play-your-life-shadow", firestore:{rules:disposable} });
  try {
    await exp.clearFirestore();
    const db = exp.authenticatedContext("alice").firestore(), other = exp.authenticatedContext("bob").firestore(),
      own = doc(db,"players","alice");
    const legacy = firebaseSave(db,"alice");
    const game = saveCustomQuest(newAccountGame("Алиса"),
      {name:"Первая версия",sphere:"health",difficulty:"Medium",rewardCoins:0},"alice");
    const start = await legacy.create(game);
    const next = await legacy.save({...start.state, quests:start.state.quests.map(q => ({...q, name:"Вторая версия"}))},start.revision);
    assert.ok(next);
    const ref = doc(db,"players","alice","taskShadow","s2"),
      hint = {from:next.revision-1,to:next.revision,operationId:"s2",count:0};
    await assertSucceeds(setDoc(ref,hint));
    await assertSucceeds(getDoc(ref));
    await assertFails(setDoc(ref,hint)); // retry obtains existing exact row; no second side effect
    await assertFails(updateDoc(ref,{count:2}));
    await assertFails(deleteDoc(ref));
    await assertFails(getDoc(doc(other,"players","alice","taskShadow","s2")));
    await assertFails(setDoc(doc(other,"players","alice","taskShadow","foreign"),{...hint,operationId:"foreign"}));
    await assertFails(setDoc(doc(db,"players","alice","taskShadow","bad"),{...hint,operationId:"bad",notes:"not allowed"}));
    await assertFails(updateDoc(own,{taskShadowCursor:"unexpected",revision:next.revision+1,updatedAt:serverTimestamp()}));
    const after = await legacy.save({...next.state,quests:next.state.quests.map(q => ({...q,name:"Третья версия"}))},next.revision);
    assert.ok(after);
    assert.equal(after.revision,next.revision+1);
    const readBack = await legacy.load(true);
    assert.equal(readBack.revision,after.revision);
    assert.equal(readBack.state.quests[0].name,"Третья версия");
    assert.deepEqual((await getDoc(ref)).data(),hint);
    await assertFails(setDoc(doc(db,"players","alice","taskShadow","stale"),{...hint,operationId:"stale"}));
    // With no new hint after the old-client write, the full snapshot is still required.
    assert.equal(hint.to < after.revision,true);
  } finally { await exp.cleanup(); }
});
