import { useState } from 'react';
import { dateKey, spheres, streak, type Quest } from '../game';
import { questCoins } from '../personalQuests';
import { pluralDays } from '../goalsOverview';
import { matchesTaskStatus } from '../taskSummary';
import { calendarDay, calendarItem, mondayOf, addDays, parseDay } from '../tasksCalendar';
import { Row, type TaskProps } from './AndroidTaskParts';
import Icon from './Icon';

const periods=['День','Неделя','Месяц','Квартал','Год','Свой период'];
const months=[0,0,1,3,12,0];
function bounds(day:string,unit:number) {
  if(unit===0) return [day,day];
  if(unit===1) return [mondayOf(day),addDays(mondayOf(day),6)];
  const d=parseDay(day), m=Math.floor(d.getMonth()/months[unit])*months[unit];
  return [dateKey(new Date(d.getFullYear(),m,1)),dateKey(new Date(d.getFullYear(),m+months[unit],0))];
}
const short=(day:string)=>parseDay(day).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
const done=(list:Quest[])=>list.filter(q=>q.done);
const when=(q:Quest)=>calendarItem(q)?.day ?? calendarDay(q.completedAt) ?? '';

export default function AndroidStats({p}:{p:TaskProps}) {
  const [unit,setUnit]=useState(1);
  const [[start,end],setRange]=useState(()=>bounds(p.today,1));
  const [projects,setProjects]=useState(false);
  const [detail,show]=useState('');
  const [scope,setScope]=useState('');
  const days=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
  function shift(step:number) {
    if(unit===5) setRange([addDays(start,step*days),addDays(end,step*days)]);
    else setRange(bounds(step<0?addDays(start,-1):addDays(end,1),unit));
    show('');
  }
  const all=p.quests.filter(q=>!q.wontDo && (!scope || scope===q.sphere));
  const within=(d?:string)=>!!d && d>=start && d<=end;
  const list=all.filter(q=>within(when(q)));
  const completed=done(list);
  const percent=list.length?Math.round(completed.length*100/list.length):0;
  const previous=unit===5?addDays(start,-days):bounds(addDays(start,-1),unit)[0];
  const diff=completed.length-done(all.filter(q=>when(q)>=previous && when(q)<start)).length;
  const overdue=(q:Quest)=>matchesTaskStatus(q,'overdue',p.today);
  const late=list.filter(overdue), planned=list.filter(q=>!q.done && !overdue(q));
  const earned=all.filter(q=>!q.tickTickHistoryImported && q.rewardClaimed && within(calendarDay(q.rewardClaimedAt||q.completedAt)));
  const coins=earned.reduce((sum,q)=>sum+questCoins(q),0);
  const dates=all.filter(q=>q.done && calendarDay(q.completedAt)).map(q=>calendarDay(q.completedAt)!);
  const last=end<p.today?end:p.today;
  const series=streak(dates,parseDay(last));
  const seriesStart=addDays(last,Number(dates.includes(last))-series);
  const run=all.filter(q=>{const d=calendarDay(q.completedAt);return series>0 && q.done && d && d>=seriesStart && d<=last;});
  const groups=projects ? p.state.goals.map(g=>({id:g.id,name:g.name,icon:'📁',tasks:all.filter(q=>q.goalId===g.id)})):
    spheres.map(s=>({id:s.id,name:s.name,icon:s.icon,tasks:list.filter(q=>q.sphere===s.id)}));
  const rows=groups.filter(g=>g.tasks.length).sort((a,b)=>b.tasks.length-a.tasks.length);
  const buckets=Array.from({length:Math.min(7,days)},(_,i)=>{
    const from=addDays(start,Math.floor(i*days/Math.min(7,days)));
    const to=addDays(start,Math.floor((i+1)*days/Math.min(7,days))-1);
    const tasks=list.filter(q=>when(q)>=from && when(q)<=to);
    const label=days<=7?parseDay(from).toLocaleDateString('ru-RU',{weekday:'short'}):days<=31?from.slice(-2):from.slice(8)+'.'+from.slice(5,7);
    return {from,to,tasks,label};
  });
  const max=Math.max(1,...buckets.map(b=>b.tasks.length));
  const sets=[{name:'Выполнено',tasks:completed},{name:'В плане',tasks:planned},{name:'Просрочено',tasks:late},
    {name:'Без пропусков',tasks:run},{name:'Лайфкоины',tasks:earned},...buckets.map(b=>({name:b.from===b.to?short(b.from):short(b.from)+' – '+short(b.to),tasks:b.tasks})),...rows];
  const selected=sets.find((_,i)=>String(i)===detail);
  const open=(i:number)=>show(String(i));
  if(selected) return <section><button className="mt-link" onClick={()=>show('')}>‹ К статистике</button>
    <h2>{selected.name} ({selected.tasks.length})</h2>
    <div className="mt-card">{selected.tasks.map(q=><Row key={q.id} p={p} q={q} label={when(q)?short(when(q)):'Без даты'}/>)}</div>
    {!selected.tasks.length && <p className="mt-note">Нет задач</p>}</section>;
  return <section aria-label="Статистика задач">
    <div className="mt-flex mt-date">
      <button aria-label="Предыдущий период" onClick={()=>shift(-1)}>‹</button>
      <button onClick={()=>setRange(bounds(p.today,unit===5?1:unit))} title="Текущий период">
        {unit===4?start.slice(0,4):start===end?short(start):start.slice(0,7)===end.slice(0,7)?Number(start.slice(8))+'–'+short(end):short(start)+' – '+short(end)}
      </button>
      <button aria-label="Следующий период" onClick={()=>shift(1)}>›</button>
      <select aria-label="Период статистики" value={unit} onChange={e=>{
        const i=Number(e.target.value); setUnit(i);if(i!==5)setRange(bounds(p.today,i));
      }}>{periods.map((v,i)=><option key={v} value={i}>{v}</option>)}</select>
    </div>
    {unit===5 && <div className="mt-duo">
      <input type="date" aria-label="С" value={start} max={end} onChange={e=>{const v=e.target.value;if(v && v<=end)setRange([v,end]);}}/>
      <input type="date" aria-label="По" value={end} min={start} onChange={e=>{const v=e.target.value;if(v && v>=start)setRange([start,v]);}}/>
    </div>}
    <div className="mt-card mt-summary">
      <button className="mt-flex mt-result" onClick={()=>open(0)}>
        <span className="mt-ring" style={{background:'conic-gradient(#4aedff, #0d9aff '+percent+'%,var(--mt-line) 0)'}}><b>{list.length?percent+'%':'—'}</b></span>
        <span>Выполнено<strong>{completed.length} из {list.length}</strong><small>{!list.length?'Нет задач за период':!diff?'Как в прошлом периоде':'На '+Math.abs(diff)+(diff>0?' больше':' меньше')+(unit===1?', чем неделю назад':', чем ранее')}</small></span>
      </button>
      <div className="mt-duo"><button onClick={()=>open(1)}><Icon name="clock" size={18}/> В плане <b>{planned.length}</b></button>
        <button onClick={()=>open(2)}><span className="mt-red"><Icon name="info" size={18}/></span> Просрочено <b>{late.length}</b></button></div>
    </div>
    <div className="mt-duo mt-awards">
      <button className="mt-card" onClick={()=>open(3)}><i>🔥</i><span><b>{pluralDays(series)}</b><small>Без пропусков</small></span></button>
      <button className="mt-card" onClick={()=>open(4)}><i>🪙</i><span><b>+{coins}</b><small>Лайфкоины</small></span></button>
    </div>
    <div className="mt-card mt-chart"><div className="mt-flex"><b>{days<=7?'Нагрузка по дням':'Нагрузка за период'}</b><Icon name="calendar" size={18}/></div>
      <div className="mt-bars">{buckets.map((b,i)=><button key={i} aria-label={sets[i+5].name+', задач '+b.tasks.length} onClick={()=>open(5+i)}>
        <i style={{height:Math.max(2,b.tasks.length/max*53),opacity:b.tasks.length?1:.2}} className={p.today>=b.from && p.today<=b.to?'today':''}/>{b.label}</button>)}</div>
    </div>
    <div className="mt-card mt-breakdown">
      <div><button aria-pressed={!projects} onClick={()=>setProjects(false)}>Сферы жизни</button>
      <button aria-pressed={projects} onClick={()=>setProjects(true)}>Проекты</button></div>
      {projects && <small>Общий прогресс за всё время</small>}
      {rows.map((g,i)=><button key={g.id} className="mt-flex" onClick={()=>open(5+buckets.length+i)}>
        <span><i aria-hidden="true">{g.icon}</i>{g.name}</span><b>{done(g.tasks).length} из {g.tasks.length}</b><Icon name="arrow" size={16}/></button>)}
      {!rows.length && <p className="mt-note">Нет данных для отображения.</p>}
    </div>
    <select aria-label="Сфера статистики" value={scope} onChange={e=>setScope(e.target.value)}>
      <option value="">Все сферы</option>{spheres.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  </section>;
}
