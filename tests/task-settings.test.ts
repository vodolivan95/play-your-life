import assert from 'node:assert/strict';
import test from 'node:test';
import { dueFor, duePreset, taskContribution, updateTaskSettings } from '../src/taskSettings.ts';
import type { GameState, Quest } from '../src/game.ts';
import { backlog } from '../src/calendarTools.ts';
import { initialState } from '../src/game.ts';

const quest = (over: Partial<Quest>): Quest => ({
  id: 'q1', name: 'Пробежка', sphere: 'sport', xp: 20, done: false, difficulty: 'Medium',
  sourceType: 'USER_CREATED', goalId: 'g1', stageId: 's1', ...over,
});
const state = (quests: Quest[]) => ({
  quests, events: [],
  goals: [{ id: 'g1', name: 'Марафон', sphere: 'sport', stages: [{ id: 's1', name: 'База' }, { id: 's2', name: 'Темп' }] }],
}) as unknown as GameState;

test('срок: быстрые варианты и распознавание', () => {
  assert.equal(dueFor('today', '2026-10-18'), '2026-10-18');
  assert.equal(dueFor('tomorrow', '2026-10-18'), '2026-10-19');
  assert.equal(dueFor('week', '2026-10-14'), '2026-10-18');
  assert.equal(dueFor('none', '2026-10-18'), null);
  assert.equal(duePreset('2026-10-19', '2026-10-18'), 'tomorrow');
  assert.equal(duePreset('2026-12-01', '2026-10-18'), 'date');
  assert.equal(duePreset(undefined, '2026-10-18'), 'none');
});
test('настройки: сложность меняет XP, этап и срок сохраняются', () => {
  const next = updateTaskSettings(state([quest({})]), 'q1', { difficulty: 'Hard', stageId: 's2', dueAt: '2026-11-02', name: ' Бег ' });
  const q = next.quests[0];
  assert.equal(q.xp, 40);
  assert.equal(q.stageId, 's2');
  assert.equal(q.dueAt, '2026-11-02');
  assert.equal(q.name, 'Бег');
  assert.equal(updateTaskSettings(next, 'q1', { dueAt: null }).quests[0].dueAt, undefined);
});
test('настройки: срок с временем («YYYY-MM-DDTЧЧ:ММ» из поля времени) нормализуется в ISO с UTC', () => {
  const withTime = updateTaskSettings(state([quest({})]), 'q1', { dueAt: '2026-11-02T14:30' }).quests[0];
  assert.equal(withTime.dueAt, new Date('2026-11-02T14:30').toISOString());
  // Секунды в срезе — тоже допустимый формат (его может прислать withTime() из TaskWindow).
  const withSeconds = updateTaskSettings(state([quest({})]), 'q1', { dueAt: '2026-11-02T14:30:00' }).quests[0];
  assert.equal(withSeconds.dueAt, new Date('2026-11-02T14:30:00').toISOString());
  // Срок без времени остаётся обычной датой, а не ISO-строкой.
  const bare = updateTaskSettings(state([quest({})]), 'q1', { dueAt: '2026-11-02' }).quests[0];
  assert.equal(bare.dueAt, '2026-11-02');
  // Срок со временем раньше начала — отказ, как и для обычной даты.
  assert.throws(() => updateTaskSettings(
    state([quest({ startsAt: '2026-11-02T18:00:00.000Z' })]), 'q1', { dueAt: '2026-11-02T14:30' },
  ), /раньше начала/);
});
test('настройки: интервал выполнения — начало («С») рядом со сроком («До»)', () => {
  // Начало задаётся так же, как срок, и нормализуется в тот же формат.
  const withStart = updateTaskSettings(
    state([quest({ dueAt: '2026-11-02T17:00:00.000Z' })]), 'q1', { startsAt: '2026-11-02T09:00' },
  ).quests[0];
  assert.equal(withStart.startsAt, new Date('2026-11-02T09:00').toISOString());
  assert.equal(withStart.dueAt, '2026-11-02T17:00:00.000Z');
  // Начало позже срока — отказ.
  assert.throws(() => updateTaskSettings(
    state([quest({ dueAt: '2026-11-02T09:00:00.000Z' })]), 'q1', { startsAt: '2026-11-02T17:00' },
  ), /позже срока/);
  // Очистка начала (пустое поле времени «С») убирает его совсем, а не оставляет пустую строку.
  assert.equal(
    updateTaskSettings(state([quest({ startsAt: '2026-11-02T09:00:00.000Z', dueAt: '2026-11-02T17:00:00.000Z' })]), 'q1', { startsAt: null }).quests[0].startsAt,
    undefined,
  );
  // Неверный формат — отказ, как и у срока.
  assert.throws(() => updateTaskSettings(state([quest({})]), 'q1', { startsAt: '02.11' }));
});
test('настройки: одновременный перенос начала и конца проверяет новый интервал', () => {
  const s = state([quest({ startsAt: '2026-11-02T15:00', dueAt: '2026-11-02T16:00' })]);
  const moved = updateTaskSettings(s, 'q1', { startsAt: '2026-11-02T09:00', dueAt: '2026-11-02T10:00' });
  assert.equal(moved.quests[0].startsAt, new Date('2026-11-02T09:00').toISOString());
  assert.equal(moved.quests[0].dueAt, new Date('2026-11-02T10:00').toISOString());
  const cleared = updateTaskSettings(s, 'q1', { startsAt: null, dueAt: '2026-11-02T10:00' });
  assert.equal(cleared.quests[0].startsAt, undefined);
  assert.throws(() => updateTaskSettings(s, 'q1', { startsAt: '2026-11-02T11:00', dueAt: '2026-11-02T10:00' }));
  assert.equal(s.quests[0].dueAt, '2026-11-02T16:00');
  // Старая некорректная пара дат не блокирует несвязанное редактирование названия.
  const legacy = state([quest({ startsAt: '2026-11-02T16:00', dueAt: '2026-11-02T15:00' })]);
  assert.equal(updateTaskSettings(legacy, 'q1', { name: 'Исправить план' }).quests[0].name, 'Исправить план');
});
test('настройки: отказы', () => {
  const s = state([quest({}), quest({ id: 'q2', done: true }), quest({ id: 'q3', sourceType: 'SYSTEM' }), quest({ id: 'q4', goalId: undefined, stageId: undefined })]);
  assert.throws(() => updateTaskSettings(s, 'q2', { name: 'x' }));
  assert.throws(() => updateTaskSettings(s, 'q3', { difficulty: 'Hard' }));
  assert.throws(() => updateTaskSettings(s, 'q1', { stageId: 'нет' }));
  assert.throws(() => updateTaskSettings(s, 'q1', { dueAt: '31.12' }));
  // Одиночные задачи тоже можно отключать от TickTick.
  assert.equal(updateTaskSettings(s, 'q4', { sync: false }).quests.find((q) => q.id === 'q4')?.tickTickSync, false);
});
test('перенос в календаре: сдвигает срок (и начало) на N дней, время суток сохраняется', () => {
  const s = state([quest({ dueAt: '2026-10-20T15:30:00.000Z', startsAt: '2026-10-20T13:00:00.000Z' })]);
  const moved = updateTaskSettings(s, 'q1', { shiftDays: 2 }).quests[0];
  assert.equal(moved.dueAt, '2026-10-22T15:30:00.000Z');
  assert.equal(moved.startsAt, '2026-10-22T13:00:00.000Z');
  // Дата без времени (как у «Срок» без выбора часа) сдвигается так же просто.
  const plain = updateTaskSettings(state([quest({ dueAt: '2026-10-20' })]), 'q1', { shiftDays: -5 }).quests[0];
  assert.equal(plain.dueAt, '2026-10-15');
});
test('перенос в календаре: связанную с TickTick задачу (плановую дату) тоже можно перетащить — уйдёт туда при обмене', () => {
  const s = state([quest({ dueAt: '2026-10-20', tickTickSharedAt: '2026-10-19T00:00:00.000Z' })]);
  const moved = updateTaskSettings(s, 'q1', { shiftDays: 1 }).quests[0];
  assert.equal(moved.dueAt, '2026-10-21');
});
test('перенос в календаре: без срока или без смещения — отказ', () => {
  assert.throws(() => updateTaskSettings(state([quest({})]), 'q1', { shiftDays: 1 }));
  assert.throws(() => updateTaskSettings(state([quest({ dueAt: '2026-10-20' })]), 'q1', { shiftDays: 0 }));
});
test('вклад: доля в цели и синхронизация', () => {
  const s = state([quest({}), quest({ id: 'q5' })]);
  const c = taskContribution(s, s.quests[0]);
  assert.equal(c.goalShare, 50);
  assert.equal(c.xp, 20);
  const off = updateTaskSettings(s, 'q1', { sync: false }).quests[0];
  assert.equal(off.tickTickSync, false);
  assert.equal(updateTaskSettings(updateTaskSettings(s, 'q1', { sync: false }), 'q1', { sync: true }).quests[0].tickTickSync, undefined);
});

import { nextRepeatDay, completeQuest } from '../src/game.ts';
import { newAccountGame } from '../src/accountGame.ts';
import { validateState } from '../src/stateValidation.ts';

test('повтор: следующая дата и новая задача после выполнения', () => {
  assert.equal(nextRepeatDay('2026-10-16', 'weekdays', '2026-10-15'), '2026-10-19');
  assert.equal(nextRepeatDay('2026-10-01', 'daily', '2026-10-18'), '2026-10-19');
  assert.equal(nextRepeatDay('2026-01-31', 'monthly', '2026-01-01').slice(0, 7), '2026-03');
  const s = newAccountGame('И');
  s.quests = [{ id: 'r1', name: 'Зарядка', sphere: 'health', xp: 20, done: false, difficulty: 'Medium', dueAt: '2026-10-18', repeat: 'daily', subtasks: [{ id: 'a', title: 'Шаг', done: true }] }];
  const next = completeQuest(s, 'r1');
  assert.equal(next.quests.length, 2);
  const copy = next.quests[1];
  assert.equal(copy.done, false);
  assert.equal(copy.repeat, 'daily');
  assert.equal(copy.subtasks?.[0].done, false);
  assert.ok(copy.dueAt && copy.dueAt > '2026-10-18');
});
test('повтор и подзадачи проходят проверку сохранения', () => {
  const s = newAccountGame('И');
  s.quests = [{ id: 'r2', name: 'Чтение', sphere: 'health', xp: 20, done: false, difficulty: 'Medium', repeat: 'weekly', subtasks: [{ id: 'a', title: 'Глава', done: false }] }];
  assert.doesNotThrow(() => validateState(JSON.parse(JSON.stringify(s))));
  const bad = JSON.parse(JSON.stringify(s));
  bad.quests[0].repeat = 'hourly';
  assert.throws(() => validateState(bad));
});
import { migrateState, difficulties } from '../src/game.ts';
test('очки сложности: новые значения и переход старых сохранений', () => {
  assert.deepEqual(Object.values(difficulties), [5, 10, 20, 40, 80]);
  const s = newAccountGame('И');
  s.quests = [{ id: 'o', name: 'Старая', sphere: 'sport', xp: 35, done: false, difficulty: 'Hard', sourceType: 'USER_CREATED', ownerId: 'u', rewardCoins: 0 }];
  assert.doesNotThrow(() => validateState(JSON.parse(JSON.stringify(s))));
  assert.equal(migrateState(s).quests[0].xp, 40);
  s.quests[0].xp = 41;
  assert.throws(() => validateState(JSON.parse(JSON.stringify(s))));
});

test('сложность старой задачи без sourceType выбирается без начисления XP', () => {
  const before = { ...initialState(), ...state([quest({ sourceType: undefined })]) };
  const next = updateTaskSettings(before, 'q1', { difficulty: 'Very Hard' });
  assert.equal(next.quests[0].difficulty, 'Very Hard');
  assert.equal(next.quests[0].xp, 80);
  assert.equal(next.quests[0].sourceType, undefined);
  assert.deepEqual(next.spheres, before.spheres);
  assert.ok(next.events.every(event => event.xp === 0));
  assert.equal(before.quests[0].difficulty, 'Medium');
});
test('сложность остаётся зафиксированной после прогресса, награды и выполнения', () => {
  for (const over of [{ rewardLocked: true }, { currentValue: 1 }, { done: true }, { sourceType: 'SYSTEM' as const }]) {
    const before = state([quest({ sourceType: undefined, ...over })]);
    assert.throws(() => updateTaskSettings(before, 'q1', { difficulty: 'Hard' }));
    assert.equal(before.quests[0].difficulty, 'Medium');
  }
});


test('перенос даты и этапа сохраняет один ID и связь с TickTick', () => {
  const task = quest({ dueAt: '2026-10-20', tickTickTaskId: 'remote-series-1' });
  const distinct = quest({ id: 'q2', dueAt: '2026-10-20', tickTickTaskId: 'remote-series-2' });
  const moved = updateTaskSettings(state([task, distinct]), task.id, { shiftDays: 2, stageId: 's2' }).quests;
  assert.deepEqual(moved.map(item => [item.id, item.tickTickTaskId, item.stageId, item.dueAt]), [
    ['q1', 'remote-series-1', 's2', '2026-10-22'],
    ['q2', 'remote-series-2', 's1', '2026-10-20'],
  ]);
});


test('новый дедлайн снимает просрочку без переноса расписания или создания задачи', () => {
  const lateOnly = quest({ deadlineAt:'2026-03-28' });
  const planned = quest({ id:'q2', deadlineAt:'2026-03-28', dueAt:'2026-03-31' });
  const today = '2026-03-29';
  const original = state([lateOnly, planned]);
  assert.deepEqual(backlog(original.quests, today, true, '').map(q => q.id), ['q1','q2']);
  const edited = updateTaskSettings(updateTaskSettings(original, 'q1', {deadlineAt:'2026-03-30'}), 'q2', {deadlineAt:'2026-03-30'});
  assert.deepEqual(backlog(edited.quests, today, true, ''), []);
  assert.deepEqual(backlog(edited.quests, today, false, '').map(q => q.id), ['q1']);
  assert.deepEqual(edited.quests.map(q => [q.id, q.dueAt]), [['q1', undefined], ['q2','2026-03-31']]);
});
