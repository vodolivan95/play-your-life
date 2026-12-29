import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { type CalendarItem } from '../tasksCalendar';
import { emptySearch, isSavedSearch, type CalendarSearch } from '../calendarTools';
import { clock, dayDefaults, dayBlocks, dayLoad, duration, isDayPrefs, longModes, type DayPrefs, type LongMode } from '../dayLayout';
import { useDeviceSetting } from './useDeviceSetting';

const titles = {
  display:'Вид дня', long:'Длинные задачи', overlap:'Пересечение задач', filters:'Фильтры',
  views:'Мои представления', load:'Загрузка и свободное время', add:'Добавить задачу',
};
export type Sheet=keyof typeof titles;
const paths={
  now:'M12 6v6l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  display:'M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11M9 4h4v4H9zM14 10h4v4h-4zM6 16h4v4H6z',
  long:'M5 15H2V3h13v3 M9 9h12v12H9z',
  overlap:'M3 4h7v13H3zM14 8h7v13h-7z',
  filters:'M2 4h20l-8 9v8l-4-2v-6z',
  views:'M6 3h12v18l-6-4-6 4z',
  load:'M3 19V9h4v10zM10 19V3h4v16zM17 19v-7h4v7z',
};
export function DayActions({show,jump,p,sync}:{show:(s:Sheet)=>void;jump:()=>void;p:DayPrefs;sync?:ReactNode}){
  return <>{(Object.keys(paths) as (keyof typeof paths)[]).map(k=>
    <button type="button" key={k} onClick={()=>k==='now'?jump():show(k)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={paths[k]}/></svg>
      <span>{k==='now'?'К текущему времени':titles[k]}{k==='long' && <small aria-hidden="true">{longModes[p.long][0]}</small>}</span>
      {k!=='now' && <b aria-hidden="true">›</b>}
    </button>)}
    {sync}
  </>;
}

export function DayDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} aria-label={title} className="dy-sheet"
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget) close();}}>
    <div><header><strong>{title}</strong><button type="button" aria-label="Закрыть" onClick={close}>×</button></header>
      <div className="dy-content">{children}</div>
      <button type="button" className="dy-ok" onClick={close}>Готово</button>
    </div>
  </dialog>;
}
type Preset={name:string;p:DayPrefs;query:CalendarSearch};
function isViews(value:unknown):value is Preset[]{
  return Array.isArray(value) && value.every(v=>v && typeof v.name==='string' && isDayPrefs(v.p) && isSavedSearch(v.query));
}
const builtins:Preset[]=[
  {name:'Все задачи',p:dayDefaults,query:emptySearch},
  {name:'Рабочий день',p:{...dayDefaults,from:10,until:19,fold:true,height:52},query:{...emptySearch,sphere:'career'}},
  {name:'Личные дела',p:dayDefaults,query:{...emptySearch,sphere:'tasks'}},
  {name:'Спорт и здоровье',p:dayDefaults,query:{...emptySearch,sphere:'sport-health'}},
  {name:'Совместные задачи',p:{...dayDefaults,shared:true},query:emptySearch},
];
type Props={
  panel:Sheet; close:()=>void; p:DayPrefs; save:(p:DayPrefs)=>void; list:CalendarItem[]; all:CalendarItem[];
  ownerId:string; search:CalendarSearch; change:(q:CalendarSearch)=>void; filters:()=>void;
  add:()=>void;quick?:()=>void;slot:(a:string,b:string)=>void;open:(i:CalendarItem)=>void;
};
export function DaySettings({panel,close,p,save,list,all,ownerId,search,change,filters,add,quick,slot,open}:Props){
  const [views,setViews]=useDeviceSetting<Preset[]>('pyl-day-views:'+ownerId,[],isViews);
  const [name,setName]=useState('');
  const patch=(delta:Partial<DayPrefs>)=>save({...p,...delta});
  const options=(key:keyof DayPrefs,label:string,values:(string|number)[],labels?:string[])=>
    <label key={key}>{label}<select value={String(p[key])} onChange={e=>patch({[key]:typeof p[key]==='number'? Number(e.target.value):e.target.value})}>
      {values.map((v,i)=><option value={v} key={v}>{labels?.[i]??v}</option>)}
    </select></label>;
  const toggle=(key:keyof DayPrefs,label:string)=><label>{label}<input type="checkbox" checked={!!p[key]} onChange={e=>patch({[key]:e.target.checked})}/></label>;
  const hours=Array.from({length:25},(_,i)=>i);
  const blocks=dayBlocks(list,p);
  const load=dayLoad(list,blocks,p);
  const people=[...new Set(all.flatMap(i=>i.quest.details?.participants?.filter(a=>a.role==='assignee').map(a=>a.name)??[]))].sort();
  if(p.assignee && !people.includes(p.assignee)) people.push(p.assignee);
  return <DayDialog title={titles[panel]} close={close}>
    {panel==='add' && <>
      <button type="button" onClick={()=>{close();add();}}>Новая задача</button>
      {quick && <button type="button" onClick={()=>{close();quick();}}>Быстрая задача</button>}
    </>}
    {panel==='display' && <>
      <div className="dy-presets">{[32,48,74].map((h,i)=><button type="button" key={h} aria-pressed={p.height===h}
        onClick={()=>patch({height:h})}>{['Компактно','Обычно','Подробно'][i]}</button>)}</div>
      <label>Высота часа · {p.height} px<input type="range" min="24" max="150" value={p.height} onChange={e=>patch({height:+e.target.value})}/></label>
      {options('step','Деления сетки',[15,30,60],['15 мин','30 мин','1 час'])}
      {options('from','Начало дня',hours.slice(0,p.until),hours.map(h=>clock(h*60)))}
      {options('until','Конец дня',hours.slice(p.from+1),hours.slice(p.from+1).map(h=>clock(h*60)))}
      {toggle('fold','Свернуть ночные часы')}
      {toggle('compactGaps','Сжать пустые интервалы')}
      {options('allDay','Весь день',['auto','always','hide'],['Если есть задачи','Всегда','Скрыть'])}
      {options('done','Выполненные',['show','dim','hide'],['Показывать','Затемнять','Скрыть'])}
      {toggle('current','Линия текущего времени')}
      {toggle('zoom','Масштаб двумя пальцами')}
      <small>Границы дня задают начало прокрутки, ночные часы и период расчёта загрузки. Все 24 часа доступны.</small>
    </>}
    {panel==='long' && <>
      {(Object.keys(longModes) as LongMode[]).map(k=><button type="button" key={k} className="dy-choice" aria-pressed={p.long===k} onClick={()=>patch({long:k})}>
        <i className={'dy-thumb '+k} aria-hidden="true"><i/></i>
        <span>{longModes[k][0]}<small>{longModes[k][1]}</small></span><i className="dy-radio"/>
      </button>)}
      {options('threshold','Считать длинными',[2,3,4,6,8],[2,3,4,6,8].map(n=>'от '+n+' ч'))}
      <label>Яркость фона · {p.opacity}%<input type="range" min="5" max="80" step="5" value={p.opacity} onChange={e=>patch({opacity:+e.target.value})}/></label>
      {toggle('caption','Название и длительность')}
      {toggle('countBackground','Учитывать фон и полосы в загрузке')}
      <details><summary>Отдельные задачи · {blocks.length}</summary>
        {blocks.map(({item:{quest:q}})=><label key={q.id}>{q.name}
          <select value={Object.hasOwn(p.overrides,q.id)?p.overrides[q.id]:''} onChange={e=>{
            const overrides={...p.overrides};
            if(e.target.value) overrides[q.id]=e.target.value as LongMode;
            else delete overrides[q.id];
            patch({overrides});
          }}>
            <option value="">По умолчанию</option>
            {Object.entries(longModes).map(([id,[label]])=><option key={id} value={id}>{label}</option>)}
          </select>
        </label>)}
      </details>
    </>}
    {panel==='overlap' && <>
      {options('overlap','Раскладка',['auto','parallel','cascade','group'],['Авто','Параллельно','Каскадом','Группировать'])}
      {options('limit','Максимум колонок',[2,3,4])}
      {toggle('warn','Предупреждать о пересечениях')}
      <small>Когда колонок больше лимита, нажми на группу, чтобы увидеть все задачи. Совпадающее время разрешено.</small>
    </>}
    {panel==='filters' && <>
      {options('assignee','Исполнитель',['',...people],['Любой',...people])}
      {toggle('shared','Только совместные задачи')}
      <button type="button" onClick={()=>{close();filters();}}>Сферы, проекты, этапы и другие фильтры ›</button>
      <button type="button" onClick={()=>{change(emptySearch);patch({assignee:'',shared:false});}}>Сбросить фильтры</button>
    </>}
    {panel==='views' && <>
      {[...builtins,...views].map((v,i)=><div className="dy-view" key={v.name}>
        <button type="button" onClick={()=>{save({...v.p,overrides:p.overrides});change(v.query);close();}}>{v.name}</button>
        {i>=builtins.length && <button type="button" aria-label={'Удалить '+v.name} onClick={()=>setViews(views.filter(a=>a.name!==v.name))}>×</button>}
      </div>)}
      <input placeholder="Название представления" aria-label="Название представления" maxLength={50} value={name} onChange={e=>setName(e.target.value)}/>
      <button type="button" disabled={!name.trim() || builtins.some(v=>v.name===name.trim())} onClick={()=>{
        setViews([...views.filter(v=>v.name!==name.trim()),{name:name.trim(),p:{...p,overrides:{}},query:search}]);setName('');
      }}>{views.some(v=>v.name===name.trim())?'Обновить представление':'Сохранить текущий вид'}</button>
      <small>На этом устройстве сохраняются фильтры, масштаб и настройки. Исключения для отдельных задач действуют во всех видах.</small>
    </>}
    {panel==='load' && <>
      <strong>{clock(p.from*60)}–{clock(p.until*60)} · занято {load.percent}%</strong>
      <progress value={load.percent} max={100}/>
      <span>В плане {duration(load.busy)} · свободно {duration(load.free)}</span>
      <small>По всей выбранной дате без поисковых фильтров. {p.countBackground?'Фон и полосы учтены.':'Фон и полосы исключены.'}</small>
      {load.gaps.map(g=><button type="button" key={g.start} disabled={g.start>=1439} onClick={()=>{close();slot(clock(g.start),clock(Math.min(1439,g.end,g.start+30)));}}>
        {clock(g.start)}–{clock(g.end)} · {duration(g.end-g.start)} ＋</button>)}
      {load.conflicts.size>0 && <strong>Пересекаются</strong>}
      {list.filter(i=>load.conflicts.has(i.quest.id)).map(i=><button key={i.quest.id} type="button" onClick={()=>{close();open(i);}}>{i.quest.name}</button>)}
    </>}
  </DayDialog>;
}
