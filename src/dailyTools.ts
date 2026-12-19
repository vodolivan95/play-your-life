import { dateKey, type Quest } from './game.ts';
import { calendarDay } from './tasksCalendar.ts';
import type { TaskPatch } from './taskSettings.ts';

const pad = (n: number) => String(n).padStart(2, '0');
export function clockTime(timestamp: number) {
  const d = new Date(timestamp);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

export function targetDay(task: Quest, day: string): TaskPatch | undefined {
  const from = calendarDay(task.startsAt || task.dueAt);
  if (!from) return { dueAt: day };
  const shiftDays = (Date.parse(day) - Date.parse(from)) / 86400000;
  return shiftDays ? { shiftDays } : undefined;
}

export function withDuration(task: Quest, minutes: number): TaskPatch {
  const start = task.startsAt?.includes('T') ? task.startsAt : task.dueAt;
  if (!start?.includes('T')) throw new Error('Сначала укажи время начала.');
  const from = Date.parse(start);
  const local = (ms: number) => dateKey(new Date(ms)) + 'T' + clockTime(ms);
  return { startsAt: local(from), dueAt: local(from + minutes * 60000) };
}

export function timeLabel(q: Quest, today: string) {
  const format = (v?: string) => {
    if (!v) return '';
    const day = calendarDay(v);
    const date = day && day !== today ? new Date(day + 'T12:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '';
    return [date, v.includes('T') ? clockTime(Date.parse(v)) : ''].filter(Boolean).join(' ');
  };
  return [format(q.startsAt), format(q.dueAt)].filter(Boolean).join(' – ') || 'Без времени';
}

// Busy intervals use real endpoints. An isolated timestamp marks a point, not an hour.
export function dayWindows(quests: Quest[], today: string, now: number, minimum: number, until: string) {
  const midnight = Date.parse(today + 'T00:00');
  const tomorrow = new Date(midnight);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const stop = Date.parse(today + 'T' + until);
  const slots = quests.flatMap(q => {
    if (q.done || q.wontDo || q.planning?.archivedAt) return [];
    const first = q.startsAt?.includes('T') ? q.startsAt : q.dueAt;
    if (!first?.includes('T')) return [];
    const start = Date.parse(first);
    const end = q.dueAt?.includes('T') ? Date.parse(q.dueAt) : start;
    if (start >= tomorrow.getTime() || end < midnight || (start < midnight && end === midnight)) return [];
    return [{ q, start, end }];
  }).sort((a,b) => a.start - b.start);
  const conflicts = new Set<string>();
  const free: { start: number; end: number }[] = [];
  let cursor = Math.max(midnight, Math.ceil(now / 60000) * 60000);
  const gap = (end: number) => {
    if (end - cursor >= minimum * 60000) free.push({ start: cursor, end });
  };
  let longest: typeof slots[number] | undefined;
  for (const slot of slots) {
    if (longest && (longest.end > slot.start || longest.start === slot.start)) {
      conflicts.add(longest.q.id);
      conflicts.add(slot.q.id);
    }
    if (!longest || slot.end > longest.end || (slot.end === longest.end && slot.start > longest.start)) longest = slot;
    if (slot.end < cursor || slot.start >= stop) continue;
    gap(slot.start);
    // Reserve the marked minute so a proposed start cannot collide with the point.
    cursor = Math.max(cursor, Math.ceil(slot.end / 60000) * 60000, (Math.floor(slot.start / 60000) + 1) * 60000);
  }
  gap(stop);
  const current = slots.filter(s => s.start <= now && now < s.end);
  const next = slots.find(s => s.start > now);
  return { slots, current, next, conflicts, free };
}
