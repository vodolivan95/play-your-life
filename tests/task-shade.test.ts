import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Quest } from '../src/game.ts';
import { taskShade } from '../src/taskShade.ts';

const day = '2026-12-29';
const quest = (id: string, patch: Partial<Quest> = {}): Quest => ({
  id, name: id, done: false, sphere: 'tasks', xp: 0, difficulty: 'Simple', ownerId: 'ivan', ...patch,
});

test('one line per open task, same day/date semantics as task list', () => {
  const today = quest('Задача на сегодня', { startsAt: day + 'T09:00:00', dueAt: day + 'T10:00:00' });
  const result = taskShade([
    quest('Просроченная', { dueAt: '2026-12-28' }),
    today, { ...today }, quest('Без времени', { dueAt: day }),
    quest('Интервал', { startsAt: '2026-12-28', dueAt: '2026-12-30' }),
    quest('Завершена', { dueAt: day, done: true }),
    quest('Отменена', { dueAt: day, wontDo: true }),
    quest('Скрыта', { dueAt: day, planning: { archivedAt: day } }),
    quest('Другой аккаунт', { dueAt: day, ownerId: 'sasha' }),
    quest('Когда-нибудь'), quest('Завтра', { dueAt: '2026-12-30' }),
  ], 'ivan', day);
  assert.equal(result.today, 3);
  assert.equal(result.overdue, 1);
  assert.deepEqual(result.lines.map(line => line.split('  ')[1]), ['Без времени', 'Интервал', 'Задача на сегодня', 'Просроченная']);
  assert.ok(result.lines[2].startsWith('09:00'));
});

test('six visible rows do not truncate counts; game deadline follows the same overdue rules', () => {
  const tasks = Array.from({ length: 10 }, (_, n) => quest(String(n), { dueAt: day }));
  tasks.push(quest('Дедлайн', { deadlineAt: '2026-12-28' }));
  assert.deepEqual([taskShade(tasks, 'ivan', day).today, taskShade(tasks, 'ivan', day).overdue, taskShade(tasks, 'ivan', day).lines.length], [10, 1, 6]);
  assert.equal(taskShade(tasks, 'ivan', '2026-12-30').overdue, 11);
});
