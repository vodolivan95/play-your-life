import assert from 'node:assert/strict';
import test from 'node:test';
import type { Goal, Quest } from '../src/game.ts';
import { goalsSummary } from '../src/goalsOverview.ts';
import { backlog } from '../src/calendarTools.ts';
import { completedInWeek, matchesTaskStatus, taskStatusFilters } from '../src/taskSummary.ts';

const today = '2026-03-29';
const task = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({ id, name:'Ежедневное дело', sphere:'tasks', xp:5, difficulty:'Simple', done:false, ...patch });
const fixtures = [
  task('date-only', { dueAt: today }),
  task('recurrence', { dueAt: today, tickTickTaskId:'remote-other-occurrence' }),
  task('span', { startsAt:'2026-03-28', dueAt:'2026-03-31' }),
  task('past-deadline-only', { deadlineAt:'2026-03-28' }),
  task('open-ended', { startsAt:'2026-03-30' }),
  task('scheduled-after-deadline', { dueAt:'2026-03-31', deadlineAt:'2026-03-28' }),
  task('finished', { done:true, completedAt:'2026-03-01' }),
  task('skip', { wontDo:true, dueAt:today }),
  task('archived', { planning:{ archivedAt:'2026-03-01' } }),
  task('next-local-day', { dueAt:'2026-03-29T22:30:00Z' }),
];

test('единые фильтры учитывают локальную дату, DST, повторения и архив', () => {
  const ids = (status: typeof taskStatusFilters[number][0]) =>
    fixtures.filter(q => matchesTaskStatus(q, status, today, 'Europe/Berlin')).map(q => q.id);
  assert.deepEqual(ids('today'), ['date-only', 'recurrence', 'span']);
  assert.deepEqual(ids('overdue'), ['past-deadline-only', 'scheduled-after-deadline']);
  assert.deepEqual(ids('undated'), ['past-deadline-only']);
  assert.deepEqual(ids('completed'), ['finished']);
  assert.deepEqual(completedInWeek(fixtures, today), []);
});

test('инструмент календаря показывает те же незапланированные и просроченные задачи', () => {
  assert.deepEqual(backlog(fixtures.filter(q => q.id !== 'next-local-day'), today, false, '').map(q => q.id), ['past-deadline-only']);
  assert.deepEqual(backlog(fixtures, today, true, '').map(q => q.id), ['past-deadline-only', 'scheduled-after-deadline']);
});


test('счётчики проекта используют те же статусы, что и список задач', () => {
  const goal: Goal = { id:'goal', name:'Проект', sphere:'tasks', current:0, target:1, reward:0, rewarded:false, created:today };
  const quests = fixtures.map(q => ({...q, goalId:goal.id}));
  const stats = goalsSummary({quests}, [goal], new Date(today + 'T12:00:00'));
  assert.equal(stats.overdueTasks, quests.filter(q => matchesTaskStatus(q, 'overdue', today)).length);
  assert.equal(stats.completedTasksTotal, quests.filter(q => matchesTaskStatus(q, 'completed', today)).length);
});
