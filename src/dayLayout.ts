import type { CalendarItem } from './tasksCalendar.ts';

export const longModes = {
  auto: ['Авто','По загрузке дня'], column: ['Колонка','Отдельно от встреч'],
  background: ['Фон','Задачи поверх фона'], rail: ['Полоса','У шкалы времени'],
  pin: ['Закрепить','Над сеткой часов'],
};
export type LongMode = keyof typeof longModes;
export const dayDefaults = {
  height: 32, step: 30, from: 7, until: 22, fold: false, compactGaps: false, allDay: 'auto',
  current: true, done: 'dim', zoom: true, long: 'auto' as LongMode, threshold: 3, opacity: 20,
  caption: true, overlap: 'auto', limit: 3, warn: true, countBackground: false,
  overrides: {} as Record<string, LongMode>, assignee: '', shared: false,
};
export type DayPrefs = typeof dayDefaults;
export function isDayPrefs(value: unknown): value is DayPrefs {
  if (!value || typeof value !== 'object') return false;
  const p = value as DayPrefs;
  return Object.entries(dayDefaults).every(([k,v])=>typeof p[k as keyof DayPrefs]===typeof v)
    && [p.from,p.until,p.height,p.opacity].every(Number.isInteger)
    && p.from>=0 && p.until<=24 && p.from<p.until && p.height>=24 && p.height<=150
    && p.opacity>=5 && p.opacity<=80 && [15,30,60].includes(p.step)
    && ['auto','always','hide'].includes(p.allDay) && ['show','dim','hide'].includes(p.done)
    && ['auto','parallel','cascade','group'].includes(p.overlap)
    && [2,3,4,6,8].includes(p.threshold) && [2,3,4].includes(p.limit)
    && Object.hasOwn(longModes,p.long) && !!p.overrides && !Array.isArray(p.overrides)
    && Object.values(p.overrides).every(mode=>Object.hasOwn(longModes,mode));
}
export const clock = (m:number) => [Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':');
export const minute = (t:string) => Number(t.slice(0,2))*60+Number(t.slice(3,5));
export const duration = (m:number) => [Math.floor(m/60) ? Math.floor(m/60)+' ч' : '',m%60 ? m%60+' мин' : ''].filter(Boolean).join(' ') || '0 мин';
export type Block = {item: CalendarItem; start:number; end:number; mode:LongMode};
export const touches = (a:{start:number;end:number},b:{start:number;end:number})=>a.start<b.end && b.start<a.end;
export function dayBlocks(list: CalendarItem[],p:DayPrefs) {
  const blocks = list.flatMap<Block>(item=>{
    if (!item.start || !item.end) return [];
    const start=minute(item.start), end=Math.max(start+1,minute(item.end));
    const key=item.quest.id;
    const mode=Object.hasOwn(p.overrides,key) ? p.overrides[key] : end-start>=p.threshold*60 ? p.long : 'column';
    return [{item,start,end,mode}];
  }).sort((a,b)=>a.start-b.start || b.end-a.end);
  for(const block of blocks) {
    if(block.mode!=='auto') continue;
    const count=blocks.filter(b=>b!==block && touches(block,b)).length;
    block.mode=count>1?'rail':count?'background':'column';
  }
  return blocks;
}
// Одна шкала для линий, жестов, времени создания и обратного пересчёта координат.
export function dayScale(blocks:Block[],p:DayPrefs) {
  const y=[0];
  for(let h=0;h<24;h++){
    const empty=!blocks.some(b=>b.mode==='column' && touches(b,{start:h*60,end:(h+1)*60}));
    const night=p.fold && (h<p.from || h>=p.until);
    y.push(y[h]+(night && empty ? 9 : empty && p.compactGaps ? 18 : p.height));
  }
  function position(m:number) {
    const h=Math.min(23,Math.max(0,Math.floor(m/60)));
    return y[h]+(y[h+1]-y[h])*(Math.max(0,Math.min(1440,m))/60-h);
  }
  function time(px:number) {
    const h=y.findIndex(v=>v>px)-1;
    return px<=0 ? 0 : h<0 ? 1440 : 60*(h+(px-y[h])/(y[h+1]-y[h]));
  }
  return {y,position,time};
}
type Box={block:Block;top:number;bottom:number;lane:number};
type Cluster={boxes:Box[];bottom:number;ends:number[]};
// Короткие карточки резервируют место для нажатия. Это не влияет на расчёт занятости.
export function clusters(blocks:Block[],position:(m:number)=>number,minHeight=24) {
  const result:Cluster[]=[];
  for(const block of blocks){
    const top=position(block.start),bottom=Math.max(top+minHeight,position(block.end));
    let group=result.at(-1);
    if (!group || group.bottom<=top) {
      group={boxes:[],bottom,ends:[]};
      result.push(group);
    }
    const available=group.ends.findIndex(end=>end<=top);
    const lane=available===-1?group.ends.length:available;
    group.ends[lane]=bottom;
    group.boxes.push({block,top,bottom,lane});
    group.bottom=Math.max(bottom,group.bottom);
  }
  return result;
}
export function shiftBlock(b:Block,edge:string,delta:number) {
  const clamp=(val:number,min:number,max:number)=>Math.max(min,Math.min(max,val));
  const d=Math.round(delta/5)*5;
  if (!d) return {start:b.start,end:b.end};
  if(edge==='start') return {start:clamp(b.start+d,0,b.end-15),end:b.end};
  if(edge==='end') return {start:b.start,end:clamp(b.end+d,b.start+15,1439)};
  const move=clamp(d,-b.start,1439-b.end);
  return {start:b.start+move,end:b.end+move};
}
export function dayLoad(segments:CalendarItem[],blocks:Block[],p:DayPrefs) {
  const start=p.from*60, end=p.until*60;
  const intervals = blocks.filter(b=>p.countBackground || b.mode==='column' || b.mode==='pin')
    .map(b=>({start:b.start,end:b.end,item:b.item}));
  for(const item of segments) {
    if(item.spanPart && (item.spanStartTime || item.spanEndTime)) intervals.push({item,
      start:item.spanPart==='start' && item.spanStartTime ? minute(item.spanStartTime) : 0,
      end:item.spanPart==='end' && item.spanEndTime ? minute(item.spanEndTime) : 1440});
  }
  const gaps:{start:number;end:number}[]=[];
  const conflicts=new Set<string>();
  let cursor=start, longest:typeof intervals[number]|undefined;
  for(const b of intervals.sort((a,b)=>a.start-b.start)) {
    if(b.item.quest.wontDo || b.end<=b.start) continue;
    if(longest && longest.end>b.start) {
      conflicts.add(longest.item.quest.id);
      conflicts.add(b.item.quest.id);
    }
    if(!longest || longest.end<b.end) longest=b;
    if(b.start>=end || b.end<=start) continue;
    if(cursor<b.start) gaps.push({start:cursor,end:b.start});
    cursor=Math.max(cursor,Math.min(b.end,end));
  }
  if(cursor<end) gaps.push({start:cursor,end});
  const free=gaps.reduce((sum,g)=>sum+g.end-g.start,0);
  return {gaps,conflicts,free,busy:end-start-free,percent:Math.round(100*(1-free/(end-start)))};
}
