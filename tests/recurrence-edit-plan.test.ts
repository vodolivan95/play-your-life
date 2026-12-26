import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quest } from '../src/game.ts';
import { planRecurrenceEdit, recurrenceSeriesZone, recurrenceWallMinute } from '../src/recurrenceEditPlan.ts';

const task = (id: string, parent?: string, patch: Partial<Quest> = {}): Quest => ({
  id, name: 'То же имя', sphere: 'sport', ownerId: 'our-user', xp: 12, rewardCoins: 8,
  done: false, difficulty: 'Medium', repeat: 'weekly', ...(parent ? { repeatParentId: parent } : {}), ...patch,
});
const history = [
  task('original', undefined, { done: true, rewardClaimed: true }),
  task('exact-legacy-id', 'original', { startsAt: '2026-12-31T12:00:00Z' }),
  task('after', 'exact-legacy-id', { startsAt: '2026-12-25T12:00:00Z' }),
  task('already-awarded', 'after', { rewardClaimedAt: '2026-12-15T12:00:00Z' }),
  task('unrelated'),
  task('wrong-owner', 'exact-legacy-id', { ownerId: 'different' }),
];

test('области используют неизменяемые ID и порядок связей, не расписание и совпадение названия', () => {
  const before = structuredClone(history);
  const plan = (scope: Parameters<typeof planRecurrenceEdit>[3], chosen = 'exact-legacy-id') =>
    planRecurrenceEdit(history, 'our-user', chosen, scope, { name: 'Исправленное имя' });
  assert.deepEqual(plan('occurrence'), {
    kind: 'occurrence', originalSeriesAnchorId: 'original', selectedOccurrenceId: 'exact-legacy-id',
    templateAnchorId: 'exact-legacy-id', occurrenceIds: ['exact-legacy-id'], patch: { name: 'Исправленное имя' },
  });
  assert.deepEqual(plan('future', 'after'), {
    kind: 'future', originalSeriesAnchorId: 'original', selectedOccurrenceId: 'after',
    templateAnchorId: 'after', occurrenceIds: ['after'], patch: { name: 'Исправленное имя' },
  });
  assert.deepEqual(plan('series', 'after'), {
    kind: 'series', originalSeriesAnchorId: 'original', selectedOccurrenceId: 'after',
    templateAnchorId: 'original', occurrenceIds: ['exact-legacy-id', 'after'], patch: { name: 'Исправленное имя' },
  });
  assert.deepEqual(history, before);
});

test('историю, внешние серии, дубли ID и повреждённые ветви менять нельзя', () => {
  const plan = (tasks: readonly Quest[], selected = 'exact-legacy-id') =>
    planRecurrenceEdit(tasks, 'our-user', selected, 'future', { priority: 'high' });
  assert.deepEqual(plan(history, 'original'), { kind: 'blocked', reason: 'completed' });
  assert.deepEqual(plan(history, 'already-awarded'), { kind: 'blocked', reason: 'completed' });
  assert.deepEqual(plan(history, 'wrong-owner'), { kind: 'blocked', reason: 'missing' });
  assert.deepEqual(plan([...history, task('exact-legacy-id')]), { kind: 'blocked', reason: 'ambiguous' });
  assert.deepEqual(plan([...history, task('fork', 'exact-legacy-id')]), { kind: 'blocked', reason: 'ambiguous' });
  assert.deepEqual(plan(history.map(q => q.id === 'after' ? { ...q, tickTickRepeatFlag: 'FREQ=WEEKLY' } : q)),
    { kind: 'blocked', reason: 'not-local-series' });
  assert.deepEqual(plan([task('exact-legacy-id', 'lost-parent')]), { kind: 'blocked', reason: 'ambiguous' });
  assert.deepEqual(plan([task('exact-legacy-id', 'cycle'), task('cycle', 'exact-legacy-id')]),
    { kind: 'blocked', reason: 'ambiguous' });
});

test('одноразовая правка не правит шаблон и runtime не принимает ID или поля награды', () => {
  const unsafe = { name: 'Name', id: 'attempt-to-rewrite', rewardCoins: 900 };
  assert.deepEqual(planRecurrenceEdit(history, 'our-user', 'exact-legacy-id', 'occurrence', unsafe),
    { kind: 'blocked', reason: 'invalid-edit' });
  assert.deepEqual(planRecurrenceEdit(history, 'our-user', 'exact-legacy-id', 'occurrence', { repeat: 'daily' }),
    { kind: 'blocked', reason: 'invalid-edit' });
});

test('именованная зона не зависит от устройства и учитывает DST, старые записи сохраняют локальный час', () => {
  const old = process.env.TZ;
  try {
    const instant = new Date('2026-03-08T07:30:00Z');
    const ny = recurrenceSeriesZone('America/New_York');
    const legacy = recurrenceSeriesZone();
    const localTimes = [];
    for (const zone of ['UTC', 'America/Los_Angeles']) {
      process.env.TZ = zone;
      assert.deepEqual(recurrenceWallMinute(instant, ny), { day: '2026-03-08', time: '03:30' });
      localTimes.push(recurrenceWallMinute(instant, legacy));
    }
    assert.deepEqual(localTimes, [{ day: '2026-03-08', time: '07:30' }, { day: '2026-03-07', time: '23:30' }]);
    assert.deepEqual(recurrenceWallMinute(new Date('2026-03-08T06:30:00Z'), ny), { day: '2026-03-08', time: '01:30' });
    assert.throws(() => recurrenceSeriesZone('+03:00'), RangeError);
    assert.throws(() => recurrenceSeriesZone('Unknown/Place'), RangeError);
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});
