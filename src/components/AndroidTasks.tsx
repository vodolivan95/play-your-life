import { useContext, useState, type ReactNode } from 'react';
import { TickTickContext } from '../tickTickContext';
import { dayItems } from '../androidDay';
import type { TaskView } from './QuestBoard';
import type { TaskProps } from './AndroidTaskParts';
import AndroidToday from './AndroidToday';
import AndroidPlan from './AndroidPlan';
import AndroidList from './AndroidList';
import AndroidStats from './AndroidStats';
import TickTickInbox from './TickTickInbox';
import Icon from './Icon';
import './AndroidTasks.css';

const tabs=[['workspace','Мой план'],['today','Сегодня'],['inbox','Входящие'],
  ['list','Список'],['plan','План жизни'],['stats','Статистика']] as const;

export default function AndroidTasks(p:TaskProps & {
  mode:TaskView; connected:boolean; planContent?:ReactNode; onQuickTask:()=>void;
}) {
  const {mode, connected}=p;
  const manager=useContext(TickTickContext);
  const [tools,showTools]=useState(false);
  const [search,find]=useState(false);
  const today=dayItems(p.quests,p.today).filter(i=>!i.quest.done).length;
  const count=(view:string)=>view==='today'?today:view==='inbox' && connected?manager?.incoming.length:0;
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
      <button aria-label="Синхронизировать задачи с TickTick" className={connected&&!manager?.offline?'mt-live':''}
        disabled={connected && !!(manager?.busy||manager?.dirty||manager?.offline)}
        onClick={()=>{if(connected && manager) void manager.refreshAll();else p.notify('Подключи TickTick в профиле.');}}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M21 4v6h-6M3 20v-6h6M3 10a9 9 0 0117-2M21 14a9 9 0 01-17 2"/></svg></button>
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
    {mode==='inbox' && (connected ? <TickTickInbox compact state={p.state} onChange={p.onChange}/> :
      <p className="mt-note">Подключи TickTick в профиле, чтобы разобрать входящие задачи.</p>)}
  </div>;
}
