import type { Quest } from './game.ts';
import { calendarItem, parseDay } from './tasksCalendar.ts';
import { taskOverdueDay } from './taskSummary.ts';

export type TaskShade = { day: string; today: number; overdue: number; lines: string[] };

/** A single Android agenda; use the same local-day and deadline rules as the task list. */
export function taskShade(tasks: Quest[], owner: string, day: string): TaskShade {
  const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
  const result: TaskShade = { day, today: 0, overdue: 0, lines: [] };
  const rows: { name: string; label: string; key: string }[] = [];
  const seen = new Set<string>();
  for (const task of tasks) {
    if (task.ownerId && task.ownerId !== owner || task.done || task.wontDo || task.planning?.archivedAt || seen.has(task.id)) continue;
    seen.add(task.id);
    const item = calendarItem(task);
    const deadline = taskOverdueDay(task);
    const activeToday = item && (item.spanStartDay ?? item.day) <= day && day <= (item.spanEndDay ?? item.day);
    const late = !!deadline && deadline < day;
    if (activeToday) result.today++;
    if (late) result.overdue++;
    const name = Array.from(task.name.replace(/\s+/gu, ' ').trim()).slice(0, 100).join('');
    if (!name) continue;
    if (activeToday) {
      const time = item.start ?? (item.spanStartDay === day ? item.spanStartTime : item.spanEndDay === day ? item.spanEndTime : undefined);
      rows.push({ name, label: time ?? 'Сегодня', key: '0' + (time ?? '00:00') });
    } else if (late) {
      rows.push({ name, label: dayLabel.format(parseDay(deadline)), key: '1' + deadline });
    }
  }
  result.lines = rows.sort((a, b) => a.key.localeCompare(b.key)).slice(0, 6).map(row => row.label + '  ' + row.name);
  return result;
}
