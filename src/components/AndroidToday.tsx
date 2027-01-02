import { useEffect, useRef, useState } from 'react';
import { dictateTask } from '../androidBridge';
import { dayItems, rangeLabel, type DayItem } from '../androidDay';
import { updateTaskSettings } from '../taskSettings';
import { minutesOf } from '../tasksCalendar';
import { saveCustomQuest } from '../personalQuests';
import { isBoolean, useDeviceSetting } from './useDeviceSetting';
import AndroidTimeline from './AndroidTimeline';
import { DateBar, Group, Row, type TaskProps } from './AndroidTaskParts';
import QuickTaskForm from './QuickTaskForm';
import Icon from './Icon';
import TodayTasks from './TodayTasks';

export default function AndroidToday({p}:{p:TaskProps}) {
  const [calendar,setCalendar]=useDeviceSetting('pyl-android-day-grid:'+p.ownerId,false,isBoolean);
  const [selected,pick]=useState('');
  const [jump,setJump]=useState(0);
  const [done,showDone]=useDeviceSetting('pyl-today-completed:'+p.ownerId,true,isBoolean);
  const [advanced,setAdvanced]=useState(false);
  const [quick,setQuick]=useState<string>();
  const speech=useRef<AbortController|null>(null);
  const [clock,setClock]=useState(()=>new Date());
  useEffect(()=>{
    const update=()=>setClock(new Date());
    const timer=setInterval(update,10000);
    window.addEventListener('pyl-app-resume',update);
    return ()=>{clearInterval(timer);window.removeEventListener('pyl-app-resume',update);speech.current?.abort();};
  },[]);
  const day=selected || p.today;
  const now=day===p.today ? clock.getHours()*60+clock.getMinutes() : day<p.today?1440:-1;
  const items=dayItems(p.quests,day);
  const complete=items.filter(i=>i.quest.done);
  const percent=items.length?Math.round(100*complete.length/items.length):0;
  const open=items.filter(i=>!i.quest.done);
  const groups = [
    {title:'Сейчас',tone:'active',list:open.filter(i=>i.start && i.end && minutesOf(i.start)<=now && minutesOf(i.end)>now)},
    {title:'Время прошло',tone:'late',list:open.filter(i=>i.end && minutesOf(i.end)<=now)},
    {title:day===p.today?'Позже':'По времени',tone:'later',list:open.filter(i=>i.start && minutesOf(i.start)>now)},
    {title:'Без времени',tone:'flex',list:open.filter(i=>!i.start)},
    {title:'Выполнено',tone:'complete',list:complete}
  ];
  const row=(i:DayItem)=><Row key={i.quest.id} p={p} q={i.quest} label={rangeLabel(i)}/>;
  function changeDay(d:string){pick(d===p.today?'':d);setAdvanced(false);}
  async function voice() {
    if(speech.current) return;
    const token=new AbortController();
    speech.current=token;
    try {
      const value=await dictateTask(token.signal);
      if(value && !token.signal.aborted) setQuick(value);
    } catch (e) {p.notify((e as Error).message);setQuick('');}
    finally {speech.current=null;}
  }
  return <section aria-label="Задачи на сегодня">
    <div className="mt-segment">
      <button aria-pressed={!calendar} onClick={()=>setCalendar(false)}><Icon name="list" size={19}/>Лента</button>
      <button aria-pressed={calendar} onClick={()=>setCalendar(true)}><Icon name="calendar" size={19}/>Календарь</button>
    </div>
    <DateBar day={day} pick={changeDay}>
      {calendar ? <button onClick={()=>{changeDay(p.today);setJump(j=>j+1);}}><Icon name="clock" size={17}/>Сейчас</button> :
        <button aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}>{advanced?'К ленте':'По времени'}<Icon name="chevronDown" size={16}/></button>}
    </DateBar>
    <div className="mt-flex mt-progress"><progress value={percent} max={100}/><span>{complete.length} из {items.length} · {percent}%</span></div>
    {calendar ? <>
      <AndroidTimeline p={p} day={day} items={items} now={day===p.today?now:-1} jump={jump}/>
      {items.some(i=>!i.start) && <Group title="Без времени">{items.filter(i=>!i.start).map(row)}</Group>}
      <button className="mt-secondary" onClick={()=>p.onCreate({dueAt:day})}><Icon name="plus" size={18}/> Задача на этот день</button>
    </> : <>
      <div className="mt-quick mt-flex">
        <button aria-label="Новая задача" onClick={()=>p.onCreate({dueAt:day})}><Icon name="plus"/></button>
        <button onClick={()=>setQuick('')}>Быстрая задача</button>
        <button aria-label="Продиктовать задачу" onClick={voice}><svg width="20" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0014 0v-2M12 19v4"/></svg></button>
      </div>
      {advanced ? <TodayTasks {...p} today={day} onComplete={p.toggle}
        onCreate={initial=>p.onCreate({dueAt:day,...initial})}
        onMove={(q,to)=>{
          const diff=(Date.parse(to)-Date.parse(day))/86400000;
          if (!diff) return;
          try {p.onChange(updateTaskSettings(p.state,q.id,{shiftDays:diff}));p.notify('Задача перенесена');}
          catch(e){p.notify((e as Error).message);}
        }}/> :
        groups.map(({title,tone,list})=>!list.length?null:
          tone==='complete'?<section key={tone} className="mt-section complete">
            <button className="mt-flex mt-group" aria-expanded={done} onClick={()=>showDone(!done)}><b>{title}</b><span>{list.length}</span><Icon name="chevronDown" size={15}/></button>
            {done && <div className="mt-card">{list.map(row)}</div>}</section> :
          <Group title={title} tone={tone} key={tone} hint={tone==='active'?'ещё '+(Math.min(...list.map(i=>minutesOf(i.end!)))-now)+' мин':undefined}>{list.map(row)}</Group>)}
      {!items.length && !advanced && <p className="mt-note">На этот день задач нет. Добавь первую задачу выше.</p>}
    </>}
    {quick!==undefined && <QuickTaskForm state={p.state} spoken={quick} ownerId={p.ownerId} labels={p.state.taskLabels} defaultDay={day}
      onClose={()=>setQuick(undefined)} onAdvanced={(task,clear)=>{setQuick(undefined);p.onCreate(task,clear);}}
      onSave={(task,again,labels)=>{
        const id=crypto.randomUUID();
        p.onChange(s=>saveCustomQuest({...s,taskLabels:labels},task,p.ownerId,id));
        if(!again) setQuick(undefined);
        p.notify('Задача добавлена');
      }}/>}
  </section>;
}
