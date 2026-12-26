import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { spheres } from '../game';
import { minutesOf, timedColumnsForDay } from '../tasksCalendar';
import { adjustTime, endsAtMidnight, freeHours, interval, rangeLabel, time, type DayItem } from '../androidDay';
import type { TaskProps } from './AndroidTaskParts';
import Icon from './Icon';

type Drag = {original:DayItem['quest']; day:string; pointer:number; y:number; start:number; end:number; resize:boolean; delta:number};
const hour = 56;
const px = (m:number)=>m*hour/60;

export default function AndroidTimeline({p,day,items,now,jump}:{
  p:TaskProps; day:string; items:DayItem[]; now:number; jump:number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [drag,setDrag] = useState<Drag>();
  const first = items.find(i=>i.start)?.start;
  const target = now >= 0 ? Math.max(0, Math.floor(now/60)-3) : first ? Math.floor(minutesOf(first)/60) : 8;
  const anchor = useRef(target);
  useLayoutEffect(()=>{ anchor.current=target; },[target]);
  useLayoutEffect(()=>{
    if (viewport.current) viewport.current.scrollTop = anchor.current*hour;
  },[day,jump]);
  const free = new Set(freeHours(items));
  const blocks = timedColumnsForDay(items,day,36);
  function offset(e:PointerEvent, d:Drag) {
    const shift = Math.round((e.clientY-d.y)/px(15))*15;
    return Math.max(d.resize ? Math.min(0,d.start+15-d.end) : -d.start,Math.min(1440-d.end,shift));
  }
  return <div ref={viewport} className="mt-viewport" aria-label="Распорядок дня" tabIndex={0}>
    <div className="mt-hours" style={{height:hour*24+32}}>
      {Array.from({length:24},(_,h)=><div className="mt-hour" key={h} style={{height:hour}}>
        <time>{time(h*60)}</time>
        {free.has(h*60) && <button aria-label={'Добавить задачу в '+time(h*60)} onClick={()=>{
          try {p.onCreate(interval(day,h*60,h*60+60));} catch(e){p.notify((e as Error).message);}
        }}><Icon name="plus" size={18}/> Свободно 1 ч</button>}
      </div>)}
      {blocks.map(({item,lane,lanes})=>{
        const q=item.quest;
        const a=minutesOf(item.start!), b=minutesOf(item.end!);
        const moving=drag?.original.id===q.id && drag.day===day ? drag : undefined;
        const start=a+(moving && !moving.resize ? moving.delta : 0), end=b+(moving?.delta ?? 0);
        const color=q.done?'#829bba':now>=a && now<b?'#ffc759':spheres.find(s=>s.id===q.sphere)?.color ?? '#3bbcff';
        function handle(resize:boolean) {
          const label=(resize?'Изменить длительность: ':'Перенести: ')+q.name;
          return <button aria-label={label} className={resize?'mt-resize':'mt-grip'}
            onClick={e=>{ if (e.detail===0) p.onOpen(q.id); }}
            onPointerDown={e=>{
              if (!e.isPrimary || e.button!==0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({original:q,day,pointer:e.pointerId,y:e.clientY,start:a,end:b,delta:0,resize});
            }}
            onPointerMove={e=>{if(moving?.pointer===e.pointerId) setDrag({...moving,delta:offset(e,moving)});}}
            onPointerCancel={()=>setDrag(undefined)}
            onLostPointerCapture={()=>setDrag(undefined)}
            onPointerUp={e=>{
              if (!moving || moving.pointer!==e.pointerId) return;
              const delta=offset(e,moving);
              setDrag(undefined);
              if (!delta) return;
              const apply=(s:typeof p.state)=>adjustTime(s,p.ownerId,moving.original,moving.day,resize?moving.start:moving.start+delta,moving.end+delta,resize);
              try {
                apply(p.state);
                p.onChange(s=>{
                  try {return apply(s);} catch {queueMicrotask(()=>p.notify('Расписание изменилось. Повтори действие.'));return s;}
                });
              } catch (error) {p.notify((error as Error).message);}
            }}>{resize?'═':'⠿'}</button>;
        }
        const editable=!q.done && (!item.spanPart || endsAtMidnight(q,day)) && lanes<=2;
        return <div key={q.id} className={'mt-event'+(moving?' moving':'')+(lanes>1?' narrow':'')+(end-start<50?' short':'')}
          style={{top:px(start),height:Math.max(32,px(end-start)-3),left:lane*100/lanes+'%',width:100/lanes+'%',borderLeftColor:color,background:'linear-gradient('+color+'30,'+color+'18),var(--mt-panel)'}}>
          {editable && handle(false)}
          <button className="mt-event-label" aria-label={q.name+' '+rangeLabel(item)} onClick={()=>p.onOpen(q.id)}>
            <strong>{q.done && <Icon name="check" size={14}/>} {q.name}</strong>
            <small>{moving?time(start)+'–'+time(end):rangeLabel(item)}</small>
          </button>
          {editable && handle(true)}
        </div>;
      })}
      {now>=0 && <div className="mt-now" style={{top:px(now)}}><time>{time(now)}</time></div>}
    </div>
  </div>;
}
