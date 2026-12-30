import { useState, type ReactNode } from 'react';
import { dayItems } from '../androidDay';
import type { TaskView } from './QuestBoard';
import type { TaskProps } from './AndroidTaskParts';
import AndroidToday from './AndroidToday';
import AndroidPlan from './AndroidPlan';
import AndroidList from './AndroidList';
import AndroidStats from './AndroidStats';
import Icon from './Icon';
import './AndroidTasks.css';

const tabs=[['workspace','Мой план'],['today','Сегодня'],['inbox','Входящие'],
  ['list','Список'],['plan','План жизни'],['stats','Статистика']] as const;

export default function AndroidTasks(p:TaskProps & {
  mode:TaskView; planContent?:ReactNode; onQuickTask:()=>void;
}) {
  const {mode}=p;
  const [tools,showTools]=useState(false);
  const [search,find]=useState(false);
  const today=dayItems(p.quests,p.today).filter(i=>!i.quest.done).length;
  const inbox=p.quests.filter(q=>!q.goalId && !q.done && !q.wontDo);
  const count=(view:string)=>view==='today'?today:view==='inbox'?inbox.length:0;
  function choose(view:TaskView){
    showTools(false);find(false);p.onMode(view);
  }
  return <div className="mt-root">
    <div className="mt-flex mt-head">
      <h1>Мои задачи</h1>
      <button aria-label="Поиск задач" onClick={()=>{
        choose('list');find(true);
        if(mode==='list') document.querySelector<HTMLInputElement>('.mt-root input[type=search]')?.focus();
      }}><Icon name="search" size={23}/></button>
      <button aria-label="Действия с задачами" aria-expanded={tools} onClick={()=>showTools(!tools)}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M2 5h12m4 0h4M2 12h4m4 0h12M2 19h12m4 0h4"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="19" r="2"/></svg>
      </button>
    </div>
    {tools && <div className="mt-duo">
      <button className="mt-secondary" onClick={()=>{showTools(false);p.onCreate();}}><Icon name="plus" size={18}/> Новая задача</button>
      <button className="mt-secondary" onClick={()=>{showTools(false);p.onQuickTask();}}>Быстрая задача</button>
    </div>}
    <nav className="mt-tabs" aria-label="Разделы задач">{tabs.map(([id,label])=>{
      const n=count(id)??0;
      return <button key={id} aria-pressed={mode===id} onClick={()=>choose(id)}>{label}{n>0 && <span aria-label={String(n)}>{n>99?'99+':n}</span>}</button>;
    })}</nav>
    {mode==='plan' && p.planContent}
    {mode==='today' && <AndroidToday p={p}/>}
    {mode==='workspace' && <AndroidPlan p={p}/>}
    {mode==='list' && <AndroidList p={p} search={search}/>}
    {mode==='stats' && <AndroidStats p={p}/>}
    {mode==='inbox' && <>
      <p className="mt-note">{inbox.length ? 'Здесь собраны активные задачи без проекта.' : 'Во входящих пока нет задач.'}</p>
      <AndroidList key="inbox" p={{...p,quests:inbox}} search={false}/>
    </>}
  </div>;
}
