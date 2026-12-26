import type { Quest } from './game.ts';
import { addDays, calendarDay, calendarItem, mondayOf } from './tasksCalendar.ts';

export const taskStatusFilters = [
  ['today', 'Сегодня'], ['overdue', 'Просрочено'], ['completed', 'Выполнено'], ['undated', 'Не запланировано'],
] as const;
export type TaskStatusFilter = typeof taskStatusFilters[number][0];

export function taskOverdueDay(quest: Quest, timeZone?: string) {
  return calendarDay(quest.deadlineAt, timeZone) ?? calendarItem(quest, timeZone)?.day;
}

/** Общие правила списка, проекта и инструментов календаря. Интервал включает оба конца. */
export function matchesTaskStatus(quest: Quest, status: TaskStatusFilter, today: string, timeZone?: string): boolean {
  if (quest.wontDo || quest.planning?.archivedAt) return false;
  if (status === 'completed') return quest.done;
  if (quest.done) return false;
  if (status === 'overdue') {
    const day = taskOverdueDay(quest, timeZone);
    return !!day && day < today;
  }
  const item = calendarItem(quest, timeZone);
  if (status === 'undated') return !item;
  return !!item && (item.spanStartDay ?? item.day) <= today && today <= (item.spanEndDay ?? item.day);
}

/** Выполнения за выбранную неделю в часовом поясе устройства, включая обе границы. */
export function completedInWeek(quests: Quest[], today: string): Quest[] {
  const start = mondayOf(today);
  const end = addDays(start, 6);
  return quests.filter((q) => {
    const day = calendarDay(q.completedAt);
    return q.done && !q.wontDo && !q.planning?.archivedAt && !!day && day >= start && day <= end;
  });
}

/** Группы дневного списка; отсутствие даты сохраняет прежнее поведение «Сегодня». */
export function todayTaskGroups(quests: Quest[], today: string) {
  const day = (q: Quest) => calendarItem(q)?.day;
  const active = quests.filter((q) => !q.done && !q.wontDo && !q.planning?.archivedAt);
  const pinnedFirst = (a: Quest, b: Quest) => Number(!!b.pinned) - Number(!!a.pinned);
  return {
    overdue: active.filter((q) => !!day(q) && day(q)! < today)
      .sort((a, b) => pinnedFirst(a, b) || day(a)!.localeCompare(day(b)!)),
    today: active.filter((q) => !day(q) || day(q) === today).sort(pinnedFirst),
    done: quests.filter((q) => q.done && !q.wontDo && !q.planning?.archivedAt && calendarDay(q.completedAt) === today),
  };
}
