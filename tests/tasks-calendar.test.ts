import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDays,
  calendarDays,
  calendarItem,
  calendarItems,
  calendarSegmentsForDay,
  timedColumnsForDay,
  daySummary,
  itemsForDay,
  mondayOf,
  nextItem,
  questsForCalendarDay,
  shiftAnchor,
  weekLoad,
} from '../src/tasksCalendar.ts';
import type { Quest } from '../src/game.ts';

const quest = (over: Partial<Quest>): Quest => ({
  id: 'q',
  name: 'Задача',
  sphere: 'health',
  xp: 20,
  done: false,
  difficulty: 'medium',
  ...over,
});

test('календарь: недели начинаются с понедельника', () => {
  assert.equal(mondayOf('2026-10-18'), '2026-10-12');
  assert.equal(mondayOf('2026-10-12'), '2026-10-12');
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
});

test('календарь: число дней в видах', () => {
  assert.equal(calendarDays('day', '2026-10-18').length, 1);
  assert.deepEqual(calendarDays('week', '2026-10-18')[0], '2026-10-12');
  assert.equal(calendarDays('twoWeeks', '2026-10-18').length, 14);
  const month = calendarDays('month', '2026-10-18');
  assert.equal(month.length % 7, 0);
  assert.equal(month[0], '2026-09-28');
  assert.equal(month.length, 35);
  assert.equal(calendarDays('month', '2026-11-10').length, 42);
});

test('календарь: стрелки сдвигают день, неделю, две недели и месяц', () => {
  assert.equal(shiftAnchor('day', '2026-10-18', 1), '2026-10-19');
  assert.equal(shiftAnchor('week', '2026-10-18', -1), '2026-10-11');
  assert.equal(shiftAnchor('twoWeeks', '2026-10-18', 1), '2026-11-01');
  assert.equal(shiftAnchor('month', '2026-10-18', 1), '2026-11-01');
  assert.equal(shiftAnchor('month', '2026-01-31', -1), '2025-12-01');
});

test('календарь: задача без срока не попадает в календарь', () => {
  assert.equal(calendarItem(quest({})), undefined);
  const item = calendarItem(quest({ dueAt: '2026-10-20' }));
  assert.equal(item?.day, '2026-10-20');
  assert.equal(item?.start, undefined);
});

test('календарь: время берётся из срока и начала с временем', () => {
  const local = (h: number, m: number) => new Date(2026, 9, 20, h, m).toISOString();
  for (const [startsAt,dueAt] of [['2026-10-20T00:00','2026-10-20T00:30'],[local(0,0),local(0,30)]]) {
    const midnight = calendarItem(quest({startsAt,dueAt}));
    assert.deepEqual([midnight?.start,midnight?.end], ['00:00','00:30']);
  }
  const due = calendarItem(quest({ dueAt: local(15, 0) }));
  assert.equal(due?.start, '15:00');
  assert.equal(due?.end, '16:00');
  const range = calendarItem(quest({ startsAt: local(9, 30), dueAt: local(11, 0) }));
  assert.equal(range?.start, '09:30');
  assert.equal(range?.end, '11:00');
});

test('календарь: многодневный timed-период показывает начало, продолжение и конец через границу месяца', () => {
  const startsAt = new Date(2026, 9, 30, 9, 15).toISOString();
  const dueAt = new Date(2026, 10, 2, 16, 45).toISOString();
  const item = calendarItem(quest({ id: 'span', startsAt, dueAt }));
  assert.ok(item);
  assert.equal(item.day, '2026-11-02', 'базовая запись остаётся прикреплена к сроку');
  assert.equal(item.start, undefined, 'интервал через полночь не становится фиктивным часовым событием');
  assert.equal(item.end, undefined);
  assert.equal(item.spanStartDay, '2026-10-30');
  assert.equal(item.spanEndDay, '2026-11-02');
  assert.equal(item.spanStartTime, '09:15');
  assert.equal(item.spanEndTime, '16:45');
  const items = [item];
  assert.deepEqual(calendarSegmentsForDay(items, '2026-10-29'), []);
  assert.equal(calendarSegmentsForDay(items, '2026-10-30')[0].spanPart, 'start');
  assert.equal(calendarSegmentsForDay(items, '2026-10-31')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay(items, '2026-11-01')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay(items, '2026-11-02')[0].spanPart, 'end');
  assert.deepEqual(itemsForDay(items, '2026-10-31'), [], 'обычный список задач и summary не размножаются по сегментам');
  assert.equal(daySummary(items, '2026-10-31').plan, 0);
  assert.equal(daySummary(items, '2026-11-02').plan, 20);
  assert.deepEqual(calendarSegmentsForDay(items, '2026-11-03'), []);
});

test('календарь: date-only диапазон включительно проходит через границу года без времени', () => {
  const item = calendarItem(quest({ id: 'all-day-span', startsAt: '2026-12-31', dueAt: '2027-01-02' }));
  assert.ok(item);
  assert.equal(item.spanStartDay, '2026-12-31');
  assert.equal(item.spanEndDay, '2027-01-02');
  assert.equal(item.spanStartTime, undefined);
  assert.equal(item.spanEndTime, undefined);
  assert.equal(calendarSegmentsForDay([item], '2027-01-01')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay([item], '2027-01-02')[0].spanPart, 'end');
});

test('календарь: дневной список — сначала без времени, потом по времени', () => {
  const local = (h: number) => new Date(2026, 9, 20, h, 0).toISOString();
  const items = [
    calendarItem(quest({ id: 'a', name: 'В два', dueAt: local(14) })),
    calendarItem(quest({ id: 'b', name: 'Весь день', dueAt: '2026-10-20' })),
    calendarItem(quest({ id: 'c', name: 'В десять', dueAt: local(10) })),
    calendarItem(quest({ id: 'd', name: 'Другой день', dueAt: '2026-10-21' })),
  ].filter((item) => item !== undefined);
  assert.deepEqual(itemsForDay(items, '2026-10-20').map((i) => i.quest.id), ['b', 'c', 'a']);
});

test('список на сегодня включает только задачи, назначенные на точный день календаря', () => {
  const tasks = [
    quest({ id: 'yesterday', dueAt: '2026-10-19' }),
    quest({ id: 'today-later', name: 'Позже', dueAt: '2026-10-20T14:00:00' }),
    quest({ id: 'today-all-day', name: 'Весь день', dueAt: '2026-10-20' }),
    quest({ id: 'tomorrow', dueAt: '2026-10-21' }),
    quest({ id: 'undated' }),
  ];
  assert.deepEqual(
    questsForCalendarDay(tasks, '2026-10-20').map((q) => q.id),
    ['today-all-day', 'today-later'],
  );
});

test('календарь: сводка дня, ближайшая задача и нагрузка недели', () => {
  const items = [
    calendarItem(quest({ id: 'a', dueAt: '2026-10-18', done: true, xp: 10 })),
    calendarItem(quest({ id: 'b', dueAt: '2026-10-18', xp: 30 })),
    calendarItem(quest({ id: 'c', dueAt: '2026-10-20' })),
  ].filter((item) => item !== undefined);
  const summary = daySummary(items, '2026-10-18');
  assert.equal(summary.count, 2);
  assert.equal(summary.done, 1);
  assert.equal(summary.percent, 50);
  assert.equal(summary.plan, 40);
  assert.equal(summary.earned, 10);
  assert.equal(nextItem(items, new Date(2026, 9, 18, 12, 0))?.quest.id, 'b');
  const load = weekLoad(items, '2026-10-18');
  assert.equal(load.length, 7);
  assert.equal(load[6].count, 2);
  assert.equal(weekLoad(items, '2026-10-20')[1].count, 1);
});

test('календарь: список, високосный год и три дня через границу года', () => {
  const leap = calendarDays('year', '2028-02-29');
  assert.equal(leap.length, 366);
  assert.equal(leap.at(-1), '2028-12-31');
  assert.equal(shiftAnchor('year', '2028-02-29', 1), '2029-02-01');
  assert.deepEqual(calendarDays('list', '2026-12-20'), calendarDays('month', '2026-12-20'));
  assert.deepEqual(calendarDays('threeDays', '2026-12-31'), ['2026-12-31','2027-01-01','2027-01-02']);
  assert.equal(shiftAnchor('threeDays', '2027-01-03', -1), '2026-12-31');
});

test('календарь: пересечения занимают соседние колонки, затем ширина восстанавливается', () => {
  const day = '2026-12-20';
  const items = [['09:00','10:00'],['09:30','11:30'],['10:00','11:00'],['11:30','12:00']]
    .map(([start,end],i) => ({day,start,end,quest:quest({id:String(i)})}));
  const blocks = timedColumnsForDay([...items.reverse(), {day,quest:quest({})}], day);
  assert.deepEqual(blocks.map(b => [b.lane,b.lanes]), [[0,2],[1,2],[0,2],[0,1]]);
});

test('старые идентификаторы не скрывают личные задачи с одинаковыми названиями', () => {
  const a = quest({ id: 'a', tickTickTaskId: 'old', dueAt: '2027-01-03' });
  const items = calendarItems([a, { ...a, id: 'b' }]);
  assert.deepEqual(items.map(i => i.quest.id).sort(), ['a','b']);
});
