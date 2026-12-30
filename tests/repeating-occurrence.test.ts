import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateTaskSettings } from '../src/taskSettings.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { newAccountGame } from '../src/accountGame.ts';
import { nextOccurrence, occurrenceDay } from '../src/recurrence.ts';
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
  assert.equal(next.repeatParentId, first.id);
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

test('новая повторяющаяся задача без даты получает срок и продолжает серию', () => {
  const state=saveCustomQuest(newAccountGame('Проверка'), {name:'Повтор',sphere:'tasks',difficulty:'Simple',repeat:'daily',repeatRule:{every:2,count:2}},'u1');
  const root=state.quests.at(-1)!;
  assert.ok(root.dueAt);
  const completed=completeQuest(state,root.id);
  const occurrence=completed.quests.find(q=>q.repeatParentId===root.id)!;
  assert.equal(occurrence.dueAt,occurrenceDay(root.dueAt!,'daily',1,{every:2}));
  assert.equal(completeQuest(completed,occurrence.id).quests.length,completed.quests.length);
});
test('настройка окончания и выбранных дней недели',()=>{
  assert.equal(occurrenceDay('2026-12-28','weekly',1,{every:2,weekdays:[1,3]}),'2026-12-30');
  assert.equal(occurrenceDay('2026-12-28','weekly',2,{every:2,weekdays:[1,3]}),'2027-01-11');
  assert.equal(occurrenceDay('2027-01-31','monthly',1),'2027-02-28');
  assert.equal(occurrenceDay('2027-01-31','monthly',2),'2027-03-31');
  const root={...initialState().quests[0],repeat:'daily' as const,dueAt:'2026-12-30',startsAt:undefined,repeatRule:{every:1,until:'2027-01-01'}};
  assert.equal(nextOccurrence(root,2,'2026-12-30')?.day,'2027-01-01');
  assert.equal(nextOccurrence(root,3,'2026-12-30'),undefined);
});
test('перенос первого экземпляра сохраняет начальный график',()=>{
  const state=saveCustomQuest(newAccountGame('Проверка'),{name:'Первая',sphere:'tasks',difficulty:'Simple',repeat:'daily',dueAt:'2026-12-30'},'u1');
  const root=state.quests.at(-1)!;
  const moved=updateTaskSettings(state,root.id,{shiftDays:3});
  const completed=completeQuest(moved,root.id);
  assert.equal(completed.quests.find(q=>q.repeatParentId===root.id)?.dueAt,'2026-12-31');
});
