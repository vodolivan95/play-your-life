import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState, completeQuest, isOverdue, hasClockTime } from '../src/game.ts';
import { saveStage, saveTask, removeStage } from '../src/planning.ts';
import { stageAccess } from '../src/goalWorkspace.ts';
import { adoptBackupOwner } from '../src/backup.ts';

test('удаление этапа снимает зависимость у следующего этапа', () => {
  let s = initialState();
  s.profile = { ...s.profile, mode: 'personal', onboardingComplete: true };
  const goal = s.goals[0].id;
  s = saveStage(s, goal, { name: 'A' });
  const a = s.goals[0].stages![0].id;
  s = saveStage(s, goal, { name: 'B', prerequisiteId: a });
  const b = s.goals[0].stages![1].id;
  s = saveTask(s, { name: 'Задача B', sphere: 'english', difficulty: 'Simple', goalId: goal, stageId: b });
  const taskId = s.quests.at(-1)!.id;
  s = removeStage(s, goal, a);
  const stageB = s.goals[0].stages!.find((x) => x.id === b)!;
  assert.equal(stageB.prerequisiteId, undefined);
  assert.ok(!stageAccess(s, s.goals[0], stageB));
  assert.ok(completeQuest(s, taskId).xp > s.xp);
});

test('срок только датой не просрочен в тот же день', () => {
  const now = new Date(2026, 9, 19, 23, 0);
  assert.equal(isOverdue('2026-10-19', now), false);
  assert.equal(isOverdue('2026-10-18', now), true);
  assert.equal(isOverdue(new Date(2026, 9, 19, 22, 0).toISOString(), now), true);
  assert.equal(isOverdue(undefined, now), false);
  assert.equal(hasClockTime('2026-10-19'), false);
  assert.equal(hasClockTime('2026-10-19T10:00:00.000Z'), true);
});

test('копия из другого аккаунта получает владельца текущего', () => {
  let s = initialState();
  s.profile = { ...s.profile, mode: 'personal', onboardingComplete: true };
  s = { ...s, quests: s.quests.map((q) => ({ ...q, ownerId: 'other-user' })) };
  const next = adoptBackupOwner(s, 'me');
  assert.ok(next.quests.every((q) => q.ownerId === 'me' || !q.ownerId));
});
