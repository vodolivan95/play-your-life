import type { Quest } from './game.ts';

export type RepeatRule = { every: number; weekdays?: number[]; until?: string; count?: number };
export type RepeatAnchor = { startsAt?: string; dueAt?: string };
const key = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const date = (day: string) => new Date(day+'T12:00:00');
const dayOf = (value: string) => value.length === 10 ? value : key(new Date(value));
const add = (day: string, n: number) => {const d=date(day); d.setDate(d.getDate()+n); return key(d);};
const distance = (a: string,b: string) => Math.round((Date.parse(b)-Date.parse(a))/86400000);
const validDay = (v: unknown): v is string => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function validRepeatRule(v: unknown): v is RepeatRule | undefined {
  if(v===undefined) return true;
  if(!v || typeof v!=='object' || Array.isArray(v)) return false;
  const r=v as RepeatRule;
  return Number.isInteger(r.every) && r.every>=1 && r.every<=365
    && (r.weekdays===undefined || (Array.isArray(r.weekdays) && r.weekdays.length>=1 && r.weekdays.length<=7 && new Set(r.weekdays).size===r.weekdays.length && r.weekdays.every(n=>Number.isInteger(n)&&n>=0&&n<=6)))
    && (r.until===undefined || validDay(r.until))
    && (r.count===undefined || (Number.isInteger(r.count)&&r.count>=1&&r.count<=10000))
    && !(r.until && r.count!==undefined);
}
export function validRepeatAnchor(v: unknown): boolean {
  if(v===undefined) return true;
  if(!v || typeof v!=='object' || Array.isArray(v)) return false;
  const a=v as RepeatAnchor;
  return !!(a.startsAt||a.dueAt) && [a.startsAt,a.dueAt].every(s=>s===undefined || (typeof s==='string'&&Number.isFinite(Date.parse(s))));
}
export function repeatRoot(quests: readonly Quest[], quest: Quest): Quest {
  const byId=new Map(quests.map(q=>[q.id,q])); const seen=new Set([quest.id]);
  let root=quest;
  while(root.repeatParentId && !seen.has(root.repeatParentId)) {
    const parent=byId.get(root.repeatParentId); if(!parent) break;
    seen.add(parent.id); root=parent;
  }
  return root;
}
export function repeatIndex(quests: readonly Quest[], quest: Quest): number {
  if(quest.repeatSequence!==undefined) return quest.repeatSequence;
  const byId=new Map(quests.map(q=>[q.id,q])); const seen=new Set([quest.id]); let n=0, q=quest;
  while(q.repeatParentId&&!seen.has(q.repeatParentId)) {
    const parent=byId.get(q.repeatParentId); if(!parent) break;
    seen.add(parent.id); n++; q=parent;
    if(q.repeatSequence!==undefined) return n+q.repeatSequence;
  }
  return n;
}
export function occurrenceDay(base: string, repeat: NonNullable<Quest['repeat']>, sequence: number, rule?: RepeatRule): string {
  const every=rule?.every??1;
  if(repeat==='daily') return add(base,sequence*every);
  if(repeat==='monthly') {
    const d=date(base), day=d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+sequence*every);
    const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(); d.setDate(Math.min(day,last)); return key(d);
  }
  if(repeat==='weekly'&&!rule?.weekdays) return add(base,sequence*every*7);
  const selected=repeat==='weekdays'?[1,2,3,4,5]:rule!.weekdays!;
  // Weeks start Monday; selected weekdays occur only in active weeks.
  const monday=add(base,-((date(base).getDay()+6)%7));
  if(sequence===0)return base;
  const offsets=selected.map(n=>(n+6)%7).sort((a,b)=>a-b);
  const remaining=offsets.filter(n=>n>distance(monday,base));
  if(sequence<=remaining.length)return add(monday,remaining[sequence-1]);
  const index=sequence-remaining.length-1;
  return add(monday,(Math.floor(index/offsets.length)+1)*every*7+offsets[index%offsets.length]);
}
function shift(value: string|undefined, delta: number): string|undefined {
  if(!value) return undefined;
  if(value.length===10) return add(value,delta);
  const d=new Date(value); d.setDate(d.getDate()+delta);
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? d.toISOString() : key(d)+value.slice(10);
}
export function nextOccurrence(root: Quest, sequence: number, fallback: string): {day:string; startsAt?:string; dueAt?:string}|undefined {
  const repeat=root.repeat; if(!repeat || !Number.isSafeInteger(sequence) || sequence<1 || sequence>100000) return undefined;
  const anchor=root.repeatAnchor??root;
  const startsAt=anchor.startsAt, dueAt=anchor.dueAt;
  const base=startsAt?dayOf(startsAt):dueAt?dayOf(dueAt):fallback;
  const rule=root.repeatRule;
  if(rule?.count!==undefined && sequence>=rule.count) return undefined;
  const day=occurrenceDay(base,repeat,sequence,rule);
  if(rule?.until && day>rule.until) return undefined;
  const delta=distance(base,day);
  return {day,startsAt:shift(startsAt,delta),dueAt:shift(dueAt,delta)??(!startsAt?day:undefined)};
}
