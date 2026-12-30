import { dateKey, difficulties } from './game.ts';
import type { Quest } from './game.ts';
import type { RemoteTask, TickTickConnection } from './ticktick.ts';
import { remoteFields } from './ticktick.ts';
import type { IncomingTask } from './ticktickInbox.ts';

export const calendarViews = [
  { id: 'day', label: 'День' },
  { id: 'threeDays', label: '3 дня' },
  { id: 'week', label: 'Неделя' },
  { id: 'twoWeeks', label: '2 недели' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: 'Квартал' },
  { id: 'year', label: 'Год' },
  { id: 'list', label: 'Список' },
] as const;
export type CalendarView = typeof calendarViews[number]['id'];

export type CalendarItem = {
  quest: Quest;
  day: string;
  /** Время начала «ЧЧ:ММ», если у задачи есть время. */
  start?: string;
  end?: string;
  /** Границы многодневного интервала; базовая запись задачи остаётся одной. */
  spanStartDay?: string;
  spanEndDay?: string;
  spanStartTime?: string;
  spanEndTime?: string;
  spanPart?: 'start' | 'middle' | 'end';
  /** Входящая запись TickTick показывается без создания локальной задачи. */
  source?: 'game' | 'ticktick' | 'shared';
  remoteId?: string;
};

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(key: string, days: number): string {
  const date = parseDay(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

export function mondayOf(key: string): string {
  const date = parseDay(key);
  return addDays(key, -((date.getDay() + 6) % 7));
}

/** Дни, которые показывает вид. Месяц — полные недели (5 или 6 строк). */
export function calendarDays(view: CalendarView, anchor: string): string[] {
  if (view === 'day') return [anchor];
  if (view === 'threeDays') return [anchor, addDays(anchor, 1), addDays(anchor, 2)];
  if (view === 'year') {
    const first = anchor.slice(0, 4) + '-01-01';
    const year = parseDay(first).getFullYear();
    const count = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
    return Array.from({ length: count }, (_, i) => addDays(first, i));
  }
  if (view === 'week') {
    const start = mondayOf(anchor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }
  if (view === 'twoWeeks') {
    const start = mondayOf(anchor);
    return Array.from({ length: 14 }, (_, i) => addDays(start, i));
  }
  if (view === 'quarter') {
    const date = parseDay(anchor.slice(0, 8) + '01');
    const quarterStart = new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1);
    const first = dateKey(quarterStart);
    const last = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 0);
    const end = dateKey(last);
    const start = mondayOf(first);
    const finish = addDays(mondayOf(end), 6);
    const days: string[] = [];
    for (let day = start; day <= finish; day = addDays(day, 1)) days.push(day);
    return days;
  }
  const first = anchor.slice(0, 8) + '01';
  const start = mondayOf(first);
  const date = parseDay(first);
  const monthDays = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const offset = (date.getDay() + 6) % 7;
  const weeks = Math.ceil((offset + monthDays) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Стрелки перемещают календарь на один видимый период. */
export function shiftAnchor(view: CalendarView, anchor: string, direction: 1 | -1): string {
  if (view === 'year') {
    const date = parseDay(anchor);
    date.setFullYear(date.getFullYear() + direction, date.getMonth(), 1);
    return dateKey(date);
  }
  if (view === 'month' || view === 'list') {
    const date = parseDay(anchor.slice(0, 8) + '01');
    date.setMonth(date.getMonth() + direction);
    return dateKey(date);
  }
  if (view === 'quarter') {
    const date = parseDay(anchor.slice(0, 8) + '01');
    date.setMonth(date.getMonth() + direction * 3);
    return dateKey(date);
  }
  const step = view === 'day' ? 1 : view === 'threeDays' ? 3 : view === 'week' ? 7 : 14;
  return addDays(anchor, direction * step);
}

// У локальных задач календарная дата хранится без T. Полночь — допустимое время.
function hasTime(value?: string) {
  return !!value && /T\d{2}:\d{2}/.test(value);
}

function zonedParts(value: string, timeZone?: string) {
  if (!timeZone) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      calendar: 'gregory', numberingSystem: 'latn', timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find(part => part.type === type)?.value;
    const year = get('year'); const month = get('month'); const day = get('day');
    const hour = get('hour'); const minute = get('minute');
    if (!year || !month || !day || !hour || !minute) return undefined;
    return { day: `${year}-${month}-${day}`, clock: `${hour}:${minute}` };
  } catch { return undefined; }
}

/** Даты без времени сохраняют свой день; моменты времени относятся к локальному дню. */
export function calendarDay(value?: string, timeZone?: string): string | undefined {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const zoned = zonedParts(value, timeZone);
  if (zoned) return zoned.day;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : dateKey(date);
}

function clock(value: string, timeZone?: string) {
  const zoned = zonedParts(value, timeZone);
  if (zoned) return zoned.clock;
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function minutesOf(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function plusMinutes(time: string, minutes: number) {
  const total = Math.min(23 * 60 + 59, minutesOf(time) + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Базовая запись задачи; многодневный период разворачивается только для отображения. */
export function calendarItem(quest: Quest, timeZone?: string): CalendarItem | undefined {
  const base = quest.dueAt || quest.startsAt;
  if (!base) return undefined;
  const day = calendarDay(base, timeZone);
  if (!day) return undefined;
  const item: CalendarItem = { quest, day };
  const spanStartDay = calendarDay(quest.startsAt, timeZone);
  const spanEndDay = calendarDay(quest.dueAt, timeZone);
  if (spanStartDay && spanEndDay && spanStartDay < spanEndDay) {
    item.spanStartDay = spanStartDay;
    item.spanEndDay = spanEndDay;
    if (quest.startsAt && hasTime(quest.startsAt)) item.spanStartTime = clock(quest.startsAt, timeZone);
    if (quest.dueAt && hasTime(quest.dueAt)) item.spanEndTime = clock(quest.dueAt, timeZone);
    return item;
  }
  const startsTimed = hasTime(quest.startsAt) && quest.startsAt;
  const dueTimed = hasTime(quest.dueAt) && quest.dueAt;
  if (startsTimed && dueTimed && calendarDay(startsTimed, timeZone) === calendarDay(dueTimed, timeZone)) {
    item.start = clock(startsTimed, timeZone);
    item.end = clock(dueTimed, timeZone);
  } else if (dueTimed) {
    item.start = clock(dueTimed, timeZone);
    item.end = plusMinutes(item.start, 60);
  } else if (startsTimed) {
    item.start = clock(startsTimed, timeZone);
    item.end = plusMinutes(item.start, 60);
  }
  if (item.start && item.end && minutesOf(item.end) <= minutesOf(item.start)) {
    item.end = plusMinutes(item.start, 60);
  }
  return item;
}

export function calendarItems(quests: Quest[]): CalendarItem[] {
  return quests.filter((q) => !q.planning?.archivedAt).map((quest) => calendarItem(quest)).filter((item): item is CalendarItem => !!item);
}

export type CalendarLinkSnapshot = {
  localStart?: string;
  localDue?: string;
  localDone: boolean;
  remote: RemoteTask | null;
};

/** Точная связь не превращает внешнюю проекцию даты в отдельную карточку. */
export type CalendarIncomingTask = IncomingTask & { localQuestId?: string };

/** Старая локальная дата не должна занимать ячейку после подтверждённого ответа TickTick. */
export function reconcileCalendar(
  quests: Quest[],
  links: TickTickConnection['links'],
  snapshot: ReadonlyMap<string, CalendarLinkSnapshot>,
  cached: IncomingTask[] = [],
): { local: Quest[]; remote: CalendarIncomingTask[] } {
  const local: Quest[] = [];
  const remote: CalendarIncomingTask[] = [];
  const shadowed = new Set<string>();
  for (const quest of quests) {
    const link = links[quest.id];
    const remoteId = link?.remoteId ?? quest.tickTickTaskId;
    const record = link && snapshot.get(link.remoteId);
    if (!record || record.localStart !== quest.startsAt || record.localDue !== quest.dueAt || record.localDone !== quest.done) {
      local.push(quest);
      if (remoteId && calendarItem(quest)) shadowed.add(remoteId);
      continue;
    }
    // Подтверждённое снятие даты или удаление тоже перекрывает старый кэш.
    shadowed.add(link.remoteId);
    const task = record.remote;
    if (!task || (task.status ?? 0) < 0) continue;
    const fields = remoteFields(task);
    const localDates = remoteFields({ ...task, startDate: quest.startsAt, dueDate: quest.dueAt });
    if (localDates.startsAt === fields.startsAt && localDates.dueAt === fields.dueAt && quest.done === (task.status === 2)) {
      local.push(quest);
    } else {
      remote.push({ remote: task, projectId: task.projectId, sphere: quest.sphere, localQuestId: quest.id });
    }
  }
  return { local, remote: [...remote, ...cached.filter(item => !shadowed.has(item.remote.id))] };
}

/** Датированные входящие TickTick как read-only записи календаря; связанные задачи сюда не дублируются. */
export function tickTickCalendarItems(incoming: IncomingTask[]): CalendarItem[] {
  return incoming.flatMap(({ remote, sphere }) => {
    const fields = remoteFields(remote);
    const quest: Quest = {
      id: `ticktick:${remote.id}`,
      name: remote.title,
      sphere,
      xp: 0,
      done: remote.status === 2,
      difficulty: 'Medium',
      startsAt: fields.startsAt,
      dueAt: fields.dueAt,
      notes: fields.notes,
      priority: fields.priority,
      tickTickRepeatFlag: fields.tickTickRepeatFlag,
    };
    const item = calendarItem(quest, remote.timeZone ?? undefined);
    return item ? [{ ...item, source: 'ticktick' as const, remoteId: remote.id }] : [];
  });
}

/** Показываем связанную запись один раз по точному ID, даже если внешняя копия осталась в кэше. */
export function mergeCalendarItems(quests: Quest[], incoming: IncomingTask[]): CalendarItem[] {
  const local = calendarItems(quests);
  const seen = new Set(local.flatMap(({ quest }) => quest.tickTickTaskId ? [quest.tickTickTaskId] : []));
  // QuestBoard передаёт подтверждённые записи раньше внешнего кэша.
  const external = tickTickCalendarItems(incoming).filter(({ remoteId }) => {
    if (!remoteId || seen.has(remoteId)) return false;
    seen.add(remoteId);
    return true;
  });
  return [...local, ...external];
}

export function itemsForDay(items: CalendarItem[], day: string): CalendarItem[] {
  return items
    .filter((item) => item.day === day)
    .sort((a, b) => {
      if (!!a.start !== !!b.start) return a.start ? 1 : -1;
      return (a.start ?? '').localeCompare(b.start ?? '') || a.quest.name.localeCompare(b.quest.name, 'ru');
    });
}

/** Сегменты диапазона только для рисования календаря; XP и исходная задача не дублируются. */
export function calendarSegmentsForDay(items: CalendarItem[], day: string): CalendarItem[] {
  return items
    .flatMap<CalendarItem>((item) => {
      if (!item.spanStartDay || !item.spanEndDay) return item.day === day ? [item] : [];
      if (day < item.spanStartDay || day > item.spanEndDay) return [];
      const spanPart: NonNullable<CalendarItem['spanPart']> = day === item.spanStartDay ? 'start' : day === item.spanEndDay ? 'end' : 'middle';
      return [{
        ...item,
        day,
        spanPart,
      }];
    })
    .sort((a, b) => {
      if (!!a.start !== !!b.start) return a.start ? 1 : -1;
      return (a.start ?? '').localeCompare(b.start ?? '') || a.quest.name.localeCompare(b.quest.name, 'ru');
    });
}

/** Пересекающиеся блоки делят ширину колонки до первого свободного промежутка. */
export function timedColumnsForDay(items: CalendarItem[], day: string, minimumMinutes = 0) {
  type Block = {item: CalendarItem; lane: number; lanes: number};
  const blocks: Block[] = [];
  let groupStart = 0;
  let ends: number[] = [];
  function finishGroup() {
    for (let i = groupStart; i < blocks.length; i++) blocks[i].lanes = ends.length;
    groupStart = blocks.length;
    ends = [];
  }
  for (const item of calendarSegmentsForDay(items, day)) {
    if (!item.start || !item.end) continue;
    const start = minutesOf(item.start);
    if (ends.every(end => end <= start)) finishGroup();
    const available = ends.findIndex(end => end <= start);
    const lane = available < 0 ? ends.length : available;
    ends[lane] = Math.max(minutesOf(item.end), start + minimumMinutes);
    blocks.push({item, lane, lanes: 1});
  }
  finishGroup();
  return blocks;
}

/** Все открытые задачи (0.89.14): счётчик «Мои задачи» в меню — без выполненных, «не буду делать» и архива. */
export function openTaskCount(quests: Quest[]) {
  return quests.filter((q) => !q.done && !q.wontDo && !q.planning?.archivedAt).length;
}

export function questsForCalendarDay(quests: Quest[], day: string, ownerId?: string): Quest[] {
  const scheduled = quests.filter(q => !q.wontDo && (!ownerId || !q.ownerId || q.ownerId === ownerId));
  return itemsForDay(calendarItems(scheduled), day).map(item => item.quest);
}

export function questReward(quest: Quest) {
  return quest.sourceType === 'USER_CREATED'
    ? difficulties[quest.difficulty as keyof typeof difficulties] ?? quest.xp
    : quest.xp;
}

/** Сводка дня: сколько задач, сколько выполнено и сколько XP. */
export function daySummary(items: CalendarItem[], day: string) {
  const own = items.filter((item) => item.day === day && !item.quest.wontDo);
  const done = own.filter((item) => item.quest.done);
  const plan = own.reduce((sum, item) => sum + questReward(item.quest), 0);
  const earned = done.reduce((sum, item) => sum + questReward(item.quest), 0);
  return {
    count: own.length,
    done: done.length,
    plan,
    earned,
    percent: own.length ? Math.round((done.length / own.length) * 100) : 0,
  };
}

/** Ближайшая невыполненная задача: сегодня после текущего времени или в следующие дни. */
export function nextItem(items: CalendarItem[], now: Date): CalendarItem | undefined {
  const today = dateKey(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  return items
    .filter((item) => {
      if (item.quest.done || item.quest.wontDo) return false;
      if (item.day > today) return true;
      if (item.day < today) return false;
      return !item.start || minutesOf(item.start) > minutes;
    })
    .sort((a, b) => a.day.localeCompare(b.day) || (a.start ?? '99').localeCompare(b.start ?? '99'))[0];
}

/** Нагрузка недели: количество задач по дням с понедельника. */
export function weekLoad(items: CalendarItem[], anchor: string) {
  const start = mondayOf(anchor);
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(start, i);
    return { day, count: items.filter((item) => item.day === day && !item.quest.wontDo).length };
  });
}

export function minutesUntil(item: CalendarItem, now: Date): number | undefined {
  if (item.day !== dateKey(now) || !item.start) return undefined;
  return minutesOf(item.start) - (now.getHours() * 60 + now.getMinutes());
}
