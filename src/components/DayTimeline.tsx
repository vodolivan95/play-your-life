import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { spheres } from '../game';
import type { CalendarItem } from '../tasksCalendar';
import { clock, clusters, dayBlocks, dayScale, duration, shiftBlock, type Block, type DayPrefs } from '../dayLayout';
import { DayDialog } from './DayControls';

type Props={
  list:CalendarItem[]; date:string; today:string; now:Date; jump:number; p:DayPrefs;
  save:(v:DayPrefs)=>void; open:(i:CalendarItem)=>void; move:(d:1|-1)=>void;
  create:(a:string,b:string)=>void; change:(i:CalendarItem,a:string,b:string)=>void;
  allDay:ReactNode; add:ReactNode; conflicts:Set<string>; load:()=>void;
};
type Gesture={
  id:number; x:number;y:number; scroll:number; block?:Block;edge:string; timer?:number;
  dragging:boolean;scrolled:boolean;
};
type Preview={block:Block;start:number;end:number};
const color=(item:CalendarItem)=>spheres.find(s=>s.id===item.quest.sphere)?.color??'#769bff';
const label=(b:Block)=>b.item.quest.name+' · '+clock(b.start)+'–'+clock(b.end);
export default function DayTimeline({list,date,today,now,jump,p,save,open,move,create,change,allDay,add,conflicts,load}:Props){
  const blocks=dayBlocks(list,p);
  const scale=dayScale(blocks,p);
  const {position,y}=scale;
  const scroll=useRef<HTMLDivElement>(null);
  const gesture=useRef<Gesture|null>(null);
  const pinch=useRef<{distance:number;height:number;minute:number;focus:number}|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [group,showGroup]=useState<Block[]>([]);
  const ignore=useRef(false);
  const current=now.getHours()*60+now.getMinutes();
  const previousScale=useRef(scale);
  const [width,setWidth]=useState(360);
  useLayoutEffect(()=>{
    const el=scroll.current!;
    const observer=new ResizeObserver(()=>setWidth(el.clientWidth));
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  const from=y[p.from];
  const lastJump=useRef(0);
  const atNow=position(current);
  const before=useRef({from:p.from,day:date});
  const zoomAnchor=useRef<{minute:number;focus:number}|null>(null);
  useLayoutEffect(()=>{
    const el=scroll.current!;
    const anchor=zoomAnchor.current;
    if(anchor) {
      el.scrollTop=position(anchor.minute)-anchor.focus;
      zoomAnchor.current=null;
    } else if(jump && lastJump.current!==jump && date===today) {
      el.scrollTop=atNow-el.clientHeight*.35;
      lastJump.current=jump;
    } else if(!el.dataset.ready || before.current.from!==p.from || before.current.day!==date) {
      el.scrollTop=from-9;
    }
    if(el.dataset.ready && !anchor && before.current.day===date && before.current.from===p.from &&
      previousScale.current.y.some((v,i)=>y[i]!==v)){
      el.scrollTop=position(previousScale.current.time(el.scrollTop));
    }
    previousScale.current=scale;
    el.dataset.ready='true';
    before.current={from:p.from,day:date};
  },[jump,from,date,today,p.from,atNow,position,scale,y]);
  useLayoutEffect(()=>()=>{window.clearTimeout(gesture.current?.timer);},[]);
  const background=blocks.filter(b=>b.mode==='rail'||b.mode==='background');
  const pinned=blocks.filter(b=>b.mode==='pin');
  const offset=Math.min(56,background.length*14);
  const groups=clusters(blocks.filter(b=>b.mode==='column'),position);
  function cancel(){
    window.clearTimeout(gesture.current?.timer);
    gesture.current=null;
    setPreview(null);
  }
  function down(e:PointerEvent<HTMLDivElement>){
    if(!e.isPrimary || e.button!==0) return;
    ignore.current=false;
    const target=e.target as HTMLElement;
    const block=blocks.find(b=>b.item.quest.id===target.closest<HTMLElement>('[data-block]')?.dataset.block);
    const edge=target.dataset.edge || 'move';
    const g:Gesture={id:e.pointerId,x:e.clientX,y:e.clientY,scroll:e.currentTarget.scrollTop,
      block,edge,dragging:false,scrolled:false};
    gesture.current=g;
    if(!block || block.item.source==='ticktick' || block.item.source==='shared' || block.item.quest.done || block.item.quest.wontDo) return;
    const host=e.currentTarget;
    const begin=()=>{
      if(gesture.current!==g || g.scrolled || pinch.current) return;
      host.setPointerCapture(g.id);
      g.dragging=true;
      ignore.current=true;
      setPreview({block,start:block.start,end:block.end});
    };
    if(edge!=='move') begin();
    else g.timer=window.setTimeout(begin,e.pointerType==='mouse'?170:390);
  }
  function track(e:PointerEvent<HTMLDivElement>){
    const g=gesture.current;
    if(!g || g.id!==e.pointerId || pinch.current) return;
    const el=e.currentTarget;
    const dy=e.clientY-g.y;
    if(!g.dragging && Math.hypot(e.clientX-g.x,dy)>7) {
      window.clearTimeout(g.timer);
      g.scrolled=true;
      ignore.current=true;
      el.setPointerCapture(e.pointerId);
    }
    if(g.dragging && g.block){
      const rect=el.getBoundingClientRect();
      if(e.clientY<rect.top+22) el.scrollTop-=8;
      if(e.clientY>rect.bottom-22) el.scrollTop+=8;
      const delta=scale.time(e.clientY-rect.top+el.scrollTop)-scale.time(g.y-rect.top+g.scroll);
      setPreview({block:g.block,...shiftBlock(g.block,g.edge,delta)});
    } else if(g.scrolled) el.scrollTop=g.scroll-dy;
  }
  function finish(e:PointerEvent<HTMLDivElement>){
    const g=gesture.current;
    if(!g || g.id!==e.pointerId) return;
    const dx=e.clientX-g.x;
    if(g.dragging && preview && (preview.start!==preview.block.start || preview.end!==preview.block.end)){
      const {block,start,end}=preview;
      const live=blocks.find(b=>b.item.quest.id===block.item.quest.id);
      if(live && live.start===block.start && live.end===block.end && live.item.day===block.item.day &&
        !live.item.quest.done && !live.item.quest.wontDo && start<end && end<=1439) change(live.item,clock(start),clock(end));
    } else if(!g.dragging && Math.abs(dx)>55 && Math.abs(dx)>Math.abs(e.clientY-g.y)*1.6){
      ignore.current=true;
      move(dx<0?1:-1);
    }
    cancel();
  }
  function eventBox(b:Block,style:CSSProperties,compact=false){
    const item=b.item;
    const editable=item.source!=='ticktick' && item.source!=='shared' && !item.quest.done && !item.quest.wontDo;
    const height=Number(style.height);
    return <button type="button" className={'tcal-event dy-block'+(height<42?' ct-short':'')+(compact?' dy-cascade':'')+
      (item.quest.done && p.done==='dim'?' is-done':'')+(p.warn && conflicts.has(item.quest.id)?' dy-conflict':'')}
      key={item.quest.id} data-block={item.quest.id} title={label(b)} aria-label={label(b)}
      style={{...style,'--c':color(item)} as CSSProperties} onClick={()=>open(item)}>
      {editable && <i className="dy-grip" data-edge="start" aria-hidden="true"/>}
      <b>{item.source==='ticktick'?'⟳ ':''}{item.quest.name}</b>
      <span className="cal-clock">{item.start}<span>–{item.end}</span></span>
      {editable && <i className="dy-grip" data-edge="end" aria-hidden="true"/>}
    </button>;
  }
  return <div className="dy-root">
    {allDay}
    {!!pinned.length && <div className="dy-pinned">{pinned.map(b=>
      <button type="button" key={b.item.quest.id} onClick={()=>open(b.item)} style={{'--c':color(b.item)} as CSSProperties}>{label(b)}</button>)}</div>}
    {p.warn && conflicts.size>0 && <button type="button" className="dy-warning" onClick={load}>Пересекаются задачи · {conflicts.size} ›</button>}
    <div className="tcal-hours dy-scroll" ref={scroll} style={{gridTemplateRows:y[24]+62}}
      onContextMenu={e=>e.preventDefault()} onPointerDown={down} onPointerMove={track} onPointerUp={finish}
      onPointerLeave={e=>{if(gesture.current?.id===e.pointerId && !gesture.current.dragging) cancel();}}
      onPointerCancel={cancel} onLostPointerCapture={e=>{if(e.target===e.currentTarget && gesture.current?.id===e.pointerId) cancel();}}
      onClickCapture={e=>{if(ignore.current && e.detail){e.stopPropagation();e.preventDefault();}}}
      onTouchStart={e=>{
        if(e.touches.length!==2) return;
        cancel();ignore.current=true;
        if(!p.zoom) return;
        const [a,b]=e.touches, el=e.currentTarget;
        const focus=(a.clientY+b.clientY)/2-el.getBoundingClientRect().top;
        pinch.current={distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)),height:p.height,minute:scale.time(el.scrollTop+focus),focus};
      }}
      onTouchMove={e=>{
        const z=pinch.current;
        if(!z || e.touches.length!==2) return;
        const [a,b]=e.touches;
        const height=Math.min(150,Math.max(24,Math.round(z.height*Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/z.distance)));
        if(height!==p.height){zoomAnchor.current=z;save({...p,height});}
      }}
      onTouchEnd={()=>{pinch.current=null;}} onTouchCancel={()=>{pinch.current=null;}}>
      <div className="tcal-hour-labels">
        {y.map((v,h)=>h<24 && (y[h+1]-v>12 || h%2===0) && <span key={h} style={{top:Math.max(0,v-7)}}>{clock(h*60)}</span>)}
      </div>
      <div className="tcal-col" data-day={date}>
        {y.slice(0,24).map((v,h)=><i key={h} className="dy-line" style={{top:v,height:y[h+1]-v,backgroundSize:'100% '+(y[h+1]-v)*p.step/60+'px'}}/>)}
        {background.map((b,i)=><div key={b.item.quest.id}>
          {b.mode==='background' && <i className="dy-tint" style={{top:position(b.start),height:position(b.end)-position(b.start),background:color(b.item),opacity:p.opacity/100}}/>}
          <button type="button" className="dy-rail" data-block={b.item.quest.id} aria-label={label(b)} title={label(b)} onClick={()=>open(b.item)}
            style={{'--c':color(b.item),left:i*offset/background.length,top:position(b.start),height:Math.max(18,position(b.end)-position(b.start)),width:offset/background.length} as CSSProperties}/>
          {p.caption && <button type="button" data-block={b.item.quest.id} className="dy-caption"
            style={{top:position(b.start),left:offset+3}} onClick={()=>open(b.item)}>{label(b)} · {duration(b.end-b.start)}</button>}
        </div>)}
        <button type="button" className="tcal-free-slot" aria-label="Добавить задачу по времени" onClick={e=>{
          if(e.detail===1 && e.currentTarget.dataset.tap && e.timeStamp-Number(e.currentTarget.dataset.tap)<350){
            const y=e.clientY-e.currentTarget.getBoundingClientRect().top;
            if(Math.abs(y-Number(e.currentTarget.dataset.y))<22){
              e.currentTarget.dataset.tap='';
              const start=Math.min(1409,Math.round(scale.time(y)/5)*5);
              create(clock(start),clock(start+30));return;
            }
          }
          if(!e.detail){create(clock(p.from*60),clock(p.from*60+30));return;}
          e.currentTarget.dataset.tap=String(e.timeStamp);
          e.currentTarget.dataset.y=String(e.clientY-e.currentTarget.getBoundingClientRect().top);
        }} onDoubleClick={e=>{
          const start=Math.min(1409,Math.round(scale.time(e.clientY-e.currentTarget.getBoundingClientRect().top)/5)*5);
          create(clock(start),clock(start+30));
        }}/>
        <div className="dy-events" style={{left:offset}}>
          {groups.map(g=>{
            const n=g.ends.length;
            const first=g.boxes[0];
            if(n>p.limit || (n>1 && (p.overlap==='group' || (p.overlap==='auto' && (width-48-offset)/n<90)))) return <button type="button" key={first.block.item.quest.id} className="dy-group"
              style={{top:first.top,height:g.bottom-first.top-1}} onClick={()=>showGroup(g.boxes.map(box=>box.block))}>
              {g.boxes.length} · {first.block.item.quest.name} ›</button>;
            const cascade=p.overlap==='cascade';
            return g.boxes.map(({block,top,bottom,lane})=>eventBox(block,{
              top:top+1,height:bottom-top-2,left:'calc('+lane*(cascade?65:100)/n+'% + 2px)',
              right:cascade?'2px':'calc('+(n-lane-1)*100/n+'% + 2px)',zIndex:cascade?lane+1:1,
            },cascade && n>1));
          })}
        </div>
        {date===today && p.current && <i className="cal-now" aria-label="Текущее время" style={{top:atNow}}><time>{clock(current)}</time></i>}
        {preview && <div className="dy-ghost" style={{top:position(preview.start),minHeight:Math.max(30,position(preview.end)-position(preview.start))}}>
          {clock(preview.start)}–{clock(preview.end)} · {preview.block.item.quest.name}</div>}
      </div>
    </div>
    {add}
    {!!group.length && <DayDialog title="Задачи группы" close={()=>showGroup([])}>
      {group.map(b=><button type="button" key={b.item.quest.id} onClick={()=>{showGroup([]);open(b.item);}}>{label(b)}</button>)}
    </DayDialog>}
  </div>;
}
