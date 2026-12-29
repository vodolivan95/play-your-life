import { spheres } from './game.ts';
import type { Goal, Quest } from './game.ts';
import { defaultNotificationSettings, type NotificationSettings } from './notificationSettings.ts';

export type TaskAlarm = {
  sphere: string; sphereIcon?: string; project?: string; stage?: string; description?: string;
  priority: string; priorityColor: string;
  key: string; taskId: string; name: string; at: number; start: number; end?: number; localStart?: string; localEnd?: string;
};

// Same four levels as the priority selector in TaskWindow. Share the color with Android.
const priorities = {
  low: { priority: 'Низкий', priorityColor: '#20d887' },
  normal: { priority: 'Средний', priorityColor: '#ffdb44' },
  high: { priority: 'Высокий', priorityColor: '#ff9d49' },
  critical: { priority: 'Критичный', priorityColor: '#ff5b78' },
};

function localDateTime(value: string) {
  if (value.length === 10) return value + 'T09:00:00';
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? undefined : value;
}

// No saved preference means one alert at the first explicit clock time.
// An empty array records a deliberate opt-out and survives rescheduling.
export function reminderPlan(task: Pick<Quest, 'startsAt' | 'dueAt' | 'details'>, settings: NotificationSettings = defaultNotificationSettings) {
  const { startsAt, dueAt } = task;
  const timed = startsAt?.includes('T') ? startsAt : dueAt?.includes('T') ? dueAt : undefined;
  const offsets = task.details?.reminders ?? (timed ? settings.defaultReminders : []);
  return { base: timed ?? (startsAt || dueAt), offsets };
}

export function taskSchedule(tasks: Quest[], owner?: string, goals: Pick<Goal, 'id' | 'name' | 'stages'>[] = [], settings: NotificationSettings = defaultNotificationSettings): TaskAlarm[] {
  const projects = new Map(goals.map(g => [g.id, g]));
  // If the caller has not loaded the selected project records yet, do not silence every task.
  const projectFilterKnown = settings.allowedProjects.length === 0 || settings.allowedProjects.some(id => projects.has(id));
  return tasks.flatMap(q => {
    if (q.done || q.wontDo || q.planning?.archivedAt || (owner && q.ownerId && q.ownerId !== owner)) return [];
    if (settings.allowedSpheres.length && !settings.allowedSpheres.includes(q.sphere)) return [];
    if (settings.allowedProjects.length && projectFilterKnown && !settings.allowedProjects.includes(q.goalId ?? '')) return [];
    const explicitReminders = Array.isArray(q.details?.reminders);
    const { base, offsets: rawOffsets } = reminderPlan(q, settings);
    let offsets = rawOffsets;
    if (!explicitReminders && !settings.startOfTask) offsets = offsets.filter(minutes => minutes !== 0);

    const dateOnlyDue = Boolean(q.dueAt && q.dueAt.length === 10 && !q.startsAt);
    const hasOverdueAlarm = settings.overdue && dateOnlyDue && !explicitReminders;
    if (!base || (!offsets.length && !hasOverdueAlarm)) return [];
    const start = Date.parse(base.length === 10 ? base + 'T09:00:00' : base);
    if (!Number.isFinite(start)) return [];
    const finish = q.dueAt ? Date.parse(q.dueAt) : NaN;
    const end = q.startsAt && q.dueAt && q.dueAt.length > 10 && finish > start ? finish : undefined;
    const area = spheres.find(s => s.id === q.sphere);
    const project = q.goalId ? projects.get(q.goalId) : undefined;
    const stage = q.stageId ? project?.stages?.find(s => s.id === q.stageId) : undefined;
    const level = q.priority === 'high' && q.planning?.urgent ? 'critical' : q.priority ?? 'normal';
    const description = q.notes?.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,6} /gm, '').replace(/\n{3,}/g, '\n\n').trim();
    const common = {
      sphere: area?.name ?? 'Мои задачи', sphereIcon: area?.icon,
      project: project?.name, stage: stage?.name,
      ...priorities[level],
      description, taskId: q.id, start, end,
      localStart: localDateTime(base), localEnd: end && q.dueAt ? localDateTime(q.dueAt) : undefined,
    };
    const alarms = [...new Set(offsets)].map(minutes => ({
      ...common,
      key: JSON.stringify([q.id, q.startsAt, q.dueAt, minutes]),
      name: q.name, at: start - minutes * 60000,
    }));
    if (hasOverdueAlarm && q.dueAt) {
      const [year, month, day] = q.dueAt.split('-').map(Number);
      const overdueAt = new Date(year, month - 1, day + 1).getTime();
      alarms.push({
        ...common,
        key: JSON.stringify([q.id, q.dueAt, 'overdue']),
        name: 'Просрочено: ' + q.name,
        at: overdueAt,
        start: overdueAt,
        end: undefined,
        localStart: undefined,
        localEnd: undefined,
      });
    }
    return alarms;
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
export function webAlarmQueue(schedule: TaskAlarm[], saved: Map<string, number>, now: number, repeatUnacknowledged = true) {
  const active: TaskAlarm[] = [];
  const memory = new Map<string, number>();
  for (const alarm of schedule) {
    if (saved.has(alarm.key)) {
      const stored = saved.get(alarm.key) ?? 0;
      if (stored === 0) continue;
      if (stored < 0) {
        const repeatAt = -stored;
        if (!repeatUnacknowledged) continue;
        if (repeatAt <= now) {
          active.push(alarm);
          memory.set(alarm.key, 0);
        } else memory.set(alarm.key, stored);
        continue;
      }
      if (stored <= now) {
        active.push(alarm);
        memory.set(alarm.key, 0);
      } else memory.set(alarm.key, stored);
      continue;
    }
    const at = alarm.at;
    if (at <= now - 300000) {
      if (alarm.at > now - 300000) memory.set(alarm.key, 0);
      continue;
    }
    if (at <= now) active.push(alarm);
    if (at <= now) memory.set(alarm.key, 0);
  }
  return { active, memory };
}
