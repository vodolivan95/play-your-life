import TimeField from './TimeField';
import { useState } from 'react';
import { useDeviceSetting } from './useDeviceSetting';
import { spheres, type Quest } from '../game';
import { matchesTaskStatus, taskOverdueDay } from '../taskSummary';
import { formatFocus } from '../focusCore';
import { addDays, calendarDay, calendarSegmentsForDay, parseDay, type CalendarItem } from '../tasksCalendar';
import {
  agendaDefaults, availability, backlog, clockText, emptySearch, endDay, isAgendaSettings, isSavedSearch, priority, priorityNames, startDay,
  type AgendaContext, type AgendaSettings, type CalendarSearch,
} from '../calendarTools';


type Options = [string,string][];
type Panel = 'find'|'day'|'display';
export type Schedule = (q: Quest, day: string, start?: string, end?: string) => void;
export type CalendarPanelProps = {
  ownerId: string; day: string; today: string; now: Date; context: AgendaContext; quests: Quest[];
  all: CalendarItem[]; results: CalendarItem[]; query: CalendarSearch; change: (f: CalendarSearch)=>void;
  settings: AgendaSettings; save: (prefs: AgendaSettings)=>void;
  select: (day: string)=>void; pick: (day: string)=>void; open: (item: CalendarItem)=>void; edit: (q: Quest)=>void;
  schedule?: Schedule; create?: (day:string,start:string,end:string)=>void; close: ()=>void; reset?:()=>void;
};
const caption = (day: string) => parseDay(day).toLocaleDateString('ru-RU',{day:'numeric', month:'short',year:'numeric'});
const windowText = ({start,end}:{start:number;end:number}) => clockText(start)+' – '+clockText(end);

function Choice({title,value,options,change}: {title:string; value:string; options:Options; change:(value:string)=>void}) {
  return <label>{title}<select value={value} onChange={e=>change(e.target.value)}>
    {options.map(([id,text])=><option key={id} value={id}>{text}</option>)}
  </select></label>;
}
function Find({query:f,reset,change,context,results,pick,open,today,ownerId}: CalendarPanelProps) {
  const [saved,save] = useDeviceSetting('pyl-calendar-filter:'+ownerId,emptySearch,isSavedSearch);
  const hasSaved = Object.values(saved).some(Boolean);
  const same = JSON.stringify(saved)===JSON.stringify(f);
  const [limit,setLimit] = useState(8);
  const patch = (p: Partial<CalendarSearch>)=>{change({...f,...p});setLimit(8);};
  const select = (k:keyof CalendarSearch,title:string,options:Options)=>
    <Choice title={title} value={String(f[k])} options={options} change={v=>patch({[k]:v,...(k==='project'?{stage:''}:{})})}/>;
  const sorted = results.slice().sort((a,b)=>startDay(a).localeCompare(startDay(b)) || (a.start||'').localeCompare(b.start||''));
  const stage = context.goals.find(g=>g.id===f.project)?.stages;
  const ref = f.period==='custom' && f.from ? f.from : f.period==='tomorrow' ? addDays(today,1) : today;
  return <>
    <input type="search" aria-label="Поиск по календарю" placeholder="Название, заметка или пункт чек-листа" maxLength={150} value={f.query} onChange={e=>patch({query:e.target.value})}/>
    <div className="ct-grid">
      {select('period','Когда',[['','Все даты'],['today','Сегодня'],['tomorrow','Завтра'],['week','Ближайшие 7 дней'],['past','Прошлые 7 дней'],['next24','Следующие 24 часа'],['last24','Прошедшие 24 часа'],['late','Просроченные'],['custom','Период']])}
      {select('status','Состояние',[['','Все'],['open','Открытые'],['done','Выполненные'],['skip','Не буду делать']])}
      {f.period==='custom' && <>
        <label>С даты<input type="date" value={f.from} onChange={e=>patch({from:e.target.value})}/></label>
        <label>По дату<input type="date" value={f.to} onChange={e=>patch({to:e.target.value})}/></label>
      </>}
    </div>
    {f.period==='custom' && f.to && f.from>f.to && <p role="alert">Конец периода раньше начала.</p>}
    <details><summary>Уточнить поиск</summary>
      <div className="ct-grid">
        {select('source','Источник',[['','Все'],['local','Play Your Life'],['linked','Связаны с TickTick'],['remote','Входящие TickTick']])}
        {select('priority','Приоритет',[['','Любой'],...Object.entries(priorityNames)])}
        {select('sphere','Сфера',[['','Все сферы'],['sport-health','Спорт и здоровье'],...spheres.map((s):[string,string]=>[s.id,s.name])])}
        {select('project','Проект',[['','Все проекты'],['-','Без проекта'],...context.goals.map((g):[string,string]=>[g.id,g.name])])}
        {!!stage?.length && select('stage','Этап',[['','Все этапы'],...stage.map((s):[string,string]=>[s.id,s.name])])}
        {select('label','Метка',[['','Любая'],['-','Без метки'],...context.labels.map((l):[string,string]=>[l.id,l.name])])}
        {select('timing','Время',[['','Любое'],['clock','По часам'],['all','Весь день'],['span','Несколько дней']])}
        {select('reminder','Мои сигналы',[['','Все'],['yes','С сигналом'],['no','Без сигнала']])}
      </div>
      <div className="ct-chips">
        {([['pinned','Закреплены'],['repeating','Повторы'],['checklist','Открытые пункты'],['deadline','Есть дедлайн'],['pending','Ждут отправки']] as const).map(([k,t])=>
          <button type="button" key={k} aria-pressed={f[k]} onClick={()=>patch({[k]:!f[k]})}>{t}</button>)}
      </div>
      <small>Кавычки ищут точную фразу. Минус перед словом исключает его.</small>
    </details>
    {(hasSaved || Object.values(f).some(Boolean)) && <div className="ct-chips">
      {hasSaved && !same && <button type="button" onClick={()=>patch(saved)}>Мой фильтр</button>}
      {Object.values(f).some(Boolean) && !same && <button type="button" onClick={()=>save(f)}>{hasSaved?'Заменить мой фильтр':'Сохранить фильтр'}</button>}
      {hasSaved && <button type="button" onClick={()=>save(emptySearch)}>Удалить мой фильтр</button>}
    </div>}
    <div className="ct-split"><strong role="status">Найдено · {results.length}</strong><button type="button" onClick={()=>reset?reset():patch(emptySearch)}>Сбросить фильтры</button></div>
    <div className="ct-rows">
      {sorted.slice(0,limit).map(i=>{
        const day = startDay(i)<=ref && endDay(i)>=ref ? ref : startDay(i);
        return <div key={i.quest.id}>
          <button type="button" onClick={()=>open(i)}>{i.quest.name}<small>{caption(startDay(i))} {i.start}{i.spanEndDay && ' – '+caption(i.spanEndDay)}</small></button>
          <button type="button" aria-label={'К дате · '+i.quest.name} onClick={()=>pick(day)}>К дате ›</button>
        </div>;
      })}
    </div>
    {sorted.length>limit && <button type="button" onClick={()=>setLimit(limit+16)}>Показать ещё · {sorted.length-limit}</button>}
  </>;
}

function Display({settings:s,save,pick,day}: CalendarPanelProps) {
  const patch = (p:Partial<AgendaSettings>)=>save({...s,...p});
  return <>
    <div className="ct-grid">
      <Choice title="Порядок задач" value={s.sort} change={sort=>patch({sort})} options={[['time','По времени'],['priority','По приоритету'],['estimate','Сначала короткие'],['name','По названию'],['pin','Закреплённые выше']]}/>
      <Choice title="Группировка" value={s.group} change={group=>patch({group})} options={[['none','Без групп'],['time','Время суток'],['sphere','Сфера'],['project','Проект'],['label','Метка']]}/>
    </div>
    {([['doneLast','Завершённые внизу группы'],['notes','Предпросмотр заметок'],['priorityColors','Цвет флажка по приоритету'],['compact','Компактные строки']] as const).map(([k,t])=>
      <label key={k} className="ct-check"><input type="checkbox" checked={s[k]} onChange={()=>patch({[k]:!s[k]})}/>{t}</label>)}
    <div className="ct-split">
      <button type="button" onClick={()=>save({...s,group:agendaDefaults.group,sort:agendaDefaults.sort,compact:false,priorityColors:false,doneLast:true,notes:false})}>По умолчанию</button>
      <button type="button" className="ct-primary" onClick={()=>pick(day)}>Открыть список</button>
    </div>
  </>;
}

function Plan({all,quests,day,now,today,settings:s,save,open,edit,schedule,create,pick,select,results}: CalendarPanelProps) {
  const [start,setStart] = useState(s.start);
  const [end,setEnd] = useState(s.end);
  const [late,setLate] = useState(false);
  const [query,setQuery] = useState('');
  const [fit,setFit] = useState(false);
  const [limit,setLimit] = useState(6);
  const valid = isAgendaSettings({...s,start,end});
  const {gaps,conflicts,busy} = availability(all,day,s,today,now);
  const tasks = backlog(quests,today,late,query);
  const undatedCount = quests.filter(q => matchesTaskStatus(q, "undated", today)).length;
  const overdueCount = quests.filter(q => matchesTaskStatus(q, "overdue", today)).length;
  const match = (q:Quest) => q.estimateMinutes && gaps.find(g=>g.end-g.start>=q.estimateMinutes!);
  const shown = tasks.filter(q=>!valid || !fit || match(q));
  return <>
    <div className="ct-grid"><label>Дата плана<input type="date" value={day} min="1000-01-01" max="9999-12-31" onChange={e=>{
      const value = e.target.value;
      if (value && e.target.validity.valid) select(value);
    }}/></label><button type="button" onClick={()=>pick(day)}>К списку ›</button></div>
    <div className="ct-chips">
      <button type="button" onClick={()=>select(today)}>Сегодня</button>
      <button type="button" onClick={()=>select(addDays(today,1))}>Завтра</button>
      <button type="button" onClick={()=>select(addDays(day,1))}>Следующий день ›</button>
    </div>
    <div className="ct-grid">
      <label>Начало дня<TimeField pickerTitle="Начало дня" type="time" value={start} onValueChange={newTime =>{
        const v=newTime; setStart(v);
        if (isAgendaSettings({...s,start:v,end})) save({...s,start:v,end});
      }}/></label>
      <label>Конец дня<TimeField pickerTitle="Конец дня" type="time" value={end} onValueChange={newTime =>{
        const v=newTime; setEnd(v);
        if (isAgendaSettings({...s,start,end:v})) save({...s,start,end:v});
      }}/></label>
    </div>
    {!valid && <p role="alert">Выберите конец дня позже начала.</p>}
    <div className="ct-grid">
      <Choice title="Свободно от" value={s.gap} change={gap=>save({...s,gap})} options={['15','30','45','60','90','120'].map(n=>[n,n+' мин'])}/>
      <span>Занято в эти часы<strong>{valid ? formatFocus(busy*60) : '—'}</strong></span>
    </div>
    <small>Учитываются все открытые дела с временем, включая скрытые фильтрами. Для одиночного времени резервируется до часа, как в сетке.</small>
    {!!conflicts.length && <details open><summary>Пересекаются · {conflicts.length}</summary>
      <div className="ct-chips">{conflicts.map(i=><button type="button" key={i.quest.id} onClick={()=>open(i)}>{i.start} {i.quest.name}</button>)}</div>
    </details>}
    {valid && <><strong>Свободное время</strong>
      {gaps.length ? <div className="ct-chips">{gaps.map(g=><button type="button" key={g.start}
        aria-label={'Создать задачу · '+windowText(g)} onClick={()=>create?.(day,clockText(g.start),clockText(g.start+Number(s.gap)))}>{windowText(g)}</button>)}</div>
        : <small>Подходящих промежутков нет.</small>}
      {gaps.length>0 && <small>Нажмите на промежуток для новой задачи на {s.gap} мин.</small>}
    </>}
    <div className="ct-tabs">
      <button type="button" aria-pressed={!late} aria-label="Не запланировано" onClick={()=>{setLate(false);setLimit(6);}}>Не запланировано <b>{undatedCount}</b></button>
      <button type="button" aria-pressed={late} aria-label="Просрочено" onClick={()=>{setLate(true);setFit(false);setLimit(6);}}>Просрочено <b>{overdueCount}</b></button>
    </div>
    <input aria-label="Найти дело для планирования" type="search" placeholder="Поиск среди дел" value={query} onChange={e=>setQuery(e.target.value)}/>
    {!late && valid && <label className="ct-check"><input type="checkbox" checked={fit} onChange={()=>setFit(!fit)}/>Оценка помещается в свободное время</label>}
    {late && <small>Для просроченного дедлайна откройте настройки задачи. Без отдельного дедлайна переносится дата расписания, время сохраняется.</small>}
    <div className="ct-rows">{shown.slice(0,limit).map(q=>{
      const slot = !late && valid && match(q);
      const deadline = calendarDay(q.deadlineAt);
      const editDeadline = late && !!deadline && deadline < today;
      return <div key={q.id}>
        <button type="button" onClick={()=>edit(q)}>{q.name}<small>{priorityNames[priority(q)]}{q.estimateMinutes ? ' · '+formatFocus(q.estimateMinutes*60) : ''}{late && ' · '+caption(taskOverdueDay(q)!)}</small></button>
        <span>
          {slot && <button type="button" aria-label={'В свободное время · '+q.name} onClick={()=>schedule?.(q,day,clockText(slot.start),clockText(slot.start+q.estimateMinutes!))}>{clockText(slot.start)} – {clockText(slot.start+q.estimateMinutes!)}</button>}
          {editDeadline
            ? <button type="button" aria-label={'Изменить дедлайн · '+q.name} onClick={()=>edit(q)}>Изменить дедлайн</button>
            : <button type="button" disabled={day<today} aria-label={'Назначить на выбранный день · '+q.name} onClick={()=>schedule?.(q,day)}>{late?'Перенести':'На день'}</button>}
        </span>
      </div>;
    })}</div>
    <DayText key={day} day={day} results={results}/>
    {!shown.length && <small>Подходящих задач нет.</small>}
    {day<today && <small>Для назначения выберите сегодня или будущую дату.</small>}
    {shown.length>limit && <button type="button" onClick={()=>setLimit(limit+10)}>Ещё задачи · {shown.length-limit}</button>}
  </>;
}

function DayText({day,results}: {day:string; results:CalendarItem[]}) {
  const [status,message] = useState('');
  const list = calendarSegmentsForDay(results,day);
  if (!list.length) return null;
  const text = [caption(day),...list.map(i=>[
    i.quest.done?'✓':i.quest.wontDo?'×':'○',
    i.start || (i.spanPart ? 'Период' : 'Весь день'),i.quest.name,
  ].join(' '))].join('\n');
  return <details>
    <summary>План текстом · {list.length}</summary>
    <textarea readOnly aria-label="Задачи дня текстом" rows={6} value={text} onFocus={e=>e.target.select()}/>
    <button type="button" onClick={async ()=>{
      try { await navigator.clipboard.writeText(text); message('План скопирован'); }
      catch { message('Выделите текст выше и скопируйте вручную.'); }
    }}>Скопировать план</button>
    <small role="status">{status}</small>
  </details>;
}

export default function CalendarTools(props: CalendarPanelProps) {
  const [panel,setPanel] = useState<Panel>('find');
  return <section className="ct-panel" aria-label="Инструменты календаря">
    <div className="ct-tabs">
      {([['find','Поиск'],['day','План дня'],['display','Вид списка']] as const).map(([id,name])=>
        <button key={id} type="button" aria-pressed={panel===id} onClick={()=>setPanel(id)}>{name}</button>)}
    </div>
    {panel==='find' ? <Find {...props}/> : panel==='day' ? <Plan {...props}/> : <Display {...props}/>}
    <button type="button" onClick={props.close}>Вернуться в календарь</button>
  </section>;
}
