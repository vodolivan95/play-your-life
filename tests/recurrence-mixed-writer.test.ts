import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { completeQuest, nextRepeatDay } from '../src/game.ts';
import type { Quest } from '../src/game.ts';
import { findRecurrenceAliasCandidates } from '../src/recurrenceAliasDiagnostic.ts';
import { hash53 } from '../src/stateFingerprint.ts';
import { mergeStates } from '../src/stateMerge.ts';

const parent: Quest = {
  id: 'repeat-master', name: 'Одинаковое имя', ownerId: 'fixture-owner', sphere: 'sport',
  xp: 20, done: false, difficulty: 'Medium', dueAt: '2026-12-24', repeat: 'daily',
};
const zone = (value: string, fn: () => ReturnType<typeof newAccountGame>) => {
  const old = process.env.TZ;
  try { process.env.TZ = value; return fn(); }
  finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
};
const frozenTime = new Date('2026-12-26T00:30:00.000Z');

test('чистая дата: один момент по разные стороны местной полуночи сохраняет разный день catch-up', t => {
  t.mock.timers.enable({ apis: ['Date'], now: frozenTime });
  const fixture = { ...newAccountGame('Повтор'), quests: [parent] };
  const a = zone('Europe/Moscow', () => completeQuest(fixture, parent.id)).quests[1];
  const b = zone('America/Los_Angeles', () => completeQuest(fixture, parent.id)).quests[1];
  assert.equal(a.id, b.id);
  assert.equal(a.dueAt, '2026-12-27');
  assert.equal(b.dueAt, '2026-12-26');
});

test('старый суффикс даты сохраняется с новым ID в обоих порядках; история не удаляется', t => {
  t.mock.timers.enable({ apis: ['Date'], now: frozenTime });
  const base = { ...newAccountGame('Повтор'), quests: [parent] };
  const modern = zone('Europe/Moscow', () => completeQuest(base, parent.id));
  const generated = modern.quests[1];
  const oldDay = nextRepeatDay(parent.dueAt!, 'daily', '2026-12-25');
  // Формула выпуска 0.99.27 (src/game.ts@32af65a4). Эмулируется ID/день,
  // остальные реквизиты общего завершения те же, обе стороны начали офлайн с base.
  const legacyId = `pyl-repeat-${hash53(parent.id).toString(36)}-${oldDay}`;
  const legacyChild = { ...generated, id: legacyId, dueAt: oldDay };
  const legacy = { ...modern, quests: [modern.quests[0], legacyChild] };
  const legacyEdited = completeQuest({ ...legacy, quests: [legacy.quests[0],
    { ...legacyChild, repeat: undefined, name: 'Перенесён и завершён', dueAt: '2026-12-31' }] }, legacyId);

  for (const [local, remote] of [[modern, legacyEdited], [legacyEdited, modern]]) {
    const merged = mergeStates(base, local, remote);
    const foreign = { ...legacyChild, id: `pyl-repeat-${hash53(parent.id).toString(36)}-2026-12-29`, ownerId: 'other' };
    const unrelated = { ...legacyChild, id: 'independent', repeatParentId: undefined };
    const tasks = [...merged.quests, foreign, unrelated];
    const before = structuredClone(tasks);
    assert.deepEqual(findRecurrenceAliasCandidates(tasks), [{
      parentId: parent.id, occurrenceIds: [legacyId, generated.id].sort(),
    }]);
    assert.deepEqual(tasks, before);
    assert.equal(tasks.find(task => task.id === legacyId)?.dueAt, '2026-12-31');
    assert.equal(tasks.find(task => task.id === legacyId)?.done, true);
    assert.ok(merged.coinTransactions?.some(row => row.transactionId === `quest:${legacyId}`));
    assert.ok(merged.events.some(row => row.kind === 'quest' && row.sourceId === legacyId));
  }
});
