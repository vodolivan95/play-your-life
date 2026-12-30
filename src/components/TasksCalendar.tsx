import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { spheres } from '../game';
import CalendarTools, { type Schedule } from './CalendarTools';
import { agendaDefaults, emptySearch, findEvents, isAgendaSettings } from '../calendarTools';
import type { Goal, Quest, TaskLabel } from '../game';
import {
  calendarDays,
  mergeCalendarItems,
  calendarSegmentsForDay,
  timedColumnsForDay,
  calendarViews,
  daySummary,
  minutesOf,
  minutesUntil,
  nextItem,
  parseDay,
  questReward,
  shiftAnchor,
  weekLoad,
} from '../tasksCalendar';
import type { CalendarItem, CalendarView } from '../tasksCalendar';
import type { IncomingTask } from '../ticktickInbox';
import { monthLayout, monthTasks } from '../androidMonth';
import { useMonthSpace } from './useMonthSpace';
import { isBoolean, useDeviceSetting } from './useDeviceSetting';
import { Agenda, DateStrip, QuarterGrid, ViewMenu, WeekCards, YearGrid } from './CalendarViews';
import './TasksCalendar.css';
import './CalendarViews.css';
import './CalendarTools.css';
import { dayDefaults, dayBlocks, dayLoad, isDayPrefs } from '../dayLayout';
import DayTimeline from './DayTimeline';
import { DayActions, DayDialog, DaySettings, type Sheet } from './DayControls';
import { useSharedCalendar } from './useSharedCalendar';
import './DayTimeline.css';

if (import.meta.env.VITE_ANDROID_APP === 'true') void import('./AndroidMonth.css');

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const monthGenitive = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const firstHour = 0;
const lastHour = 24;
const hourHeight = 48;

const sphereOf = (id: string) => spheres.find((s) => s.id === id);
const colorOf = (quest: Quest) => sphereOf(quest.sphere)?.color ?? '#6aa6ff';
const longDate = (key: string) => {
  const date = parseDay(key);
  return `${date.getDate()} ${monthGenitive[date.getMonth()]}`;
};
const itemDateRange = (item: CalendarItem) => item.spanStartDay && item.spanEndDay
  ? `${longDate(item.spanStartDay)}${item.spanStartTime ? `, ${item.spanStartTime}` : ''} — ${longDate(item.spanEndDay)}${item.spanEndTime ? `, ${item.spanEndTime}` : ''}`
  : `${longDate(item.day)}${item.start ? `, ${item.start}–${item.end}` : ', весь день'}`;
const resizeStep = 5;
const minDuration = 15;
const isCalendarView = (value: unknown): value is CalendarView => calendarViews.some(view => view.id === value);
const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** Время по положению курсора в колонке дня: привязка к 5 минутам, в пределах видимых часов. */
const timeFromOffset = (y: number) => {
  const raw = firstHour * 60 + (y / hourHeight) * 60;
  const snapped = Math.round(raw / resizeStep) * resizeStep;
  return Math.max(firstHour * 60, Math.min(lastHour * 60 - 1, snapped));
};

function Chip({ item, selected, onPick, onDragStart, onDragEnd, dragging }: { item: CalendarItem; selected: boolean; onPick: () => void; onDragStart: (e: DragEvent) => void; onDragEnd: () => void; dragging: boolean }) {
  const { quest } = item;
  // Перенос связанных с TickTick задач тоже разрешён: новая дата уходит туда обычным обменом.
  const movable = item.source !== 'ticktick' && item.source!=='shared' && !quest.done && !quest.wontDo;
  const spanLead = item.spanPart === 'start'
    ? `Начало${item.spanStartTime ? ` ${item.spanStartTime}` : ''} · `
    : item.spanPart === 'middle'
      ? 'Продолжение · '
      : item.spanPart === 'end'
        ? `Окончание${item.spanEndTime ? ` ${item.spanEndTime}` : ''} · `
        : '';
  const spanTitle = item.spanStartDay && item.spanEndDay
    ? ` · период ${item.spanStartDay}${item.spanStartTime ? ` ${item.spanStartTime}` : ''} — ${item.spanEndDay}${item.spanEndTime ? ` ${item.spanEndTime}` : ''}`
    : '';
  const statusTitle = quest.done ? ' · Выполнено' : quest.wontDo ? ' · Не буду делать' : '';
  return (
    <button
      type="button"
      className={`tcal-chip${quest.done ? ' is-done' : ''}${quest.wontDo ? ' is-wontdo' : ''}${item.source === 'ticktick' ? ' is-ticktick' : ''}${item.spanPart ? ` is-range is-range-${item.spanPart}` : ''}${selected ? ' is-selected' : ''}${dragging ? ' is-dragging' : ''}`}
      style={{ '--c': colorOf(quest) } as CSSProperties}
      onClick={onPick}
      draggable={movable}
      onDragStart={movable ? onDragStart : undefined}
      onDragEnd={onDragEnd}
      title={`${quest.name}${statusTitle}${spanTitle}${item.source === 'ticktick' ? ' · из TickTick' : quest.tickTickSharedAt ? ' · перенос уйдёт в TickTick' : ''}`}
    >
      <span className="cal-chip-info">{spanLead}{item.start && item.start+' '}</span>{`${quest.pinned ? '📌 ' : ''}${item.source === 'ticktick' || quest.tickTickSharedAt ? '⟳ ' : ''}${quest.name}`}
    </button>
  );
}

/** Календарь сайта и приложения с общим набором задач. Нажатие на число в сетке разворачивает день, колесо мыши листает задачи. */
export default function TasksCalendar({
  quests,
  today,
  ownerId = 'local',
  standalone = false, syncNotice, sharedSpace, quick, syncAction, actions, goals = [], labels = [], focusTotals, onSchedule, onAdd, onComplete, pendingTaskIds,
  onCreate,
  onOpen,
  incoming = [],
  onOpenIncoming,
  onMove,
  onResize,
}: {
  quests: Quest[];
  today: string;
  ownerId?: string;
  standalone?: boolean;
  syncNotice?: string; sharedSpace?:string; quick?:()=>void; syncAction?:ReactNode;
  actions?: ReactNode;
  goals?: Goal[];
  labels?: TaskLabel[];
  focusTotals?: Map<string,number>;
  onSchedule?: Schedule;
  onAdd?: (day: string) => void;
  onComplete?: (task: Quest) => void;
  pendingTaskIds?: ReadonlySet<string>;
  onCreate?: (day: string, start: string, end: string) => void;
  onOpen: (quest: Quest) => void;
  /** Внешняя задача открывается по её ID в TickTick. */
  incoming?: IncomingTask[];
  onOpenIncoming?: (remoteId: string) => void;
  /** Перенос задачи на другой день перетаскиванием: столько дней сдвинуть срок. */
  onMove?: (quest: Quest, days: number) => void;
  /** Протяжка начала/конца задачи за стрелочку на краю блока: новые «ЧЧ:ММ» начала и конца в тот же день. */
  onResize?: (quest: Quest, day: string, start: string, end: string) => void;
}) {
  const [view, setView] = useDeviceSetting<CalendarView>(`pyl-calendar-view:${ownerId}`, 'month', isCalendarView);
  const dayView=view==='day';
  const [prefs,savePrefs]=useDeviceSetting('pyl-day-layout-v1:'+ownerId,dayDefaults,isDayPrefs);
  const [sheet,setSheet]=useState<Sheet|null>(null);
  const [sharedInfo,inspect]=useState<CalendarItem|null>(null);
  const shared=useSharedCalendar(dayView && prefs.shared,ownerId,sharedSpace);
  const [jump,setJump]=useState(0);
  const mobileMonth = standalone && view === 'month';
  const swipe = useRef<number | null>(null);
  const { gridRef, height } = useMonthSpace(mobileMonth);
  const [hideDone, setHideDone] = useDeviceSetting('pyl-month-hide-done:'+ownerId, false, isBoolean);
  const [showNotice, setShowNotice] = useState(false);
  const [cards, setCards] = useDeviceSetting<boolean>('pyl-calendar-cards:'+ownerId, standalone, (v): v is boolean => typeof v === 'boolean');
  const board = view === 'week' && cards;
  const [selection, setSelection] = useDeviceSetting<{day: string; saved: string}>('pyl-calendar-day:'+ownerId, {day:today,saved:today},
    (v): v is {day: string; saved:string} => !!v && typeof v === 'object' && 'saved' in v && 'day' in v && typeof v.saved === 'string' && typeof v.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.day) && Number.isFinite(Date.parse(v.day)));
  const anchor = selection.saved === today ? selection.day : today;
  const setAnchor = (day: string) => setSelection({day,saved:today});
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {clearInterval(timer); document.removeEventListener('visibilitychange', refresh);};
  }, []);
  const hoursRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hoursRef.current) hoursRef.current.scrollTop = hourHeight * 7 - 10;
  }, [view, board]);
  const [expanded, setExpanded] = useState({ day: '', today });
  const focus = expanded.today === today ? expanded.day : '';
  const setFocus = (day: string) => setExpanded({ day, today });
  const [chooseMonth, setChooseMonth] = useState(false);
  const agendaRef = useRef<HTMLElement>(null);
  const [selectedId, setSelectedId] = useState('');
  const [draggedId, setDraggedId] = useState('');
  const [draggedDay, setDraggedDay] = useState('');
  const [overDay, setOverDay] = useState('');
  const [resize, setResize] = useState<{ id: string; day: string; edge: 'start' | 'end'; colTop: number; start: string; end: string } | null>(null);
  const suppressClick = useRef(false);
  const all = useMemo(() => mergeCalendarItems(quests, incoming), [quests, incoming]);
  const context = { goals, labels, pending:pendingTaskIds };
  const [tools, setTools] = useState(false);
  const [search, setSearch] = useState(emptySearch);
  const [settings, save] = useDeviceSetting('pyl-agenda-v1:'+ownerId,agendaDefaults,isAgendaSettings);
  const extraFilters=dayView && !!(prefs.assignee || prefs.shared);
  const filtered = Object.values(search).some(Boolean) || extraFilters;
  const source=dayView && prefs.shared ? [...all.filter(i=>i.quest.sphere==='together'),...shared.items] : all;
  const visible=dayView?source.filter(i=>(prefs.done!=='hide' || !i.quest.done)
    && (!prefs.assignee || i.quest.details?.participants?.some(a=>a.role==='assignee' && a.name===prefs.assignee))):source;
  const items = filtered ? findEvents(visible,search,context,today,now) : visible;
  const dayList=dayView?calendarSegmentsForDay(items,anchor):[];
  const entireDay=dayView?calendarSegmentsForDay(source,anchor):[];
  const untimed=dayList.filter(i=>!i.start);
  const loadInfo=dayLoad(entireDay,dayBlocks(entireDay,prefs),prefs);
  const resetFilters=()=>{
    setSearch(emptySearch);
    if(extraFilters)savePrefs({...prefs,assignee:'',shared:false});
  };
  const trigger = useRef<HTMLButtonElement>(null);
  const closeTools = () => {
    setTools(false);
    trigger.current?.focus({preventScroll:true});
    trigger.current?.closest('.cal-top')?.scrollIntoView({block:'nearest'});
  };
  // Install native Back handling before the newly rendered tool panel is interactive.
  useLayoutEffect(()=>{
    if (!tools) return;
    const dismiss = (e:Event)=>{
      if ((e instanceof KeyboardEvent && e.key!=='Escape') || document.querySelector('.twin,.cal-popover,.pyl-more,dialog:modal,[aria-modal=true]')) return;
      e.preventDefault();
      if (e.type==='pyl-android-back') e.stopImmediatePropagation();
      closeTools();
    };
    window.addEventListener('keydown',dismiss);
    window.addEventListener('pyl-android-back',dismiss,true);
    return ()=>{
      window.removeEventListener('keydown',dismiss);
      window.removeEventListener('pyl-android-back',dismiss,true);
    };
  },[tools]);
  const openItem = (item: CalendarItem) => {
    if (item.source==='shared') inspect(item);
    else if (item.source !== 'ticktick') onOpen(item.quest);
    else if (item.remoteId) onOpenIncoming?.(item.remoteId);
  };
  const pickItem = (item: CalendarItem) => {
    if(item.source!=='shared') setSelectedId(item.quest.id);
    openItem(item);
  };
  const startDrag = (item: CalendarItem) => (e: DragEvent) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.quest.id);
    e.dataTransfer.setData('application/x-play-your-life-day', item.day);
    setDraggedId(item.quest.id);
    setDraggedDay(item.day);
  };
  const endDrag = () => {
    setDraggedId('');
    setDraggedDay('');
    setOverDay('');
  };
  const allowDrop = (day: string) => (e: DragEvent) => {
    if (!draggedId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (overDay !== day) setOverDay(day);
  };
  const dropOnDay = (day: string) => (e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggedId;
    const sourceDay = e.dataTransfer.getData('application/x-play-your-life-day') || draggedDay;
    endDrag();
    const item = items.find((x) => x.quest.id === id);
    if (!item || item.source === 'ticktick' || !onMove) return;
    const fromDay = sourceDay || item.day;
    if (fromDay === day) return;
    const days = Math.round((parseDay(day).getTime() - parseDay(fromDay).getTime()) / 86400000);
    if (days) onMove(item.quest, days);
  };
  const beginResize = (item: CalendarItem, edge: 'start' | 'end') => (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!onResize || !item.start || !item.end) return;
    e.preventDefault();
    e.stopPropagation();
    const col = (e.currentTarget.closest('.tcal-col') as HTMLElement | null)?.getBoundingClientRect();
    if (!col) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressClick.current = true;
    setResize({ id: item.quest.id, day: item.day, edge, colTop: col.top, start: item.start, end: item.end });
  };
  const trackResize = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!resize) return;
    e.preventDefault();
    const minutes = timeFromOffset(e.clientY - resize.colTop);
    setResize((r) => {
      if (!r) return r;
      if (r.edge === 'start') {
        const start = clockOf(Math.max(0, Math.min(minutes, minutesOf(r.end) - minDuration)));
        return { ...r, start };
      }
      const end = clockOf(Math.min(1439, Math.max(minutes, minutesOf(r.start) + minDuration)));
      return { ...r, end };
    });
  };
  const finishResize = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!resize) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const original = items.find(x => x.quest.id === resize.id);
    if (original) onResize?.(original.quest, resize.day, resize.start, resize.end);
    setResize(null);
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };
  const days = view === 'year' || view === 'list' || board ? [] : calendarDays(view, anchor);
  const anchorDate = parseDay(anchor);

  const summary = daySummary(items, today);
  const upcoming = nextItem(items, now);
  const load = weekLoad(items, today);
  const maxLoad = Math.max(1, ...load.map((x) => x.count));
  const selected = items.find((item) => item.quest.id === selectedId);
  const grid = view === 'month' || view === 'twoWeeks';
  const hideCalendarSummary = view === 'list' || view === 'week' || view === 'twoWeeks';
  const lists = grid ? days.map(day => {
    const list = calendarSegmentsForDay(items, day);
    return mobileMonth ? monthTasks(list, hideDone) : list;
  }) : [];
  const layout = mobileMonth ? monthLayout(lists.map(list => list.length), height) : null;
  const agenda = focus ? lists[days.indexOf(focus)] ?? calendarSegmentsForDay(items, focus) : [];
  function showDay(day: string) {
    setFocus(focus === day ? '' : day);
    if (!mobileMonth && focus !== day && window.matchMedia('(pointer: coarse)').matches)
      requestAnimationFrame(() => agendaRef.current?.scrollIntoView({ block: 'center' }));
  }
  const openWeek = mobileMonth && focus ? Math.floor(days.indexOf(focus) / 7) : -1;
  const opened = layout?.rows[openWeek];
  useEffect(() => {
    if (openWeek < 0 || tools) return;
    function collapse(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (document.querySelector('dialog:modal, .twin[role="dialog"], .pyl-more, .cal-popover')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setExpanded({ day: '', today });
    }
    window.addEventListener('keydown', collapse, true);
    return () => {
      window.removeEventListener('keydown', collapse, true);
    };
  }, [openWeek, today, tools]);
  const ringLength = 2 * Math.PI * 42;
  const until = upcoming ? minutesUntil(upcoming, now) : undefined;
  const upcomingWhen = upcoming
    ? upcoming.day === today
      ? upcoming.start
        ? `${upcoming.start}${until !== undefined ? ` · через ${Math.floor(until / 60)} ч ${until % 60} мин` : ''}`
        : 'сегодня, весь день'
      : `${longDate(upcoming.day)}${upcoming.start ? `, ${upcoming.start}` : ''}`
    : '';

  const goToday = () => { setAnchor(today); setFocus(''); };
  const showDate = (day: string) => { setAnchor(day); setFocus(''); };
  const changeView = (next: CalendarView) => {
    if (focus) setAnchor(focus);
    setTools(false);
    setView(next);
    setFocus('');
  };
  const move = (direction: 1 | -1) => {
    setAnchor(shiftAnchor(view, anchor, direction));
    setFocus('');
  };

  const dayNumber = (day: string) => {
    const date = parseDay(day);
    return date.getDate() === 1 ? `${date.getDate()} ${monthGenitive[date.getMonth()].slice(0, 3)}` : String(date.getDate());
  };

  const topAddButton = onAdd && <button type="button" className="cal-add cal-add-top" aria-label={'Новая задача на '+longDate(focus || anchor)}
    onClick={()=>onAdd(focus || anchor)}>+</button>;
  const dayMenu=<><DayActions p={prefs} show={setSheet} sync={syncAction}
    jump={()=>{goToday();setJump(n=>n+1);}}/>
    <button type="button" onClick={event=>{
      const stats=event.currentTarget.closest('.pyl-tasks-main')?.querySelector<HTMLDetailsElement>('.pyl-calendar-summary');
      if(stats){stats.open=true;stats.scrollIntoView({block:'center'});}
    }}>Статистика</button></>;
  const monthActions = mobileMonth ? <>
    <button type="button" role="switch" aria-checked={hideDone} onClick={()=>setHideDone(!hideDone)}>
      Скрыть выполненные<span className="month-switch" aria-hidden="true"/>
    </button>
    <button type="button" onClick={() => setTools(!tools)}>Поиск и план дня</button>
    <button type="button" onClick={() => move(-1)}>Предыдущий месяц</button>
    <button type="button" onClick={() => move(1)}>Следующий месяц</button>
    <button type="button" onClick={event => {
      const stats = event.currentTarget.closest('.pyl-tasks-main')?.querySelector<HTMLDetailsElement>('.pyl-calendar-summary');
      if (stats) { stats.open = true; stats.scrollIntoView({block:'center'}); }
    }}>Статистика</button>
    {actions}
  </> : actions;

  return (
    <section className={`tcal cal-mode-${view}`} aria-label="Календарь задач">
      <div className="cal-top tcal-nav">
        {!mobileMonth && (!standalone || !dayView) && <button type="button" className="cal-icon" aria-label="Назад" onClick={()=>move(-1)}>‹</button>}
        <button type="button" className="cal-title" aria-expanded={chooseMonth} onClick={()=>setChooseMonth(!chooseMonth)}>
          {mobileMonth || dayView ? monthNames[anchorDate.getMonth()]+' '+anchorDate.getFullYear() : view === 'year' ? anchorDate.getFullYear() : monthNames[anchorDate.getMonth()]}
          {!mobileMonth && !dayView && <small>{view === 'year' ? 'Год' : anchorDate.getFullYear()} ﹀</small>}
        </button>
        {dayView && standalone && <button type="button" className="dy-today" onClick={goToday}>Сегодня</button>}
        {!mobileMonth && (!standalone || !dayView) && <button type="button" className="cal-icon" aria-label="Вперёд"  onClick={()=>move(1)}>›</button>}
        {topAddButton}
        <button hidden={mobileMonth} ref={trigger} type="button" className="cal-icon ct-toggle" aria-label="Поиск и план дня" aria-expanded={tools} onClick={()=>setTools(!tools)}>
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
        </button>
        {mobileMonth && syncNotice && <button type="button" className="month-sync" aria-label={syncNotice}
          aria-expanded={showNotice} onClick={()=>setShowNotice(!showNotice)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1-1 9ZM12 9v4m0 3v.1"/>
          </svg>
        </button>}
        <ViewMenu view={view} change={changeView} actions={dayView?dayMenu:monthActions} standalone={standalone} goToday={goToday} board={board} toggle={()=>setCards(!cards)} hideSummary={hideCalendarSummary}/>
      </div>
      {dayView && sheet && <DaySettings panel={sheet} close={()=>setSheet(null)} p={prefs} save={savePrefs}
        list={sheet==='load'?entireDay:dayList} all={all} ownerId={ownerId} search={search} change={setSearch}
        filters={()=>{setTools(true);requestAnimationFrame(()=>{
          const panel=trigger.current?.closest('.tcal')?.querySelector('.ct-panel');
          const details=panel?.querySelector('details');
          if(details) details.open=true;
          panel?.scrollIntoView({block:'start'});
        });}} add={()=>onAdd?.(anchor)} quick={quick} slot={(s,e)=>onCreate?.(anchor,s,e)} open={pickItem}/>}
      {dayView && sharedInfo && <DayDialog title="Совместная задача" close={()=>inspect(null)}>
        <strong>{sharedInfo.quest.name}</strong><span>{itemDateRange(sharedInfo)}</span>
        <span>{sharedInfo.quest.done?'Выполнено':'Открыта'}</span><p>{sharedInfo.quest.notes}</p>
        <small>Редактирование доступно в сфере «Совместные задачи».</small>
      </DayDialog>}
      {dayView && shared.message && <small role="status">{shared.message}</small>}
      {syncNotice && (!mobileMonth || showNotice) && <p role="status">{syncNotice}</p>}
      {chooseMonth && <label className="cal-jump">Месяц и год <input type="month" value={anchor.slice(0,7)} onChange={event => {
        if (!/^\d{4}-\d{2}$/.test(event.currentTarget.value)) return;
        showDate(event.currentTarget.value+'-01');
        setChooseMonth(false);
      }}/></label>}
      {!standalone && <div className="tcal-seg cal-shortcuts" role="group" aria-label="Вид календаря">
        {calendarViews.map(item=><button type="button" key={item.id} aria-pressed={view===item.id} onClick={()=>changeView(item.id)}>{item.label}</button>)}
        <button type="button" onClick={goToday}>Сегодня</button>
      </div>}
      {filtered && <div className="ct-filter"><button type="button" onClick={()=>setTools(true)}>Фильтр · {items.length} из {source.length}</button>
        <button type="button" onClick={resetFilters}>Сбросить ×</button></div>}
      {tools && <CalendarTools ownerId={ownerId} select={showDate} day={focus||anchor} today={today} now={now} context={context} quests={prefs.shared && dayView?[]:quests} all={source} results={items}
        query={search} change={setSearch} reset={resetFilters} settings={settings} save={save} close={closeTools} schedule={onSchedule} create={onCreate}
        open={pickItem} edit={onOpen} pick={day=>{showDate(day);if(!dayView)setView('list');closeTools();}}/>}
      {view === 'list' && <>
        <DateStrip anchor={anchor} today={today} items={items} select={showDate}/>
        <Agenda day={anchor} today={today} items={items} context={context} settings={settings} totals={focusTotals} open={pickItem} complete={onComplete}/>
      </>}
      {view === 'day' && <DateStrip weekOnly anchor={anchor} today={today} items={items} select={showDate}/>}
      {view === 'year' && <YearGrid anchor={anchor} today={today} items={items} select={day=>{showDate(day);setView('month');}}/>}
      {view === 'quarter' && <QuarterGrid anchor={anchor} today={today} items={items} select={showDate}/>}      {board && <WeekCards anchor={anchor} today={today} items={items} select={showDate} open={pickItem} showDay={day=>{showDate(day);setView('day');}}/>}
      {view !== 'year' && view !== 'quarter' && view !== 'list' && !board && <div className="tcal-panel">
        {grid ? (
          <>
            <div className="tcal-weekdays">{weekdays.map((w) => (<div key={w}>{w}</div>))}</div>
            <div className="tcal-grid" ref={gridRef} data-expanded={openWeek >= 0 || undefined}
              style={layout ? {
                height: layout.height,
                gridTemplateRows: layout.rows.map(row => row.size+'px').join(' '),
                '--month-step': layout.step+'px',
                '--week-size': (opened?.size ?? 0)+'px',
                '--lift': -(opened?.top ?? 0)+'px',
                '--drop': (opened ? layout.height - opened.top - opened.size : 0)+'px',
              } as CSSProperties : undefined}
              onTouchStart={event => { swipe.current = mobileMonth && event.touches.length === 1 ? event.touches[0].clientX : null; }}
              onTouchCancel={() => { swipe.current = null; }}
              onTouchEnd={event => {
                if (swipe.current === null) return;
                const dx = event.changedTouches[0].clientX - swipe.current;
                swipe.current = null;
                if (Math.abs(dx) > 55) move(dx < 0 ? 1 : -1);
              }}>
              {days.map((day, index) => {
                const week = Math.floor(index / 7);
                const list = lists[index];
                const limit = layout ? layout.rows[week].limit : view === 'month' ? 3 : 7;
                const extra = list.length - limit;
                const focused = focus === day;
                const date = parseDay(day);
                const other = view === 'month' && date.getMonth() !== anchorDate.getMonth();
                const shown = focused && !mobileMonth ? list : list.slice(0, limit);
                return (
                  <div
                    key={day}
                    data-day={day}
                    inert={openWeek >= 0 && (week < openWeek || week > openWeek + 1)}
                    data-below={openWeek >= 0 && week > openWeek || undefined}
                    className={`tcal-cell${day === today ? ' is-today' : ''}${focused ? ' is-focus' : ''}${other ? ' is-other' : ''}${((date.getDay() + 6) % 7) > 4 ? ' is-weekend' : ''}${overDay === day ? ' is-drop' : ''}`}
                    onDragOver={allowDrop(day)}
                    onDragLeave={() => setOverDay((d) => (d === day ? '' : d))}
                    onDrop={dropOnDay(day)}
                  >
                    <button
                      type="button"
                      className="tcal-num"
                      aria-pressed={focused}
                      aria-label={`${focused ? 'Свернуть' : 'Развернуть'} день ${longDate(day)}`}
                      onClick={() => showDay(day)}
                    >
                      {mobileMonth ? date.getDate() : dayNumber(day)}
                    </button>
                    {mobileMonth && extra > 0 && <button type="button" className="tcal-more"
                        aria-label={`Ещё ${extra} · ${longDate(day)}`} onClick={() => showDay(day)}>{extra > 99 ? '99+' : '+' + extra}</button>}
                    <div className={`tcal-list${focused && !mobileMonth ? ' is-scroll' : ''}${view === 'twoWeeks' ? ' is-tall' : ''}`}>
                      {shown.map((item) => (
                        <Chip key={item.quest.id} item={item} selected={selectedId === item.quest.id} onPick={() => pickItem(item)} onDragStart={startDrag(item)} onDragEnd={endDrag} dragging={draggedId === item.quest.id} />
                      ))}
                    </div>
                    {!mobileMonth && !focused && list.length > limit && <button type="button" className="tcal-more" onClick={() => showDay(day)}>ещё {list.length - limit}</button>}
                  </div>
                );
              })}
              {mobileMonth && <section className="month-day" inert={openWeek < 0}
                aria-label={focus ? 'Задачи за ' + longDate(focus) : undefined}
                onClick={event => { if (event.target === event.currentTarget) setFocus(''); }}>
                {focus && <ul key={focus} onClick={event => { if (event.target === event.currentTarget) setFocus(''); }}>
                  {agenda.length ? agenda.map(item => {
                    const q = item.quest;
                    return <li key={q.id} style={{'--c':colorOf(q)} as CSSProperties}>
                      {onComplete && !q.wontDo && item.source !== 'ticktick' &&
                        <button type="button" className="month-check" disabled={q.done || pendingTaskIds?.has(q.id)}
                          aria-label={(q.done ? 'Выполнено · ' : 'Выполнить · ') + q.name} onClick={()=>onComplete(q)}>
                          <span>{q.done ? '✓' : ''}</span>
                        </button>}
                      <button type="button" className="month-task" onClick={()=>pickItem(item)}>
                        <span className={q.done || q.wontDo ? 'is-done' : undefined}>{q.name}</span>
                        <small>{item.start}{item.source === 'ticktick' && ' · TickTick'}</small>
                      </button>
                    </li>;
                  }) : <li><button type="button" className="month-task" onClick={()=>setFocus('')}>На этот день задач нет.</button></li>}
                </ul>}
              </section>}
            </div>
            {!mobileMonth && focus && <section ref={agendaRef} className="tcal-agenda" aria-label={`Задачи за ${longDate(focus)}`}>
              <header><h3>{longDate(focus)}</h3><button type="button" onClick={() => setFocus('')}>Свернуть список</button></header>
              <p className="tcal-swipe-tip">Проведите пальцем вверх, чтобы прокрутить список.</p>
              {agenda.length ? <ul>{agenda.map(item => <li key={item.quest.id}>
                <button type="button" onClick={() => pickItem(item)}><strong>{item.quest.name}</strong>
                  <small>{itemDateRange(item)} · {item.quest.done ? 'Выполнено' : 'Запланировано'}{item.source === 'ticktick' ? ' · TickTick' : ''}</small>
                </button>
              </li>)}</ul> : <p>На этот день задач нет.</p>}
            </section>}
          </>
        ) : dayView ? (
          <DayTimeline list={dayList} date={anchor} today={today} now={now} jump={jump} p={prefs} save={savePrefs}
            open={pickItem} move={move} create={(a,b)=>onCreate?.(anchor,a,b)} change={(item,a,b)=>onResize?.(item.quest,anchor,a,b)}
            add={undefined} conflicts={loadInfo.conflicts} load={()=>setSheet('load')}
            allDay={prefs.allDay!=='hide' && (!!untimed.length || prefs.allDay==='always') && <div className="tcal-allday">
              <small>Весь день</small><div data-day={anchor}>
                {untimed.map(item=><Chip key={item.quest.id} item={item} selected={selectedId===item.quest.id}
                  onPick={()=>pickItem(item)} onDragStart={startDrag(item)} onDragEnd={endDrag} dragging={draggedId===item.quest.id}/>)}
              </div></div>}/>
        ) : (
          <div className="tcal-timed-wrap">
            <div className="tcal-timed" style={{ ['--cols' as string]: days.length, minWidth: days.length === 7 ? 630 : 0 }}>
              <div className="tcal-timed-head">
                <div />
                {days.map((day) => {
                  const date = parseDay(day);
                  return (
                    <div key={day} className={day === today ? 'is-today' : ''}>
                      <small>{weekdays[(date.getDay() + 6) % 7]}</small>
                      <b>{date.getDate()}</b>
                    </div>
                  );
                })}
              </div>
              <div className="tcal-allday">
                <small>Весь день</small>
                {days.map((day) => (
                  <div key={day} data-day={day} className={overDay === day ? 'is-drop' : ''} onDragOver={allowDrop(day)} onDragLeave={() => setOverDay((d) => (d === day ? '' : d))} onDrop={dropOnDay(day)}>
                    {calendarSegmentsForDay(items, day).filter((item) => !item.start).map((item) => (
                      <Chip key={item.quest.id} item={item} selected={selectedId === item.quest.id} onPick={() => pickItem(item)} onDragStart={startDrag(item)} onDragEnd={endDrag} dragging={draggedId === item.quest.id} />
                    ))}
                  </div>
                ))}
              </div>
              <div ref={hoursRef} className="tcal-hours" style={{ gridTemplateRows: (lastHour - firstHour) * hourHeight + 20 }}>
                <div className="tcal-hour-labels">
                  {Array.from({ length: lastHour - firstHour }, (_, i) => (
                    <span key={i} style={{ top: i * hourHeight - 7 }}>{String(firstHour + i).padStart(2, '0')}:00</span>
                  ))}
                </div>
                {days.map((day) => (
                  <div
                    key={day}
                    data-day={day}
                    className={`tcal-col${day === today ? ' is-today' : ''}${overDay === day ? ' is-drop' : ''}`}
                    onDragOver={allowDrop(day)}
                    onDragLeave={() => setOverDay((d) => (d === day ? '' : d))}
                    onDrop={dropOnDay(day)}
                  >
                    {day === today && <i className="cal-now" aria-label="Текущее время" style={{top:(now.getHours()+now.getMinutes()/60)*hourHeight}}/>}
                    {onCreate && <button type="button" className="tcal-free-slot" aria-label={`Добавить задачу на ${longDate(day)}`} onClick={event => {
                      const y = event.detail ? event.clientY - event.currentTarget.getBoundingClientRect().top : 0;
                      const start = Math.min(lastHour * 60 - 31, timeFromOffset(y));
                      onCreate(day, clockOf(start), clockOf(start + 30));
                    }} />}
                    {timedColumnsForDay(items, day, 26 * 60 / hourHeight).map(({item, lane, lanes}) => {
                      const live = resize?.id === item.quest.id ? resize : null;
                      const start = live?.start ?? item.start!;
                      const end = live?.end ?? item.end!;
                      const top = ((minutesOf(start) - firstHour * 60) / 60) * hourHeight + 1;
                      const height = Math.max(26, ((minutesOf(end) - minutesOf(start)) / 60) * hourHeight - 3);
                      const movable = item.source !== 'ticktick' && !item.quest.done;
                      const resizable = item.source !== 'ticktick' && !item.quest.done && !!onResize;
                      return (
                        <button
                          key={item.quest.id}
                          type="button"
                          aria-label={`${item.quest.name}, ${start} – ${end}`}
                          className={`tcal-event${height<42 ? ' ct-short' : ''}${item.quest.done ? ' is-done' : ''}${selectedId === item.quest.id ? ' is-selected' : ''}${draggedId === item.quest.id ? ' is-dragging' : ''}${live ? ' is-resizing' : ''}${resizable ? ' is-resizable' : ''}`}
                          style={{ '--c': colorOf(item.quest), top, height,
                            left: `calc(${100 * lane / lanes}% + 2px)`,
                            right: `calc(${100 * (lanes - lane - 1) / lanes}% + 2px)`,
                          } as CSSProperties}
                          onClick={() => { if (!suppressClick.current) pickItem(item); }}
                          draggable={movable && !resize}
                          onDragStart={movable ? startDrag(item) : undefined}
                          onDragEnd={endDrag}
                          title={item.source === 'ticktick' ? 'Из TickTick' : item.quest.tickTickSharedAt ? 'Перенос уйдёт в TickTick' : undefined}
                        >
                          {resizable && (
                            <span
                              className="tcal-handle tcal-handle-start"
                              aria-hidden="true"
                              onPointerDown={beginResize(item, 'start')}
                              onPointerMove={trackResize}
                              onPointerUp={finishResize}
                            >
                              <svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l5-4 5 4" /></svg>
                            </span>
                          )}
                          <b>{item.source === 'ticktick' ? '⟳ ' : ''}{item.quest.name}</b>
                          <span className="cal-clock">{start}<span> – {end}</span></span>
                          {resizable && (
                            <span
                              className="tcal-handle tcal-handle-end"
                              aria-hidden="true"
                              onPointerDown={beginResize(item, 'end')}
                              onPointerMove={trackResize}
                              onPointerUp={finishResize}
                            >
                              <svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 2l5 4 5-4" /></svg>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>}
      {!hideCalendarSummary && <details className="cal-summary">
        <summary>Сводка и цвета</summary>
      {dayView && <button type="button" className="dy-summary" onClick={()=>setSheet('load')}>
        Загрузка · {longDate(anchor)} · {loadInfo.percent}% · Свободное время ›
      </button>}
      <div className="tcal-insights">
        <div className="tcal-card tcal-today">
          <svg viewBox="0 0 100 100" width="84" height="84" role="img" aria-label={`Выполнено ${summary.done} из ${summary.count}`}>
            <defs>
              <linearGradient id="tcal-ring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#fbd36b" />
                <stop offset="1" stopColor="#ff9f5a" />
              </linearGradient>
            </defs>
            <circle cx="50" cy="50" r="42" className="tcal-ring-track" />
            <circle cx="50" cy="50" r="42" className="tcal-ring" stroke="url(#tcal-ring)" strokeDasharray={`${(ringLength * summary.percent) / 100} ${ringLength}`} transform="rotate(-90 50 50)" />
            <text x="50" y="56" textAnchor="middle">{summary.percent}%</text>
          </svg>
          <div>
            <small>Сегодня</small>
            <strong>{summary.count} {summary.count === 1 ? 'задача' : summary.count > 1 && summary.count < 5 ? 'задачи' : 'задач'}</strong>
            <span>{summary.earned} из {summary.plan} XP</span>
          </div>
        </div>
        <div className="tcal-card">
          <small>Дальше</small>
          {upcoming ? (
            <>
              <strong>{upcoming.quest.name}</strong>
              <span className="tcal-when"><i style={{ background: colorOf(upcoming.quest) }} />{upcomingWhen}</span>
            </>
          ) : (
            <strong>Свободно</strong>
          )}
        </div>
        <div className="tcal-card">
          <small>Нагрузка недели</small>
          <div className="tcal-load" role="img" aria-label="Задач по дням недели">
            {load.map((x, i) => (
              <div key={x.day} className={x.day === today ? 'is-today' : ''}>
                <i style={{ height: `${8 + Math.round((x.count / maxLoad) * 44)}px` }} />
                <span>{weekdays[i]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <details className="tcal-legend-toggle">
        <summary>Цвета и источники</summary>
        <div className="tcal-legend">
          {spheres.map((s) => (<span key={s.id}><i style={{ background: s.color }} />{s.name}</span>))}
          <span className="tcal-sync">⟳ из TickTick</span>
        </div>
      </details>

      </details>}
      {dayView ? null : selected && !mobileMonth && view !== 'list' && view !== 'twoWeeks' && !board && view !== 'year' && view !== 'quarter' ? (
        <div className="tcal-detail" style={{ '--c': colorOf(selected.quest) } as CSSProperties}>
          <span className="tcal-detail-bar" />
          <div>
            <strong>{selected.quest.name}</strong>
            <span>{itemDateRange(selected)} · {sphereOf(selected.quest.sphere)?.name ?? 'Сфера'} · {selected.source === 'ticktick' ? 'TickTick · синхронизировано' : selected.quest.tickTickSharedAt ? 'TickTick' : 'только в игре'}</span>
          </div>
          <b>{selected.source === 'ticktick' ? 'TickTick' : `+${questReward(selected.quest)} XP`}</b>
          <button type="button" onClick={() => openItem(selected)}>Открыть задачу</button>
        </div>
      ) : !standalone && view !== 'twoWeeks' ? (
        <p className="tcal-empty">{items.length ? 'Нажмите на задачу, чтобы увидеть подробности.' : 'В календаре пока нет задач со сроком. Добавьте срок задаче, и она появится здесь.'}</p>
      ) : null}
    </section>
  );
}
