import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { completeQuest, nextRepeatDay, reopenQuest } from '../src/game.ts';
import type { Quest } from '../src/game.ts';
import { hash53 } from '../src/stateFingerprint.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';

const title = 'Одинаковое название';
const frozen = '2026-12-26T01:40:00.000Z';
function task(id: string, patch: Partial<Quest> = {}): Quest {
  return {
    id, name: title, sphere: 'health', xp: 20, difficulty: 'Medium', done: false,
    dueAt: '2026-12-26', repeat: 'daily', ...patch,
  };
}
function fixture(quests: Quest[]) {
  return { ...newAccountGame('Повтор'), quests };
}
function next(state: ReturnType<typeof fixture>, parentId: string) {
  return state.quests.filter(q => q.repeatParentId === parentId);
}
function inTimeZone<T>(zone: string, run: () => T): T {
  const previous = process.env.TZ;
  try { process.env.TZ = zone; return run(); }
  finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

test('повтор одной задачи получает один и тот же ID на сайте и телефоне в разных часовых поясах', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(frozen) });
  const state = fixture([task('root', { startsAt: '2026-12-26T01:30:00.000Z', dueAt: '2026-12-26T02:30:00.000Z' })]);
  const web = inTimeZone('Europe/Moscow', () => completeQuest(structuredClone(state), 'root'));
  const phone = inTimeZone('America/Los_Angeles', () => completeQuest(structuredClone(state), 'root'));
  const [webChild] = next(web, 'root'), [phoneChild] = next(phone, 'root');
  assert.ok(webChild && phoneChild);
  assert.equal(webChild.id, phoneChild.id);
  assert.equal(webChild.startsAt, '2026-12-27T01:30:00.000Z');
  assert.equal(phoneChild.startsAt, webChild.startsAt);
  assert.equal(webChild.dueAt, phoneChild.dueAt);
});

test('перенос и повторное открытие не переименовывают уже сохранённый экземпляр', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(frozen) });
  const parent = task('original');
  const first = completeQuest(fixture([parent]), parent.id);
  const child = next(first, parent.id)[0];
  assert.ok(child);
  const moved = updateTaskSettings(first, child.id, { dueAt: '2026-12-30' });
  const again = completeQuest(reopenQuest(moved, parent.id), parent.id);
  assert.equal(next(again, parent.id).length, 1);
  assert.equal(next(again, parent.id)[0].id, child.id);
  assert.equal(next(again, parent.id)[0].dueAt, '2026-12-30');
  assert.equal(again.xp, first.xp);
});

test('настоящий старый экземпляр распознаётся после переноса по ID и родителю, не по названию', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(frozen) });
  const parent = task('legacy'), independent = task('other', { dueAt: '2026-12-30', repeat: undefined });
  const legacyId = `pyl-repeat-${hash53(parent.id).toString(36)}-2026-12-27`;
  const legacy = task(legacyId, { repeatParentId: parent.id, dueAt: '2026-12-30' });
  const state = completeQuest(fixture([parent, independent, legacy]), parent.id);
  assert.equal(state.quests.length, 3);
  assert.equal(next(state, parent.id)[0].id, legacyId);
  assert.equal(state.quests.find(q => q.id === independent.id)?.dueAt, independent.dueAt);
});

test('две одноимённые серии остаются разными, чужой совпавший ID не скрывает повтор', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(frozen) });
  const one = task('one'), two = task('two');
  const unrelatedId = `pyl-repeat-${hash53(one.id).toString(36)}-next`;
  const unrelated = task(unrelatedId, { repeat: undefined, dueAt: '2026-12-27' });
  const all = completeQuest(completeQuest(fixture([one, two, unrelated]), one.id), two.id);
  assert.equal(next(all, one.id).length, 1);
  assert.equal(next(all, two.id).length, 1);
  assert.notEqual(next(all, one.id)[0].id, next(all, two.id)[0].id);
  assert.notEqual(next(all, one.id)[0].id, unrelatedId);
  assert.equal(all.quests.find(q => q.id === unrelatedId)?.repeatParentId, undefined);
});

test('дата без времени остаётся гражданской в зоне со скачком календаря; месячный перенос прежний', () => {
  for (const zone of ['Europe/Moscow', 'Pacific/Apia']) {
    inTimeZone(zone, () => {
      assert.equal(nextRepeatDay('2011-12-29', 'daily', '2011-12-29'), '2011-12-30');
      assert.equal(nextRepeatDay('2026-12-31', 'daily', '2026-12-31'), '2027-01-01');
      assert.equal(nextRepeatDay('2026-01-31', 'monthly', '2026-01-31'), '2026-03-03');
    });
  }
});
