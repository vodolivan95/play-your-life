import { spheres, type GameState, type Quest } from './game.ts';
import { addDays, calendarDay, calendarItem } from './tasksCalendar.ts';
import { reminderPlan } from './taskReminders.ts';
import { pluralDays } from './goalsOverview.ts';

const extraFilters = { pinned: false, workflow: '', blocked: '', time: '', deadlineRange: '', stage: '', review: false, from: '', to: '' };
export const initialList = {
  source: 'all', sort: 'pinned', completed: false, query: '', period: '', sphere: '', project: '', label: '',
  priority: '', length: '', reminder: '', repeating: false, checklist: false, deadline: false, flat: false, ...extraFilters,
};
export type SmartList = typeof initialList;
export type Preset = { name: string; filters: SmartList };
export function isPresets(value: unknown): value is Preset[] {
  return Array.isArray(value) && value.length <= 20 && value.every(p =>
    typeof p?.name === 'string' && p.name.trim().length && p.name.length <= 32 &&
    Object.entries(initialList).every(([key, v]) =>
      (Object.hasOwn(extraFilters, key) && p.filters?.[key] === undefined) ||
      (typeof p.filters?.[key] === typeof v && (typeof v !== 'string' || p.filters[key].length <= 256))));
}

const normalize = (text: string) => text.toLowerCase().replace(/ё/g, 'е');
function level(q: Quest) {
  return q.priority === 'high' && q.planning?.urgent ? 'critical' : q.priority ?? 'normal';
}
const ranks = { critical: 0, high: 1, normal: 2, low: 3 };
function deadlineStamp(q: Quest) {
  const d = q.deadlineAt;
  return d ? Date.parse(d.length === 10 ? d + 'T23:59:59.999' : d) : Number.MAX_SAFE_INTEGER;
}
export function deadlineText(q: Quest, today: string) {
  const d = calendarDay(q.deadlineAt);
  if (!d || q.done || q.wontDo) return '';
  const days = (Date.parse(d) - Date.parse(today)) / 86400000;
  if (!days) return 'Дедлайн сегодня';
  return days < 0 ? 'Дедлайн прошёл ' + pluralDays(-days) + ' назад' : 'До дедлайна ' + pluralDays(days);
}

// 'quests' is already scoped by QuestBoard. Never use a saved result set as a task source.
export function smartTasks(quests: Quest[], state: Pick<GameState, 'goals' | 'taskLabels'>, filters: SmartList, today: string) {
  const goals = new Map(state.goals.map(g => [g.id, g]));
  const labels = new Map(state.taskLabels?.map(l => [l.id, l.name]));
  const words = normalize(filters.query).match(/-?"[^"]+"|\S+/g) ?? [];
  const completed = new Set(quests.filter(q => q.done).map(q => q.id));
  const tomorrow = addDays(today, 1);
  const last = addDays(today, 6);
  const rows = quests.flatMap(q => {
    if (q.planning?.archivedAt || (!filters.completed && (q.done || q.wontDo))) return [];
    if (filters.source !== 'all' && !!q.tickTickSharedAt !== (filters.source === 'ticktick')) return [];
    const goal = q.goalId ? goals.get(q.goalId) : undefined;
    if (filters.sphere && filters.sphere !== q.sphere) return [];
    if (filters.project === '-' ? !!goal : filters.project && filters.project !== q.goalId) return [];
    if (filters.pinned && !q.pinned) return [];
    if (filters.review && !q.planning?.needsReview) return [];
    if (filters.workflow && (q.done || q.wontDo || (q.planning?.workflow ?? 'planned') !== filters.workflow)) return [];
    if (filters.blocked && !!q.planning?.dependencyIds?.some(id => !completed.has(id)) !== (filters.blocked === 'yes')) return [];
    if (filters.stage && q.stageId !== filters.stage) return [];
    if (filters.deadlineRange) {
      const by = calendarDay(q.deadlineAt);
      if (!by || q.done || q.wontDo) return [];
      if (filters.deadlineRange === 'late' && by >= today) return [];
      if (filters.deadlineRange === 'today' && by !== today) return [];
      if (filters.deadlineRange === 'week' && (by < today || by > last)) return [];
    }
    if (filters.label === '-' ? !!q.labelId : filters.label && filters.label !== q.labelId) return [];
    if (filters.priority && filters.priority !== level(q)) return [];
    if (filters.length === '-' ? !!q.estimateMinutes : filters.length && (!q.estimateMinutes || q.estimateMinutes > +filters.length)) return [];
    if (filters.repeating && !q.repeat && !q.tickTickRepeatFlag) return [];
    if (filters.checklist && !q.subtasks?.some(item => !item.done)) return [];
    if (filters.deadline && !q.deadlineAt) return [];
    if (filters.reminder) {
      const plan = reminderPlan(q);
      if (!!(plan.base && plan.offsets.length) !== (filters.reminder === 'yes')) return [];
    }
    const item = calendarItem(q);
    const start = item?.spanStartDay ?? item?.day;
    const end = item?.spanEndDay ?? item?.day;
    if (filters.time) {
      const stamp = q.startsAt?.includes('T') ? q.startsAt : q.dueAt;
      const hour = stamp?.includes('T') ? new Date(stamp).getHours() : undefined;
      const bucket = hour === undefined ? 'none' : hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'day' : hour < 23 ? 'evening' : 'night';
      if (bucket !== filters.time) return [];
    }
    switch (filters.period) {
      case 'custom':
        if (!start || !end || (filters.from && end < filters.from) || (filters.to && start > filters.to)
          || (filters.from && filters.to && filters.to < filters.from)) return [];
        break;
      case 'none': if (item) return []; break;
      case 'late': if (!end || end >= today || q.done || q.wontDo) return []; break;
      case 'week': if (!start || !end || start > last || end < today) return []; break;
      case 'today':
      case 'tomorrow': {
        const d = filters.period === 'today' ? today : tomorrow;
        if (!start || !end || start > d || end < d) return [];
      }
    }
    if (words.length) {
      const haystack = normalize([q.name, q.notes, goal?.name, goal?.stages?.find(s => s.id === q.stageId)?.name,
        spheres.find(s => s.id === q.sphere)?.name, labels.get(q.labelId ?? ''), ...(q.subtasks?.map(s => s.title) ?? [])].join(' '));
      if (!words.every(word => {
        const excluded = word.startsWith('-') && word.length > 1;
        const term = (excluded ? word.slice(1) : word).replace(/^"|"$/g, '');
        return haystack.includes(term) !== excluded;
      })) return [];
    }
    return [{ q, time: (start ?? '9999-12-31') + (item?.spanStartTime ?? item?.start ?? '24:00') }];
  });
  rows.sort((a, b) => {
    switch (filters.sort) {
      case 'time': return a.time.localeCompare(b.time);
      case 'priority': return ranks[level(a.q)] - ranks[level(b.q)] || a.time.localeCompare(b.time);
      case 'estimate': return (a.q.estimateMinutes ?? 43201) - (b.q.estimateMinutes ?? 43201);
      case 'deadline': return deadlineStamp(a.q) - deadlineStamp(b.q);
      case 'manual': return 0;
      default: return Number(!!b.q.pinned) - Number(!!a.q.pinned);
    }
  });
  return rows.map(({ q }) => q);
}
