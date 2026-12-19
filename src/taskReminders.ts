import type { Quest } from './game.ts';

export type TaskAlarm = {
  key: string; taskId: string; name: string; at: number; start: number; end?: number; localStart?: string; localEnd?: string;
};

function localDateTime(value: string) {
  if (value.length === 10) return value + 'T09:00:00';
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? undefined : value;
}

export function taskSchedule(tasks: Quest[], owner?: string): TaskAlarm[] {
  return tasks.flatMap(q => {
    if (q.done || q.wontDo || q.planning?.archivedAt || (owner && q.ownerId && q.ownerId !== owner)) return [];
    const base = q.startsAt || q.dueAt;
    if (!base || !q.details?.reminders?.length) return [];
    const start = Date.parse(base.length === 10 ? base + 'T09:00:00' : base);
    if (!Number.isFinite(start)) return [];
    const finish = q.dueAt ? Date.parse(q.dueAt) : NaN;
    const end = q.startsAt && q.dueAt && q.dueAt.length > 10 && finish > start ? finish : undefined;
    return [...new Set(q.details.reminders)].map(minutes => ({
      key: JSON.stringify([q.id, q.startsAt, q.dueAt, minutes]),
      taskId: q.id, name: q.name, at: start - minutes * 60000, start, end,
      localStart: localDateTime(base), localEnd: end && q.dueAt ? localDateTime(q.dueAt) : undefined,
    }));
  }).sort((a, b) => a.at - b.at);
}

export function dueTaskReminders(tasks: Quest[], now: number) {
  return taskSchedule(tasks).filter(r => r.at <= now && r.at > now - 300000);
}

export const snoozeChoices = [5, 15, 30, 60];

export function reminderTime({ start, end }: TaskAlarm, today = new Date()) {
  const format = (stamp: number) => {
    const d = new Date(stamp);
    const day = d.toDateString() === today.toDateString() ? 'Сегодня' :
      d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    return { day, time: d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) };
  };
  const from = format(start);
  const to = end && format(end);
  return from.day + ', ' + from.time + (to ? ' – ' + (to.day === from.day ? '' : to.day + ', ') + to.time : '');
}

// A dismissed occurrence must not return after reload. Snoozing only changes local delivery.
export function webAlarmQueue(schedule: TaskAlarm[], saved: Map<string, number>, now: number) {
  const active: TaskAlarm[] = [];
  const memory = new Map<string, number>();
  for (const alarm of schedule) {
    const at = saved.get(alarm.key) ?? alarm.at;
    if (at <= now - 300000) {
      if (alarm.at > now - 300000) memory.set(alarm.key, 0);
      continue;
    }
    if (at <= now) active.push(alarm);
    if (at !== alarm.at || at <= now) memory.set(alarm.key, at <= now ? 0 : at);
  }
  return { active, memory };
}
