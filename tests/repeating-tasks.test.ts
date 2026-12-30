import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays } from '../src/tasksCalendar.ts';
import { completeQuest, dateKey } from '../src/game.ts';
import { newAccountGame } from '../src/accountGame.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';

test('перенос отдельного экземпляра не сдвигает следующую дату повторяющейся серии', () => {
  const today = dateKey();
  const state = newAccountGame('Иван');
  state.quests = [{
    id: 'repeat-root',
    name: 'Зарядка',
    sphere: 'health',
    xp: 20,
    done: false,
    difficulty: 'Medium',
    dueAt: addDays(today, 1),
    repeat: 'daily',
  }];

  const first = completeQuest(state, 'repeat-root');
  const occurrence = first.quests.find((task) => task.id !== 'repeat-root');
  assert.ok(occurrence);
  assert.equal(occurrence.repeatSeriesId, 'repeat-root');
  assert.equal(occurrence.repeatIndex, 1);
  assert.equal(occurrence.repeatScheduledDueAt, occurrence.dueAt);

  const movedDay = addDays(today, 5);
  const moved = updateTaskSettings(first, occurrence.id, { dueAt: movedDay });
  const movedOccurrence = moved.quests.find((task) => task.id === occurrence.id);
  assert.ok(movedOccurrence);
  assert.equal(movedOccurrence.dueAt, movedDay);
  assert.equal(movedOccurrence.repeatOverride, true);
  assert.equal(movedOccurrence.repeatScheduledDueAt, occurrence.repeatScheduledDueAt);

  const afterCompletion = completeQuest(moved, occurrence.id);
  const next = afterCompletion.quests.find((task) => task.repeatParentId === occurrence.id);
  assert.ok(next);
  assert.equal(next.dueAt, addDays(occurrence.repeatScheduledDueAt!, 1));
  assert.notEqual(next.dueAt, addDays(movedDay, 1));
  assert.equal(next.repeatSeriesId, 'repeat-root');
  assert.equal(next.repeatIndex, 2);
});

test('выключение повтора очищает служебные поля серии', () => {
  const state = newAccountGame('Иван');
  state.quests = [{
    id: 'repeat-root',
    name: 'Чтение',
    sphere: 'health',
    xp: 20,
    done: false,
    difficulty: 'Medium',
    dueAt: '2026-01-01',
    repeat: 'daily',
    repeatSeriesId: 'repeat-root',
    repeatIndex: 2,
    repeatScheduledDueAt: '2026-01-02',
    repeatOverride: true,
  }];
  const next = updateTaskSettings(state, 'repeat-root', { repeat: null });
  const task = next.quests[0];
  assert.equal(task.repeat, undefined);
  assert.equal(task.repeatSeriesId, undefined);
  assert.equal(task.repeatScheduledDueAt, undefined);
  assert.equal(task.repeatOverride, undefined);
});
