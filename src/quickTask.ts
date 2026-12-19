import { dateKey } from './game.ts';
import type { Quest, TaskLabel } from './game.ts';
import { addDays, parseDay } from './tasksCalendar.ts';

export type QuickInput = Partial<Quest> & { name: string };
const weekdays = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
const repeats = { 'каждый день': 'daily', 'ежедневно': 'daily', 'по будням': 'weekdays', 'каждую неделю': 'weekly', 'каждый месяц': 'monthly' } as const;
const two = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => dateKey(d) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
const minutes = (m: RegExpExecArray) => Number(m[1]) * (m[2].toLowerCase().startsWith('ч') ? 60 : 1);

// Only consume unambiguous, whitespace-delimited tokens. Never discard an entire title.
export function parseQuickTask(raw: string, now: Date, labels: TaskLabel[] = []): QuickInput {
  const literal = { name: raw.trim() };
  let text = literal.name.replace(/\s+/gu, ' ');
  const task: QuickInput = { name: '' };
  let ambiguous = false;
  function take(pattern: string) {
    const matches = [...text.matchAll(new RegExp('(?:^|\\s)(?:' + pattern + ')(?=\\s|$)', 'giu'))];
    if (matches.length > 1) ambiguous = true;
    const match = matches[0];
    if (match) text = text.replace(match[0], ' ').trim().replace(/ +/g, ' ');
    return match;
  }
  const tag = take('#(?:["«]([^"»]+)["»]|([^\\s"]+))');
  if (tag) {
    const label = labels.find(l => l.name.toLowerCase() === (tag[1] || tag[2]).toLowerCase());
    if (label) task.labelId = label.id;
    else return literal;
  }
  const today = dateKey(now);
  const duration = '(\\d{1,5}) *(минуту|минуты|минут|мин|м|часов|часа|час|ч)';
  const after = take('через ' + duration);
  const advance = take('(?:напомнить )?за ' + duration);
  const estimate = take('на ' + duration);
  const repeat = take('(' + Object.keys(repeats).join('|') + ')');
  if (repeat) task.repeat = repeats[repeat[1].toLowerCase() as keyof typeof repeats];
  const relative = take('(сегодня|завтра|послезавтра)');
  const weekday = take('во? (' + weekdays.join('|') + ')');
  const date = take('(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}))?');
  const clock = '([01]?\\d|2[0-3]):([0-5]\\d)';
  const time = take('(?:в |с )?' + clock + '(?:(?: *[-–—] *| до )' + clock + ')?');
  if ([relative, weekday, date, after].filter(Boolean).length > 1 || (after && time) ||
      /(?:^|\s)\d{1,2}:\d{2}/.test(text)) return literal;
  let day: string | undefined;
  if (relative) day = addDays(today, ['сегодня', 'завтра', 'послезавтра'].indexOf(relative[1].toLowerCase()));
  if (weekday) day = addDays(today, (weekdays.indexOf(weekday[1].toLowerCase()) - now.getDay() + 7) % 7);
  if (date) {
    const suffix = '-' + two(+date[2]) + '-' + two(+date[1]);
    let year = Number(date[3] ?? now.getFullYear());
    if (!date[3] && year + suffix < today) year++;
    day = year + suffix;
    if (year < 1000 || dateKey(parseDay(day)) !== day) return literal;
  }
  if (!day && task.repeat === 'weekdays' && [0, 6].includes(now.getDay())) day = addDays(today, now.getDay() ? 2 : 1);
  if (after) {
    if (!minutes(after) || minutes(after) > 43200) return literal;
    task.dueAt = local(new Date(now.getTime() + minutes(after) * 60000));
  } else if (time) {
    const start = two(+time[1]) + ':' + time[2];
    const end = time[3] && two(+time[3]) + ':' + time[4];
    day ??= today;
    if (end) {
      if (end === start) return literal;
      task.startsAt = day + 'T' + start;
      task.dueAt = (end < start ? addDays(day, 1) : day) + 'T' + end;
    } else task.dueAt = day + 'T' + start;
    for (const value of [task.startsAt, task.dueAt]) {
      if (value && local(new Date(value)) !== value) return literal;
    }
  } else if (day || task.repeat) task.dueAt = day ?? today;
  if (estimate) {
    if (minutes(estimate) < 1 || minutes(estimate) > 43200) return literal;
    task.estimateMinutes = minutes(estimate);
  }
  if (advance) {
    if (!task.dueAt?.includes('T') || ![15, 60, 1440].includes(minutes(advance))) return literal;
    task.details = { reminders: [minutes(advance)] };
  }
  const priority = take('(!{1,3})');
  if (priority) {
    task.priority = priority[1] === '!' ? 'low' : 'high';
    if (priority[1] === '!!!') task.planning = { urgent: true };
  }
  if (ambiguous || !text || Object.keys(task).length === 1) return literal;
  return { ...task, name: text };
}
