import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { spheres } from '../game';
import type { Quest } from '../game';
import { activeTask, agendaGroups, priority, priorityColor, priorityNames, type AgendaContext, type AgendaSettings } from '../calendarTools';
import { formatFocus } from '../focusCore';
import { deadlineText } from '../smartTasks';
import { calendarDays, calendarSegmentsForDay, calendarViews, parseDay } from '../tasksCalendar';
import type { CalendarItem, CalendarView } from '../tasksCalendar';

const glyphs = {
  list: 'M3 5Q3 3 5 3H19Q21 3 21 5V9Q21 11 19 11H5Q3 11 3 9ZM9 3V11M15 3V11M3 16H21M3 21H21',
  year: 'M9 3V21M15 3V21M3 9H21M3 15H21',
  month: 'M9 3V21M15 3V21M3 12H21',
  week: 'M7.5 3V21M12 3V21M16.5 3V21',
  threeDays: 'M9 3V21M15 3V21',
  day: 'M3 3H21M3 21H21M3 10Q3 7 6 7H18Q21 7 21 10V14Q21 17 18 17H6Q3 17 3 14Z',
  twoWeeks: 'M3 12H21M7 3V21M12 3V21M17 3V21',
  quarter: 'M3 3H21M3 10H21M3 17H21M8 3V21M16 3V21',
};
function Glyph({view}: {view: CalendarView}) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {!['day','list'].includes(view) && <rect x="3" y="3" width="18" height="18" rx="3"/>}
    <path d={glyphs[view]}/>
  </svg>;
}

export function ViewMenu({view, change, actions, standalone, goToday, board, toggle, hideSummary = false}: {
  view: CalendarView; change: (view: CalendarView) => void; actions?: ReactNode; standalone: boolean;
  goToday: () => void; board: boolean; toggle: () => void; hideSummary?: boolean;
}) {
  const [menu, setMenu] = useState<'views'|'more'|null>(null);
  const root = useRef<HTMLDivElement>(null);
  const label = calendarViews.find(v => v.id === view)!.label;
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: Event) => { if (!root.current?.contains(e.target as Node)) setMenu(null); };
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      root.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      setMenu(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    window.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);
  return <div ref={root} className="cal-menu">
    {view === 'week' && <button type="button" className="cal-icon" aria-label={board ? 'Неделя по часам' : 'Неделя по дням'} title={board ? 'Неделя по часам' : 'Неделя по дням'} onClick={() => {setMenu(null); toggle();}}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <rect x="5" y="3" width="16" height="18" rx="3"/>
        <path d={board ? 'M2 7H6M2 12H6M2 17H6M10 8H16M10 15H18' : 'M13 3V21M5 12H21'}/>
      </svg>
    </button>}
    <button type="button" className="cal-icon cal-switch" aria-label={'Вид календаря · ' + label} title={label} aria-expanded={menu === 'views'} onClick={() => setMenu(menu === 'views' ? null : 'views')}>
      <Glyph view={view}/>
    </button>
    <button type="button" className="cal-icon" aria-label="Действия календаря" aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? null : 'more')}>⋮</button>
    {menu === 'views' && <div className="cal-popover" role="group" aria-label="Выбрать вид календаря">
      {calendarViews.filter(v => v.id !== 'list').map(v => <button key={v.id} type="button" aria-pressed={v.id === view} onClick={() => {change(v.id); setMenu(null);}}>
        <Glyph view={v.id}/>{v.label}{view === v.id && <b aria-hidden="true">✓</b>}
      </button>)}
    </div>}
    {menu === 'more' && <div className="cal-popover" onClick={event => {
      if ((event.target as Element).closest('button')) setMenu(null);
    }}>
      {standalone && view!=='day' && <button type="button" onClick={goToday}>Сегодня</button>}
      {view === 'week' && <button type="button" onClick={toggle}>{board ? 'Показать часы' : 'Показать дни'}</button>}
      {!hideSummary && <button type="button" onClick={() => {
        const panel = root.current?.closest('.tcal')?.querySelector<HTMLDetailsElement>('.cal-summary');
        if (panel) { panel.open = true; panel.scrollIntoView({block:'center'}); }
      }}>Сводка и цвета</button>}
      {actions}
    </div>}
  </div>;
}

const art = ['health','sport','growth','english','finance','together','driving','tasks','hobby','psychology','family','career'];
const names = ['пн','вт','ср','чт','пт','сб','вс'];
const dayName = (day: string) => parseDay(day).toLocaleDateString('ru-RU',{day:'numeric', month:'long'});
const monthName = (day: string) => parseDay(day).toLocaleDateString('ru-RU',{month:'long'});
const sphere = (q: Quest) => spheres.find(s=>s.id===q.sphere);
const time = (item: CalendarItem) => item.start || (item.spanPart === 'start' && item.spanStartTime) || (item.spanPart === 'end' && item.spanEndTime) || '';

function Art({task}: {task: Quest}) {
  const index = art.indexOf(task.sphere);
  const n = index < 0 ? 7 : index;
  return <span className="cal-art" aria-hidden="true" style={{ backgroundPosition: [1,50,100][n%3]+'% '+[2,33,62,93][Math.floor(n/3)]+'%' }}/>;
}

type Dates = {anchor: string; today: string; items: CalendarItem[]; select: (day: string) => void};
export function DateStrip({anchor,today,items,select,weekOnly}: Dates & {weekOnly?: boolean}) {
  return <div className="cal-dates">
    {names.map(n=><small key={n}>{n}</small>)}
    {calendarDays(weekOnly ? 'week' : 'list',anchor).map(day=>{
      const list = calendarSegmentsForDay(items,day);
      const colors = [...new Set(list.map(i=>sphere(i.quest)?.color ?? '#809def'))].slice(0,3);
      return <button type="button" key={day} aria-label={dayName(day)+', задач '+list.length} aria-pressed={day===anchor}
        aria-current={day===today?'date':undefined} className={!weekOnly && day.slice(0,7)!==anchor.slice(0,7)?'cal-muted':''} onClick={()=>select(day)}>
        <span>{Number(day.slice(-2))}</span>
        <i>{colors.map(color=><b key={color} style={{background:color}}/>)}</i>
      </button>;
    })}
  </div>;
}

export function Agenda({day,today,items,context,settings,totals,open,complete}: {
  day: string; today: string; items: CalendarItem[]; context: AgendaContext; settings: AgendaSettings; totals?: Map<string,number>; open: (item: CalendarItem) => void;
  complete?: (q: Quest) => void;
}) {
  const list = calendarSegmentsForDay(items,day);
  const {goals,labels,pending} = context;
  const counted = list.filter(i=>!i.quest.wontDo);
  const finished = counted.filter(i=>i.quest.done).length;
  const estimate = list.reduce((sum,i)=>sum+(activeTask(i.quest) ? i.quest.estimateMinutes || 0 : 0),0);
  return <section className={'cal-agenda'+(settings.compact?' ct-compact':'')} aria-label={'Задачи за '+dayName(day)}>
    <h3>{day === today && 'Сегодня, '}{dayName(day)}</h3>
    {!list.length && <p>На этот день задач нет.</p>}
    {!!counted.length && <div className="ct-progress">
      <progress aria-label="Выполнено за выбранный день" value={finished} max={counted.length}/>
      <span>{finished} из {counted.length}</span>{estimate>0 && <span>План · {formatFocus(estimate*60)}</span>}
    </div>}
    {agendaGroups(list,settings,context).map(([group,rows])=><div key={group}>
      {group && <h4>{group} · {rows.length}</h4>}
      {rows.map(item=>{
      const q = item.quest;
      const remote = item.source === 'ticktick';
      const goal = goals.find(g=>g.id===q.goalId);
      const label = labels.find(l=>l.id===q.labelId);
      const seconds = totals?.get(q.id);
      const caption = [goal?.name || sphere(q)?.name,goal?.stages?.find(s=>s.id===q.stageId)?.name,label && '#'+label.name,
        q.subtasks?.length && '✓ '+q.subtasks.filter(t=>t.done).length+'/'+q.subtasks.length,
        seconds && 'Фокус '+formatFocus(seconds),q.estimateMinutes && 'Оценка '+formatFocus(q.estimateMinutes*60),
        deadlineText(q,today),q.wontDo && 'Не буду делать',
        remote && 'TickTick', item.spanPart && (item.spanPart === 'start' ? 'Начало' : item.spanPart === 'end' ? 'Окончание' : 'Продолжение'),
        pending?.has(q.id) && 'Ждёт отправки'].filter(Boolean).join(' · ');
      return <div key={q.id} className={'cal-row'+(q.done || q.wontDo?' is-finished':'')} style={{'--tone':settings.priorityColors?priorityColor(q):sphere(q)?.color} as CSSProperties}>
        {remote || !complete || q.wontDo ? <span className="cal-status">{remote?'⟳':'–'}</span> :
          <button type="button" className="cal-check" aria-label={(q.done?'Выполнено · ':'Выполнить · ')+q.name} disabled={q.done} onClick={()=>complete(q)}>
            <span>{q.done ? '✓' : ''}</span>
          </button>}
        <button type="button" className="cal-task" onClick={()=>open(item)}>
          <Art task={q}/><span><strong>{settings.priorityColors && <i style={{color:priorityColor(q)}} aria-label={priorityNames[priority(q)]}>⚑ </i>}
            {q.pinned && '★ '}{(q.repeat||q.tickTickRepeatFlag) && '↻ '}{q.name}</strong><small>{caption}</small>
            {settings.notes && q.notes && <small className="ct-note">{q.notes}</small>}</span><time>{time(item) || 'Весь день'}</time>
        </button>
      </div>;
    })}</div>)}
  </section>;
}

export function YearGrid({anchor,today,items,select}: Dates) {
  const busy = new Set<string>();
  const year = anchor.slice(0,4);
  const days = calendarDays('year',anchor);
  const first = days[0], last = days[days.length-1];
  for (const item of items) {
    const start = item.spanStartDay ?? item.day;
    const end = item.spanEndDay ?? item.day;
    if (end < first || start > last) continue;
    if (start === end) busy.add(start);
    else for (const day of days) if (day>=start && day<=end) busy.add(day);
    if (busy.size === days.length) break;
  }
  return <div className="cal-year">
    {Array.from({length:12},(_,i)=>{
      const key = year+'-'+String(i+1).padStart(2,'0');
      const month = key+'-01';
      return <button type="button" key={key} onClick={()=>select(month)}>
        <strong>{monthName(month)}</strong>
        <span>{names.map(n=><small key={n}>{n}</small>)}
          {calendarDays('month',month).map(d=><span key={d} aria-current={d===today?'date':undefined} className={busy.has(d)&&d.startsWith(key)?'has-events':''}>{d.startsWith(key)?Number(d.slice(-2)):''}</span>)}
        </span>
      </button>;
    })}
  </div>;
}

export function QuarterGrid({anchor,today,items,select}: Dates) {
  const date = parseDay(anchor.slice(0, 8) + '01');
  const quarterStart = new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1);
  return <div className="cal-quarter">
    {Array.from({length: 3}, (_, offset) => {
      const month = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + offset, 1);
      const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-01`;
      const days = calendarDays('month', key);
      return <section key={key} className="cal-quarter-month" aria-label={monthName(key)}>
        <button type="button" className="cal-quarter-title" onClick={() => select(key)}>{monthName(key)} <span>{month.getFullYear()}</span></button>
        <div className="cal-quarter-weekdays">{names.map(name => <small key={name}>{name}</small>)}</div>
        <div className="cal-quarter-days">
          {days.map(day => {
            const muted = day.slice(0, 7) !== key.slice(0, 7);
            const has = items.some(item => item.day === day || item.spanStartDay === day || item.spanEndDay === day);
            return <button type="button" key={day} className={muted ? 'cal-muted' : undefined} aria-current={day === today ? 'date' : undefined} onClick={() => select(day)}>
              {muted ? '' : Number(day.slice(-2))}{has && <i aria-hidden="true" />}
            </button>;
          })}
        </div>
      </section>;
    })}
  </div>;
}

export function WeekCards({anchor,today,items,select,open,showDay}: Dates & {open:(item: CalendarItem)=>void; showDay:(day:string)=>void}) {
  const week = calendarDays('week',anchor);
  return <div className="cal-board">
    <div className="cal-mini">
      {names.map(n=><small key={n}>{n}</small>)}
      {calendarDays('month',anchor).map(d=><button type="button" key={d} aria-label={dayName(d)} aria-pressed={week.includes(d)}
        className={d.slice(0,7)!==anchor.slice(0,7)?'cal-muted':''} aria-current={d===today?'date':undefined} onClick={()=>select(d)}>{Number(d.slice(-2))}</button>)}
    </div>
    {week.map((day,i)=><section key={day} className={day===today?'cal-current':''}>
      <button type="button" className="cal-board-day" aria-label={'Открыть день '+dayName(day)} onClick={()=>showDay(day)}>{names[i]} <b>{Number(day.slice(-2))}</b></button>
      {calendarSegmentsForDay(items,day).map(item=><button type="button" key={item.quest.id} onClick={()=>open(item)}
        style={{'--tone':sphere(item.quest)?.color} as CSSProperties} className={'cal-board-task'+(item.quest.done?' is-finished':'')}>
        <span>{item.quest.name}</span><time>{time(item)}</time>
      </button>)}
    </section>)}
  </div>;
}
