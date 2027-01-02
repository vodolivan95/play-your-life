import { useState } from 'react';
import { spheres, type Quest } from '../game';
import { calendarItem, parseDay, addDays } from '../tasksCalendar';
import { initialList, smartTasks } from '../smartTasks';
import { matchesTaskStatus } from '../taskSummary';
import { applyBatch, batchActions } from '../taskBatch';
import { Row, Group, type TaskProps } from './AndroidTaskParts';
import TaskBatch from './TaskBatch';
import GoalTaskList from './GoalTaskList';
import Icon from './Icon';

type Filter='all'|'undated'|'overdue'|'today'|'completed'|'loose'|'week';
export default function AndroidList({p,search}:{p:TaskProps; search:boolean}) {
  const [filter,setFilter]=useState<Filter>('all');
  const [grouping,setGrouping]=useState('project');
  const [picked,setPicked]=useState<string[]>();
  const [options,setOptions]=useState(initialList);
  const [advanced,setAdvanced]=useState(false);
  const {today,state,quests}=p;
  const source=smartTasks(quests,state,{...options,completed:filter==='completed'},today);
  const late=source.filter(q=>matchesTaskStatus(q,'overdue',today)).length;
  const shown=source.filter(q=>{
    if(filter==='all') return true;
    if(filter==='loose') return !q.goalId;
    if(filter==='week') {
      const item=calendarItem(q);
      return item && (item.spanStartDay??item.day)<=addDays(today,6) && (item.spanEndDay??item.day)>=today;
    }
    return matchesTaskStatus(q,filter,today);
  });
  const selected=shown.filter(q=>picked?.includes(q.id) && !q.done && !q.wontDo);
  const projects=new Map(state.goals.map(g=>[g.id,g]));
  const groups=new Map<string,Quest[]>();
  const sphere=(q:Quest)=>spheres.find(s=>s.id===q.sphere);
  for(const q of shown) {
    const key= grouping==='project' ? (q.goalId && projects.has(q.goalId)?q.goalId:'') :
      grouping==='sphere'?q.sphere:grouping==='day'?calendarItem(q)?.day??'Без даты':'Все задачи';
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(q);
  }
  function change(f:Filter){setFilter(f);setPicked(undefined);}
  function label(q:Quest) {
    const day=calendarItem(q)?.day;
    if (!day) return 'Без даты';
    if(day===today) return 'Сегодня';
    if(day===addDays(today,1)) return 'Завтра';
    if(day===addDays(today,-1)) return 'Вчера';
    return parseDay(day).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:day.slice(0,4)!==today.slice(0,4)?'numeric':undefined});
  }
  if(advanced) return <><button className="mt-secondary" onClick={()=>setAdvanced(false)}>‹ К списку</button>
    {(filter==='overdue'||filter==='completed') && <button className="mt-link" onClick={()=>change('all')}>
      {filter==='overdue'?'Просрочено':'Выполнено'} · Сбросить ×</button>}
    <GoalTaskList key={filter} {...p} quests={filter==='completed'||filter==='overdue'?quests.filter(q=>matchesTaskStatus(q,filter,today)):quests}
      initialOptions={{...options,project:filter==='loose'?'-':'',
        period:filter==='today'||filter==='week'?filter:filter==='undated'?'none':''}}
      statusFilter={filter==='completed'?'completed':undefined}/></>;
  return <section className="gtl-smart mt-list" aria-label="Список задач">
    <div className="mt-search mt-flex">
      <Icon name="search" size={20}/>
      <input type="search" maxLength={100} autoFocus={search} placeholder="Найти задачу" value={options.query} aria-label="Найти задачу"
        onChange={e=>{setOptions({...options,query:e.target.value});setPicked(undefined);}}/>
      <button aria-label="Фильтры" onClick={()=>setAdvanced(true)}><Icon name="settings"/></button>
    </div>
    {options.query.trim() && <button className="mt-link" onClick={() => p.onCreate({ name: options.query.trim() })}>＋ Создать задачу из поиска</button>}
    <div className="mt-chips">
      <button aria-pressed={filter==='all'} onClick={()=>change('all')}>Все</button>
      <button aria-pressed={filter==='overdue'} onClick={()=>change('overdue')}>Просрочено {late>0 && <span>{late}</span>}</button>
      <button aria-pressed={filter==='undated'} onClick={()=>change('undated')}>Без даты</button>
      <select aria-label="Ещё фильтры" value={['all','overdue','undated'].includes(filter)?'':filter}
        onChange={e=>change(e.target.value as Filter)}>
        <option value="" disabled>Ещё</option><option value="today">Сегодня</option>
        <option value="week">Неделя</option><option value="completed">Выполнено</option><option value="loose">Без проекта</option>
      </select>
    </div>
    <div className="mt-flex mt-list-tools">
      <select aria-label="Группировка задач" value={grouping} onChange={e=>setGrouping(e.target.value)}>
        <option value="project">По проектам</option><option value="sphere">По сферам</option>
        <option value="day">По датам</option><option value="all">Без группировки</option>
      </select>
      <button onClick={()=>setPicked(picked?undefined:[])}>{picked?'Отмена':'Выбрать'}</button>
    </div>
    {picked && <TaskBatch tasks={selected}
      invert={()=>setPicked(shown.filter(q=>!q.done && !picked.includes(q.id)).map(q=>q.id))}
      apply={(action,value)=>{
        try {
          const ids=selected.map(q=>q.id);
          p.onChange(applyBatch(state,p.ownerId,ids,action,value));
          setPicked(undefined);
          p.notify(batchActions[action]+' · '+ids.length);
        } catch(e){p.notify((e as Error).message);}
      }}/>}
    {[...groups].map(([key,tasks])=>{
      const g=projects.get(key);
      const title=grouping==='project'?g?.name??'Без проекта':grouping==='sphere'?sphere(tasks[0])?.name??key:key;
      return <Group key={grouping+key} title={title} count={tasks.length} tone="folder">
        {tasks.map(q=><Row key={q.id} p={p} q={q} label={label(q)}
          action={picked && !q.done?<input type="checkbox" aria-label={'Выбрать '+q.name} checked={picked.includes(q.id)}
            onChange={e=>setPicked(e.target.checked?[...picked,q.id]:picked.filter(id=>id!==q.id))}/>:undefined}
          detail={grouping==='project' ? g?.stages?.find(s=>s.id===q.stageId)?.name || sphere(q)?.name : undefined}
          tone={matchesTaskStatus(q,'overdue',today)?'late':calendarItem(q)?.day===today?'later':''}/>)}
      </Group>;
    })}
    {!shown.length && <p className="mt-note">Подходящих задач нет.</p>}
    <button className="mt-link" onClick={()=>setAdvanced(true)}>Фильтры, подборки и порядок</button>
    <button className="mt-fab" aria-label="Новая задача" onClick={()=>p.onCreate()}><Icon name="plus" size={28}/></button>
  </section>;
}
