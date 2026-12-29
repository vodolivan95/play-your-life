import { spheres, type Goal, type Quest, type TaskLabel } from './game.ts';
import { addDays, minutesOf, type CalendarItem } from './tasksCalendar.ts';
import { matchesTaskStatus, taskOverdueDay } from './taskSummary.ts';
import { reminderPlan } from './taskReminders.ts';

export const emptySearch = {
  query: '', source: '', status: '', sphere: '', project: '', stage: '', label: '', priority: '',
  timing: '', period: '', from: '', to: '', reminder: '', repeating: false, pinned: false,
  checklist: false, deadline: false, pending: false,
};
export type CalendarSearch = typeof emptySearch;
export function isSavedSearch(value: unknown): value is CalendarSearch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = value as Record<string,unknown>;
  return Object.keys(fields).length === Object.keys(emptySearch).length && Object.entries(emptySearch).every(([key,v])=>{
    const current = fields[key];
    return typeof current===typeof v && (typeof current!=='string' || current.length<=256);
  });
}
export const agendaDefaults = {
  sort: 'time', group: 'none', compact: false, notes: false, priorityColors: false,
  doneLast: true, start: '08:00', end: '20:00', gap: '30',
};
export type AgendaSettings = typeof agendaDefaults;
export function isAgendaSettings(value: unknown): value is AgendaSettings {
  if (!value || typeof value !== 'object') return false;
  const v = value as AgendaSettings;
  return Object.entries(agendaDefaults).every(([key, def]) => typeof v[key as keyof AgendaSettings] === typeof def)
    && ['time','priority','name','estimate','pin'].includes(v.sort)
    && ['none','project','sphere','time','label'].includes(v.group)
    && [v.start,v.end].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    && v.start < v.end && ['15','30','45','60','90','120'].includes(v.gap);
}

export const priority = (q: Quest) => q.priority === 'high' && q.planning?.urgent ? 'critical' : q.priority || 'normal';
export const priorityNames = { critical: 'Критичный', high: 'Высокий', normal: 'Обычный', low: 'Низкий' };
const rank = { critical: 0, high: 1, normal: 2, low: 3 };
export const priorityColor = (q: Quest) => ({critical:'#ff506c',high:'#ff9d39',normal:'#459fff',low:'#67c99a'})[priority(q)];
const normalize = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
export const startDay = (item: CalendarItem) => item.spanStartDay || item.day;
export const endDay = (item: CalendarItem) => item.spanEndDay || item.day;
export const activeTask = (task: Quest) => !task.done && !task.wontDo && !task.planning?.archivedAt;
export type AgendaContext = {goals: Goal[]; labels: TaskLabel[]; pending?: ReadonlySet<string>};
const sphereName = (q: Quest) => spheres.find(s=>s.id===q.sphere)?.name || 'Без сферы';
export function findEvents(items: CalendarItem[], f: CalendarSearch, ctx: AgendaContext, today: string, now: Date) {
  const words = (normalize(f.query).match(/-?"[^"]+"|\S+/g) || []).map(s=>s.replaceAll('"',''));
  const goals = new Map(ctx.goals.map(g=>[g.id,g]));
  const labels = new Map(ctx.labels.map(l=>[l.id,l.name]));
  const tomorrow = addDays(today,1);
  const last = addDays(today,6);
  return items.filter(i=>{
    const q = i.quest;
    const goal = q.goalId ? goals.get(q.goalId) : undefined;
    if (f.source && f.source !== (i.source === 'ticktick' ? 'remote' : q.tickTickSharedAt ? 'linked' : 'local')) return false;
    if (f.status && f.status !== (q.wontDo ? 'skip' : q.done ? 'done' : 'open')) return false;
    if (f.sphere && (f.sphere==='sport-health' ? !['sport','health'].includes(q.sphere) : f.sphere!==q.sphere)) return false;
    if (f.project && (f.project==='-' ? !!goal : f.project!==q.goalId)) return false;
    if (f.stage && f.stage!==q.stageId) return false;
    if (f.label && (f.label==='-' ? !!q.labelId : f.label!==q.labelId)) return false;
    if (f.priority && f.priority!==priority(q)) return false;
    if (f.timing && f.timing!==(i.spanStartDay ? 'span' : i.start ? 'clock' : 'all')) return false;
    if (f.repeating && !q.repeat && !q.tickTickRepeatFlag) return false;
    if (f.checklist && !q.subtasks?.some(t=>!t.done)) return false;
    if (f.pinned && !q.pinned) return false;
    if (f.pending && !ctx.pending?.has(q.id)) return false;
    if (f.deadline && !q.deadlineAt) return false;
    if (f.reminder && (i.source==='ticktick' || !!reminderPlan(q).offsets.length !== (f.reminder==='yes'))) return false;
    const a = startDay(i), b = endDay(i);
    switch (f.period) {
      case 'custom': if ((f.to && f.from > f.to) || b < f.from || (f.to && a > f.to)) return false; break;
      case 'today': if (a>today || b<today) return false; break;
      case 'tomorrow': if (a>tomorrow || b<tomorrow) return false; break;
      case 'week': if (a>last || b<today) return false; break;
      case 'past': if (a>=today || b<addDays(today,-7)) return false; break;
      case 'late': if (i.source === 'ticktick' ? b >= today || !activeTask(q) : !matchesTaskStatus(q, 'overdue', today)) return false; break;
      case 'next24': case 'last24': {
        const stamp = q.startsAt?.includes('T') ? q.startsAt : q.dueAt;
        if (!stamp?.includes('T')) return false;
        const delta = Date.parse(stamp)-now.getTime();
        if (f.period==='next24' ? !(delta>=0 && delta<86400000) : !(delta<0 && delta>=-86400000)) return false;
      }
    }
    if (!words.length) return true;
    const text = normalize([q.name,q.notes,goal?.name,goal?.stages?.find(s=>s.id===q.stageId)?.name,
      sphereName(q),labels.get(q.labelId || ''),...(q.subtasks||[]).map(t=>t.title)].join(' '));
    return words.every(w=>w.startsWith('-') && w.length>1 ? !text.includes(w.slice(1)) : text.includes(w));
  });
}

export function agendaGroups(list: CalendarItem[], prefs: AgendaSettings, ctx: AgendaContext) {
  const groups = new Map<string,CalendarItem[]>();
  for (const i of list) {
    const q = i.quest;
    let key = '';
    if (prefs.group==='sphere') key = sphereName(q);
    if (prefs.group==='project') key = ctx.goals.find(g=>g.id===q.goalId)?.name || 'Без проекта';
    if (prefs.group==='label') key = ctx.labels.find(l=>l.id===q.labelId)?.name || 'Без метки';
    if (prefs.group==='time') {
      const t = i.start || (i.spanPart==='start' && i.spanStartTime);
      key = !t ? 'Весь день' : t<'05:00' ? 'До рассвета' : t<'12:00' ? 'Утро' : t<'18:00' ? 'День' : t<'23:00' ? 'Вечер' : 'Ночь';
    }
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(i);
  }
  for (const items of groups.values()) items.sort(({quest:a},{quest:b})=>{
    if (prefs.doneLast && activeTask(a)!==activeTask(b)) return activeTask(a) ? -1 : 1;
    switch (prefs.sort) {
      case 'name': return a.name.localeCompare(b.name,'ru',{numeric:true});
      case 'priority': return rank[priority(a)]-rank[priority(b)];
      case 'estimate': return (a.estimateMinutes || Infinity)-(b.estimateMinutes || Infinity) || 0;
      case 'pin': return Number(!!b.pinned)-Number(!!a.pinned);
      default: return 0;
    }
  });
  return [...groups];
}
export const clockText = (m: number) => String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');

// Use the full calendar for availability. Hiding a project must never create a free slot.
export function availability(all: CalendarItem[], day: string, prefs: AgendaSettings, today: string, now: Date) {
  const intervals = all.flatMap(i=>{
    if (!activeTask(i.quest) || startDay(i)>day || endDay(i)<day) return [];
    if (i.spanStartDay && !i.spanStartTime && !i.spanEndTime) return [];
    if (!i.start && !i.spanStartDay) return [];
    const start = i.spanStartDay ? day===i.spanStartDay && i.spanStartTime ? minutesOf(i.spanStartTime) : 0 : minutesOf(i.start!);
    const end = i.spanEndDay ? day===i.spanEndDay && i.spanEndTime ? minutesOf(i.spanEndTime) : 1440 : minutesOf(i.end!);
    return end>start ? [{i,start,end}] : [];
  }).sort((a,b)=>a.start-b.start);
  const from = minutesOf(prefs.start), until = minutesOf(prefs.end);
  let cursor = day<today ? until : Math.max(from,day===today ? now.getHours()*60+now.getMinutes()+1 : 0);
  const gaps: {start:number;end:number}[] = [];
  const conflicts = new Set<CalendarItem>();
  let longest: typeof intervals[number] | undefined;
  let busy = 0, occupied = from;
  function add(stop: number) {
    const end = Math.min(until,stop);
    if (end-cursor>=Number(prefs.gap)) gaps.push({start:cursor,end});
  }
  for (const block of intervals) {
    if (longest && longest.end>block.start) {conflicts.add(longest.i);conflicts.add(block.i);}
    if (!longest || longest.end<block.end) longest = block;
    busy += Math.max(0,Math.min(until,block.end)-Math.max(occupied,block.start));
    occupied = Math.max(occupied,block.end);
    add(block.start);
    cursor = Math.max(cursor,block.end);
  }
  add(until);
  return {gaps,conflicts:[...conflicts],busy};
}
export function backlog(quests: Quest[], today: string, late: boolean, query: string) {
  return quests.filter(q=>{
    return matchesTaskStatus(q, late ? 'overdue' : 'undated', today) && normalize(q.name).includes(normalize(query.trim()));
  }).sort((a,b)=>rank[priority(a)]-rank[priority(b)] || (taskOverdueDay(a)||'').localeCompare(taskOverdueDay(b)||''));
}
