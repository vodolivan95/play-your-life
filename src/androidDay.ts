import type { GameState, Quest } from './game.ts';
import { addDays, calendarItem, calendarItems, calendarSegmentsForDay, minutesOf } from './tasksCalendar.ts';
import { updateTaskSettings } from './taskSettings.ts';

export const time = (n: number) => [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':');
export const duration = (m: number) => m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч' + (m % 60 ? ' ' + m % 60 + ' мин' : '');
export function dayItems(tasks: Quest[], day: string) {
  return calendarSegmentsForDay(calendarItems(tasks.filter(q => !q.wontDo)), day).map(item => {
    const {quest: q, spanPart} = item;
    if (spanPart) {
      if (!item.spanStartTime && !item.spanEndTime) return item;
      return {...item, start: spanPart === 'start' ? item.spanStartTime ?? '00:00' : '00:00',
        end: spanPart === 'end' ? item.spanEndTime ?? '24:00' : '24:00'};
    }
    // Календарь выделяет час под одиночную отметку. Не выдаём его за введённое окончание.
    const single = !q.startsAt?.includes('T') || !q.dueAt?.includes('T') || q.startsAt === q.dueAt;
    if (single && item.start) return {...item, end:time(Math.min(1440, minutesOf(item.start) + (q.estimateMinutes || 60)))};
    return item;
  }).filter(item => item.spanPart !== 'end' || item.end !== '00:00').sort((a,b) => (a.start ?? '99').localeCompare(b.start ?? '99'));
}
export type DayItem = ReturnType<typeof dayItems>[number];
export function rangeLabel(item: DayItem) {
  if (!item.start) return 'Без времени';
  const q = item.quest;
  if (!item.spanPart && (!q.startsAt?.includes('T') || !q.dueAt?.includes('T') || q.startsAt === q.dueAt))
    return q.startsAt?.includes('T') ? 'с ' + item.start : item.start;
  return item.start + '–' + item.end;
}
export function freeHours(items: DayItem[]) {
  return Array.from({length:24}, (_, h) => h * 60).filter(m => !items.some(i =>
    i.start && i.end && minutesOf(i.start) < m + 60 && minutesOf(i.end) > m));
}
export function interval(day: string, start: number, end: number) {
  if (start < 0 || start >= end || end > 1440) throw new Error('Проверь время задачи.');
  const startsAt = day + 'T' + time(start);
  const dueAt = end === 1440 ? addDays(day, 1) + 'T00:00' : day + 'T' + time(end);
  if ([startsAt, dueAt].some(s => {
    const d = new Date(s);
    return time(d.getHours() * 60 + d.getMinutes()) !== s.slice(11);
  })) throw new Error('Такого времени нет в выбранном часовом поясе.');
  return {startsAt, dueAt};
}
export function endsAtMidnight(q: Quest, day: string) {
  const item=calendarItem(q);
  return item?.spanStartDay===day && item.spanEndDay===addDays(day,1) && item.spanEndTime==='00:00' && !!item.spanStartTime;
}
export function adjustTime(state: GameState, owner: string, q: Quest, day: string, start: number, end: number, resize=false) {
  const current = state.quests.find(t => t.id === q.id);
  if (!current || (current.ownerId && current.ownerId !== owner) || current.done || current.wontDo ||
      current.planning?.archivedAt || current.startsAt !== q.startsAt || current.dueAt !== q.dueAt ||
      (calendarItem(current)?.spanStartDay && !endsAtMidnight(current,day))) throw new Error('Задача изменилась. Проверь расписание.');
  const patch=interval(day,start,end);
  if (!resize && !q.startsAt?.includes('T')) return updateTaskSettings(state,q.id,{dueAt:patch.startsAt});
  if (!resize && !q.dueAt?.includes('T')) return updateTaskSettings(state,q.id,{startsAt:patch.startsAt});
  if (!resize && q.startsAt===q.dueAt) return updateTaskSettings(state,q.id,{...patch,dueAt:patch.startsAt});
  return updateTaskSettings(state, q.id, patch);
}
