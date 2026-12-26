import { dateKey } from './game.ts';
import type { Quest, TaskLabel } from './game.ts';
import { addDays, parseDay } from './tasksCalendar.ts';

export type QuickInput = Partial<Quest> & { name: string };
const weekdays = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const days = ['вс','пн','вт','ср','чт','пт','сб'];
const repeats = { 'каждый день': 'daily', 'ежедневно': 'daily', 'по будням': 'weekdays', 'каждую неделю': 'weekly', 'каждый месяц': 'monthly' } as const;
const two = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => dateKey(d) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
const minutes = (m: RegExpExecArray) => Number(m[1]) * (m[2].toLowerCase().startsWith('ч') ? 60 : 1);

// Only consume unambiguous, whitespace-delimited tokens. Never discard an entire title.
export function parseQuickTask(raw: string, now: Date, labels: TaskLabel[] = [], defaultDay?:string): QuickInput {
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
  const inDays = take('через (\\d{1,3}) *(день|дня|дней|неделю|недели|недель)');
  const silent = take('без (?:сигнала|напоминания)');
  const pinned = take('!закрепить');
  if (pinned) task.pinned = true;
  const after = take('через ' + duration);
  const advance = take('(?:напомнить )?за ' + duration);
  const estimate = take('на ' + duration);
  const repeat = take('(' + Object.keys(repeats).join('|') + ')');
  if (repeat) task.repeat = repeats[repeat[1].toLowerCase() as keyof typeof repeats];
  const relative = take('(сегодня|завтра|послезавтра)');
  const weekday = take('во? (' + weekdays.join('|') + ')');
  const shortDay = take('(?:во? )?(' + days.join('|') + ')');
  const written = take('(\\d{1,2}) (' + months.join('|') + ')(?: (\\d{4}))?');
  const date = take('(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}))?');
  const clock = '([01]?\\d|2[0-3]):([0-5]\\d)';
  const time = take('(?:в |с )?' + clock + '(?:(?: *[-–—] *| до )' + clock + ')?');
  const hour = take('в ([01]?\\d|2[0-3])(?: часа| часов| час)?');
  if (hour && (time || after)) return literal;
  if ([relative, weekday, shortDay, written, date, after, inDays].filter(Boolean).length > 1 || (after && time) ||
      /(?:^|\s)\d{1,2}:\d{2}/.test(text)) return literal;
  let day: string | undefined;
  if (relative) day = addDays(today, ['сегодня', 'завтра', 'послезавтра'].indexOf(relative[1].toLowerCase()));
  if (weekday) day = addDays(today, (weekdays.indexOf(weekday[1].toLowerCase()) - now.getDay() + 7) % 7);
  if (shortDay) day = addDays(today, (days.indexOf(shortDay[1].toLowerCase()) - now.getDay() + 7) % 7);
  if (inDays) {
    if (+inDays[1] === 0) return literal;
    day = addDays(today, +inDays[1] * (inDays[2].toLowerCase().startsWith('нед') ? 7 : 1));
  }
  const exact = written ?? date;
  if (exact) {
    const month = written ? months.indexOf(written[2].toLowerCase()) + 1 : +exact[2];
    const suffix = '-' + two(month) + '-' + two(+exact[1]);
    let year = Number(exact[3] ?? now.getFullYear());
    if (!exact[3] && year + suffix < today) year++;
    day = year + suffix;
    if (year < 1000 || dateKey(parseDay(day)) !== day) return literal;
  }
  if (!day && !after && defaultDay) day=defaultDay;
  if (!day && task.repeat === 'weekdays' && [0, 6].includes(now.getDay())) day = addDays(today, now.getDay() ? 2 : 1);
  if (after) {
    if (!minutes(after) || minutes(after) > 43200) return literal;
    task.dueAt = local(new Date(now.getTime() + minutes(after) * 60000));
  } else if (time || hour) {
    const start = time ? two(+time[1]) + ':' + time[2] : two(Number(hour?.[1])) + ':00';
    const end = time?.[3] && two(+time[3]) + ':' + time[4];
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
    if (silent || !task.dueAt?.includes('T') || minutes(advance) < 1 || minutes(advance) > 43200) return literal;
    task.details = { reminders: [minutes(advance)] };
  }
  if (silent) task.details = { reminders: [] };
  const priority = take('(!{1,3})');
  if (priority) {
    task.priority = priority[1] === '!' ? 'low' : 'high';
    if (priority[1] === '!!!') task.planning = { urgent: true };
  }
  if (ambiguous || !text || Object.keys(task).length === 1) return literal;
  return { ...task, name: text };
}
