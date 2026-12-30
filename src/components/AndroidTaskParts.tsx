import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { spheres, type Quest, type GameState } from '../game';
import { addDays, parseDay } from '../tasksCalendar';
import Icon from './Icon';
import type { TaskView } from './QuestBoard';

export type TaskProps = {
  state: GameState; ownerId: string; quests: Quest[]; today: string;
  onChange: Dispatch<SetStateAction<GameState>>; onCreate: (initial?: Partial<Quest>, clearDraft?:()=>void) => void;
  onOpen: (id: string) => void; toggle: (q: Quest) => void;
  pendingTaskIds?: ReadonlySet<string>; notify: (message: string) => void;
  onMode: (id: TaskView) => void;
};
export function DateBar({day, pick, children}: {day:string; pick:(day:string)=>void; children:ReactNode}) {
  const label = parseDay(day).toLocaleDateString('ru-RU',{ weekday:'short', day:'numeric', month:'long' });
  return <div className="mt-flex mt-date">
    <button aria-label="Предыдущий день" onClick={()=>pick(addDays(day,-1))}><Icon name="arrowLeft" size={17}/></button>
    <label>{label}<input type="date" aria-label="Дата плана" value={day} onChange={e=>e.target.value && pick(e.target.value)}/></label>
    <button aria-label="Следующий день" onClick={()=>pick(addDays(day,1))}><Icon name="arrow" size={17}/></button>
    {children}
  </div>;
}
export function Group({title, count, children, tone='', hint}: {title:string; count?:number; children:ReactNode; tone?:string; hint?:string}) {
  const [open, setOpen] = useState(true);
  return <section className={'mt-section '+tone}>
    <button className="mt-group mt-flex" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <b>{title}</b>{count !== undefined && <span>{count}</span>}
      {hint && <small>{hint}</small>}<Icon name="chevronDown" size={15}/>
    </button>
    {open && <div className="mt-card">{children}</div>}
  </section>;
}
export function Row({p,q,label,action,detail,tools,tone=''}:{
  p:TaskProps; q:Quest; label:string; action?:ReactNode; detail?:string; tools?:ReactNode; tone?:string;
}) {
  const project = p.state.goals.find(g=>g.id === q.goalId);
  const sphere = spheres.find(s=>s.id === q.sphere);
  const context = detail || project?.name || sphere?.name;
  return <div className={'mt-row '+(q.done?'mt-done ':'')+tone}>
    {action ?? (!q.wontDo && <button className="mt-tick" aria-label={(q.done?'Снять отметку: ':'Выполнить: ')+q.name} onClick={()=>p.toggle(q)}>
      <span>{q.done && <Icon name="check" size={16}/>}</span></button>)}
    <button className="mt-entry" onClick={()=>p.onOpen(q.id)}>
      <span><strong>{q.name}</strong>
      {!q.done && context && <small><i className={'mt-dot mt-'+q.sphere}/>{context}{detail && <> <span aria-hidden="true">•</span> {label}</>}</small>}
      {p.pendingTaskIds?.has(q.id) && <small>Ждёт отправки</small>}</span>
      {!detail && <time>{label}</time>}
    </button>{tools}
  </div>;
}
