import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { pendingAccountRecords, resolveAccountFields, differingAccountFields, withPendingRecord } from '../src/accountDiff.ts';
import { adjustHabitValue, completeHabit, habitDay, habitRecordedValue, saveHabit, setHabitPause } from '../src/personalQuests.ts';
import { addDays, doneDays, isScheduled, liveStreak } from '../src/habitsView.ts';
import { saveTask } from '../src/planning.ts';

test('частичная отметка, отмена и повторная отметка привычки сохраняют единственную награду', () => {
  const owner = 'local';
  let state = saveHabit(newAccountGame('Проверка'), { title: 'Вода', sphere: 'health', iconId: 'water', unit: 'стакан', targetValue: 2, weekdays: [0, 1, 2, 3, 4, 5, 6], rewardCoins: 2 }, owner);
  const now = new Date();
  const id = state.habits![0].id;
  const day = habitDay(state.habits![0], now);
  state = adjustHabitValue(state, id, owner, 1, now);
  assert.equal(habitRecordedValue(state.habits![0], day, state.habitCompletions ?? []), 1);
  assert.equal(state.xp, 0);
  state = adjustHabitValue(state, id, owner, 1, now);
  assert.equal(state.xp, 5);
  assert.equal(state.coins, 2);
  state = adjustHabitValue(state, id, owner, -2, now);
  assert.equal(doneDays(state.habits![0], state.habitCompletions ?? []).has(day), false);
  state = completeHabit(state, id, owner, now);
  assert.equal(doneDays(state.habits![0], state.habitCompletions ?? []).has(day), true);
  assert.equal(state.habitCompletions!.length, 1);
  assert.equal(state.coins, 2);
  const tomorrow = new Date(now.getTime() + 86400000);
  state = setHabitPause(state, id, owner, addDays(day, 2), tomorrow);
  assert.equal(isScheduled(state.habits![0], addDays(day, 1)), false);
  assert.equal(liveStreak(state.habits![0], new Set([day]), addDays(day, 3)), 1);
});

test('очередь выбирает конкретную запись и разрешает отдельное поле конфликта', () => {
  const initial = newAccountGame('Саша');
  const local = saveTask(saveTask(initial, { id: 'one', name: 'Первая', sphere: 'health', difficulty: 'Simple' }), { id: 'two', name: 'Вторая', sphere: 'health', difficulty: 'Simple' });
  const record = pendingAccountRecords(local, initial).find(item => item.id === 'one')!;
  const selected = withPendingRecord(initial, local, record);
  assert.deepEqual(selected.quests.map(task => task.id), ['one']);
  const cloud = { ...local, profile: { ...local.profile, name: 'Александр' }, quests: local.quests.map(task => task.id === 'one' ? { ...task, name: 'Из облака', notes: 'Облачный текст' } : task) };
  const name = differingAccountFields(local, cloud).find(field => field.path[0] === 'quests' && field.path.at(-1) === 'name')!;
  const merged = resolveAccountFields(local, cloud, new Set([name.id]));
  assert.equal(merged.quests[0].name, 'Из облака');
  assert.equal(merged.quests[0].notes, undefined);
  assert.equal(merged.profile.name, local.profile.name);
});
