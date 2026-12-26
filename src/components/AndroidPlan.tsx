import { lazy, Suspense, useState } from 'react';
import { addDays } from '../tasksCalendar';
import { planningSettings } from '../planningData';
import { availableMinutes, changeTaskPlanning, planningSummary, visiblePlanningTask, taskDay } from '../planner';
import { duration } from '../androidDay';
import { DateBar, Group, Row, type TaskProps } from './AndroidTaskParts';
import Icon from './Icon';
const PlanningWorkspace=lazy(()=>import('./PlanningWorkspace'));

export default function AndroidPlan({p}:{p:TaskProps}) {
  const [picked,pick]=useState('');
  const [view,setView]=useState('day');
  const [sort,setSort]=useState(false);
  const day=picked || p.today;
  const tasks=p.quests.filter(q=>visiblePlanningTask(q) && taskDay(q)===day);
  const active=tasks.filter(q=>!q.done);
  if(sort) active.sort((a,b)=>(b.estimateMinutes??0)-(a.estimateMinutes??0));
  const main=active.filter(q=>q.planning?.mainDay===day);
  const settings=planningSettings(p.state);
  const {remaining,unknown}=planningSummary(p.state,tasks);
  const capacity=availableMinutes(p.state,day);
  const free=capacity-remaining;
  const row=(q:typeof tasks[number])=>{
    const starred=main.includes(q);
    return <Row p={p} key={q.id} q={q} label={q.estimateMinutes?duration(q.estimateMinutes):'Без оценки'}
      action={<button className="mt-star" aria-label={(starred?'Убрать из главных: ':'Главная задача: ')+q.name} aria-pressed={starred}
        onClick={()=>{
          try {
            p.onChange(changeTaskPlanning(p.state,q.id,{mainDay:starred?undefined:day},p.ownerId));
            if(!starred && main.length>=settings.mainLimit) p.notify('Превышен лимит главных задач на день');
          } catch(e){p.notify((e as Error).message);}
        }}>{starred?'★':'☆'}</button>}/>;
  };
  if(view!=='day') return <>
    <button className="mt-secondary" onClick={()=>setView('day')}>‹ План на день</button>
    <Suspense fallback={<p>Загрузка плана…</p>}><PlanningWorkspace {...p} initialSettings={view==='settings'} initialWeek={view==='week'?day:undefined}/></Suspense>
  </>;
  return <section aria-label="Мой план">
    <DateBar day={day} pick={d=>pick(d===p.today?'':d)}>
      <select aria-label="Вид плана" value="day" onChange={e=>{
        if(e.target.value==='today') pick('');
        else if(e.target.value==='tomorrow') pick(addDays(p.today,1));
        else setView(e.target.value);
      }}>
        <option value="day">День</option><option value="today">Сегодня</option><option value="tomorrow">Завтра</option>
        <option value="week">Неделя</option><option value="tools">Все инструменты</option>
      </select>
    </DateBar>
    <div className="mt-card mt-budget">
      <div className="mt-flex"><b>План на день</b><button aria-label="Настройки плана" onClick={()=>setView('settings')}><Icon name="settings"/></button></div>
      <strong>{duration(remaining)}</strong> из {duration(capacity)}
      <progress max={Math.max(1,capacity)} value={remaining}/>
      <small className={free<0?'mt-red':''}>{free<0?'Перегрузка на ':'Свободно '}{duration(Math.abs(free))}{unknown>0?' · Без оценки '+unknown:''}</small>
    </div>
    <Group title="⭐ Главные задачи" hint={main.length+' из '+settings.mainLimit}>
      {main.length?main.map(row):<p className="mt-note">Нажми на звезду у задачи, чтобы сделать её главной.</p>}
    </Group>
    <div className="mt-flex mt-group"><b>Остальные задачи</b><button aria-label="Сначала длинные задачи" aria-pressed={sort} onClick={()=>setSort(!sort)}>⇅</button></div>
    <div className="mt-card">{active.length>main.length?active.filter(q=>!main.includes(q)).map(row):<p className="mt-note">Других открытых задач нет.</p>}</div>
    <div className="mt-duo"><button className="mt-secondary" onClick={()=>p.onCreate({dueAt:day})}><Icon name="plus" size={18}/> Задача</button>
    <button className="mt-primary" onClick={()=>setView('week')}><Icon name="calendar" size={18}/>План на неделю</button></div>
    <button className="mt-link" onClick={()=>setView('tools')}>Все инструменты планирования</button>
  </section>;
}
