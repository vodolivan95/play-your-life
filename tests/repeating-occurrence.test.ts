import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeQuest, initialState } from '../src/game.ts';

test('перенос отдельного экземпляра не сдвигает календарь серии', () => {
  const state = initialState();
  const root = state.quests[0];
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  root.id = 'repeat-root';
  root.name = 'Утренняя задача';
  root.repeat = 'daily';
  root.dueAt = yesterday;
  root.done = false;

  const afterRoot = completeQuest(state, root.id);
  const first = afterRoot.quests.find((task) => task.repeatParentId === root.id)!;
  const originalDate = first.dueAt;
  first.dueAt = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const afterMoved = completeQuest(afterRoot, first.id);
  const next = afterMoved.quests.find((task) => task.repeatSequence === 2)!;

  assert.equal(first.repeatSequence, 1);
  assert.notEqual(first.dueAt, originalDate);
  assert.equal(next.dueAt, new Date(Date.parse(originalDate!) + 86400000).toISOString().slice(0, 10));
  assert.equal(next.repeatParentId, root.id);
});

test('редактирование экземпляра сохраняется только у него', () => {
  const state = initialState();
  const root = state.quests[0];
  root.id = 'weekly-root';
  root.repeat = 'weekly';
  root.dueAt = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const afterRoot = completeQuest(state, root.id);
  const occurrence = afterRoot.quests.find((task) => task.repeatParentId === root.id)!;
  occurrence.name = 'Только этот экземпляр';
  const afterOccurrence = completeQuest(afterRoot, occurrence.id);
  const next = afterOccurrence.quests.find((task) => task.repeatSequence === 2)!;
  assert.equal(next.name, root.name);
});
