import { blankPlan, freshBook, savePlan } from '../src/financeBook.ts';
import { mergeStates } from '../src/stateMerge.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState, migrateState, completeQuest, removeQuest, reopenQuest } from '../src/game.ts';
import { saveGoal, saveStage, saveTask, deleteGoal } from '../src/planning.ts';
import { validateState } from '../src/stateValidation.ts';
import { restoreBackup } from '../src/backup.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';

// Главное требование: любое состояние, которое создаёт приложение, должно проходить проверку и переживать сохранение и загрузку.
function personal() {
  const s = initialState();
  s.profile = { ...s.profile, mode: 'personal', onboardingComplete: true };
  s.goals = [];
  s.quests = [];
  s.mainGoalId = null;
  return s;
}
function roundtrip(state: ReturnType<typeof initialState>) {
  validateState(state);
  const restored = restoreBackup(JSON.stringify(state));
  return migrateState(JSON.parse(JSON.stringify(restored)));
}
test('переоткрытая задача сохраняет квитанцию награды, а квитанция без даты отклоняется', () => {
  let s = saveTask(personal(), {
    id: 'reopened', name: 'Задача', sphere: 'health', difficulty: 'Medium',
    sourceType: 'USER_CREATED', ownerId: 'u1', rewardCoins: 0,
  });
  s = completeQuest(s, 'reopened');
  s = reopenQuest(s, 'reopened');
  const restored = roundtrip(s);
  assert.equal(restored.quests[0].done, false);
  assert.equal(restored.quests[0].rewardClaimed, true);
  assert.equal(restored.quests[0].rewardClaimedAt, s.quests[0].rewardClaimedAt);
  assert.equal(restored.quests[0].completedAt, undefined);
  delete s.quests[0].rewardClaimedAt;
  assert.throws(() => validateState(s));
});
test('цели «Вылечить зубы» и «Бросить курить» с этапами и задачами переживают сохранение и загрузку', () => {
  let s = personal();
  s = saveGoal(s, { name: 'Вылечить зубы', sphere: 'health', target: 100, reward: 100, progressMode: 'tasks' });
  s = saveGoal(s, { name: 'Бросить курить', sphere: 'health', target: 100, reward: 100, progressMode: 'tasks' });
  const teeth = s.goals.find((g) => g.name === 'Вылечить зубы')!;
  s = saveStage(s, teeth.id, { name: 'Лечение', status: 'active' });
  const stage = s.goals.find((g) => g.id === teeth.id)!.stages!.at(-1)!;
  s = saveTask(s, { id: 't1', name: 'Запись к врачу', sphere: 'health', difficulty: 'Medium', goalId: teeth.id, stageId: stage.id, dueAt: '2026-11-05T09:00:00.000Z' });
  s = saveTask(s, { id: 't2', name: 'Одиночная', sphere: 'health', difficulty: 'Hard', sourceType: 'USER_CREATED', ownerId: 'u1', rewardCoins: 0 });
  s = updateTaskSettings(s, 't2', { pinned: true });
  const back = roundtrip(s);
  assert.deepEqual(back.goals.map((g) => g.name).sort(), ['Бросить курить', 'Вылечить зубы']);
  assert.equal(back.quests.length, 2);
  // Выполнение и удаление задач не удаляют цель.
  let next = completeQuest(back, 't1');
  next = removeQuest(next, 't2');
  assert.equal(roundtrip(next).goals.length, 2);
});
test('удаление цели возможно только явным действием', () => {
  let s = personal();
  s = saveGoal(s, { name: 'Бросить курить', sphere: 'health', target: 100, reward: 100, progressMode: 'tasks' });
  const id = s.goals[0].id;
  assert.equal(s.goals.length, 1);
  assert.equal(deleteGoal(s, id).goals.length, 0);
});

test('одиночная задача из входящих проходит проверку и сохраняется', () => {
  const s = personal();
  const saved = saveTask(s, { id:'a1', name:'Задача', sphere:'health', difficulty:'Medium', tickTickTaskId:'previous', dueAt:'2027-01-02', sourceType:'USER_CREATED', ownerId:'u1', rewardCoins:0 });
  const back = roundtrip(saved);
  assert.equal(back.quests.length, 1);
  assert.equal(back.quests[0].id, 'a1');
  assert.equal(back.quests[0].dueAt, '2027-01-02');
});
test('сохранение 0.34–0.36.1 с битой одиночной задачей чинится при загрузке, цели остаются', () => {
  let s = personal();
  s = saveGoal(s, { name: 'Бросить курить', sphere: 'health', target: 100, reward: 100, progressMode: 'tasks' });
  s = saveTask(s, { id: 'old', name: 'Старая', sphere: 'health', difficulty: 'Medium', sourceType: 'USER_CREATED' });
  assert.throws(() => validateState(JSON.parse(JSON.stringify(s))));
  const back = restoreBackup(JSON.stringify(s));
  assert.equal(back.goals.length, 1);
  assert.equal(back.quests.length, 1);
});
test('реальное облачное сохранение до «Психологии» (версия < 0.53.0) загружается, а не отклоняется валидацией', () => {
  // Воспроизводит настоящий баг на живом аккаунте: validateState() требовала запись
  // по КАЖДОЙ из 10 сфер (включая новую «psychology») и в state.spheres, и в
  // monthlyTracking.scores — любое старое сохранение, сделанное до появления
  // десятой сферы (0.53.0), не могло пройти проверку и откатывалось в экран
  // «Не удалось связаться с облаком», хотя сама сеть и Firestore работали. migrateState()
  // умел дополнять недостающие сферы, но до этого не добирался — validateState() кидала
  // исключение раньше, а accountPersistence.ts молча превращал его в этот экран.
  const s = personal();
  const raw = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  delete (raw.spheres as Record<string, unknown>).psychology;
  delete ((raw.monthlyTracking as { scores: Record<string, unknown> }).scores).psychology;
  assert.doesNotThrow(() => validateState(JSON.parse(JSON.stringify(raw))));
  const restored = restoreBackup(JSON.stringify(raw));
  assert.deepEqual(restored.spheres.psychology, { xp: 0, score: 0, highScore: 0, previousScore: 0 });
  assert.equal(restored.monthlyTracking?.scores.psychology, 0);
});

test('Профиль финансов выдерживает резервное копирование и одновременные правки на двух устройствах', () => {
  const base = personal();
  assert.equal(roundtrip(base).financeBook, undefined);
  const a = { ...blankPlan('2026-01', 'groceries'), limit: 500, parts: [{ name: 'Фрукты', cents: 100 }] };
  const b = { ...blankPlan('2026-01-20'), limit: 150 };
  const local = { ...base, financeBook: savePlan(freshBook(), a) };
  const remote = { ...base, financeBook: savePlan(freshBook(), b) };
  const merged = roundtrip(mergeStates(base, local, remote));
  assert.deepEqual(merged.financeBook?.plans.find(x => x.category === 'groceries'), a);
  assert.deepEqual(merged.financeBook?.plans.find(x => x.period === '2026-01-20'), b);
  const revised = { ...a, limit: 320, parts: [{ name: 'Хлеб', cents: 300 }] };
  const other = { ...a, limit: 140, parts: [{ name: 'Молоко', cents: 140 }] };
  const left = { ...base, financeBook: savePlan(local.financeBook, revised) };
  const right = { ...base, financeBook: savePlan(local.financeBook, other) };
  assert.deepEqual(roundtrip(mergeStates(local, left, right)).financeBook?.plans, [revised]);
  assert.throws(() => validateState({ ...local, financeBook: { ...local.financeBook, plans: [a, a] } }));
});
