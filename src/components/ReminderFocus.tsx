import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { GameState, Quest } from '../game';
import { FOCUS_CUSTOM_MINUTES, formatClock, startFocus, startStopwatch, taskFocusHistory, taskFocusSeconds } from '../focusSessions';
import { updateTaskSettings } from '../taskSettings';
import { taskSchedule } from '../taskReminders';
import type { TaskAlarm } from '../taskReminders';
import FocusGlass from './FocusGlass';
import BrandLogo from './BrandLogo';
import Icon from './Icon';
import './ReminderFocus.css';

type WheelProps = {
  label: string; unit: string; value: number; onChange: (value: number) => void; max: number; min?: number;
};

function Wheel({ label, unit, value, onChange, min = 0, max }: WheelProps) {
  const drag = useRef<{ y: number; start: number; moved: boolean } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const constrain = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  useEffect(() => {
    const node = el.current!;
    function spin(event: WheelEvent) {
      event.preventDefault();
      if (event.deltaY) onChange(Math.min(max, Math.max(min, value + Math.sign(event.deltaY))));
    }
    node.addEventListener('wheel', spin, { passive: false });
    return () => node.removeEventListener('wheel', spin);
  }, [value, onChange, min, max]);

  return <div className="rf-wheel" ref={el}
    onPointerDown={e => {
      moved.current = false;
      drag.current = { y: e.clientY, start: value, moved: false };
      if (e.target instanceof Element) e.target.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      const d = drag.current;
      if (!d) return;
      const steps = Math.round((d.y - e.clientY) / 32);
      if (steps || d.moved) { d.moved = moved.current = true; constrain(d.start + steps); }
    }}
    onPointerUp={() => { drag.current = null; }}
    onPointerCancel={() => { drag.current = null; }}
    onClickCapture={e => {
      if (e.detail && moved.current) { e.preventDefault(); e.stopPropagation(); }
    }}
    onLostPointerCapture={() => { drag.current = null; }}>
    <div>
      <button type="button" aria-label={'Уменьшить — ' + label} disabled={value <= min}
        onClick={() => constrain(value - 1)}>{value > min ? value - 1 : ''}</button>
      <input type="number" inputMode="numeric" min={min} max={max} aria-label={label} value={value}
        style={{ width: Math.max(2, String(value).length + .5) + 'ch' }}
        onFocus={e => e.currentTarget.select()}
        onChange={e => constrain(Math.trunc(Number(e.target.value)))} />
      <button type="button" aria-label={'Увеличить — ' + label} disabled={value >= max}
        onClick={() => constrain(value + 1)}>{value < max ? value + 1 : ''}</button>
    </div>
    <span>{unit}</span>
  </div>;
}

const maxEstimate = 43200;
function Estimate({ initial, minutes, cancel, save }: {
  initial: number; minutes: number; cancel: () => void; save: (minutes: number) => void;
}) {
  const [byTime, setByTime] = useState(initial % minutes !== 0);
  const [count, setCount] = useState(Math.floor(initial / minutes));
  const [hours, setHours] = useState(Math.floor(initial / 60));
  const [mins, setMins] = useState(initial % 60);
  const total = byTime ? hours * 60 + mins : count * minutes;
  return <>
    <div className="rf-tabs rf-estimates">
      <button aria-pressed={!byTime} onClick={() => setByTime(false)}>Предполагаемый томат</button>
      <button aria-pressed={byTime} onClick={() => setByTime(true)}>Предполагаемая длительность</button>
    </div>
    {byTime ? <div className="rf-duration">
      <Wheel label="Часы" value={hours} max={720} unit="ч" onChange={setHours} />
      <Wheel label="Минуты оценки" value={mins} max={59} unit="мин" onChange={setMins} />
    </div> : <>
      <Wheel label="Количество помидоров" value={count} max={Math.floor(maxEstimate / minutes)} unit="🍅" onChange={setCount} />
      <div className="rf-total">{count} × {minutes} мин = {total} мин</div>
    </>}
    {total > maxEstimate && <p role="alert">Максимальная оценка — 720 часов.</p>}
    <div className="rf-confirm">
      <button onClick={cancel}>Отмена</button>
      <button className="rf-gold" disabled={total > maxEstimate} onClick={() => save(total)}>ОК</button>
    </div>
  </>;
}

type Props = {
  alarm: TaskAlarm; owner: string; task: Quest; state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>; onBack: () => void; onStarted: (message: string) => void;
};

export default function ReminderFocus({ alarm, owner, task, state, onChange, onBack, onStarted }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [estimate, setEstimate] = useState(false);
  const [watch, setWatch] = useState(false);
  const [minutes, setMinutes] = useState(25);
  const history = taskFocusHistory(state, task.id);
  const total = taskFocusSeconds(state, task.id);
  const count = history.filter(r => r.status === 'completed' && r.mode !== 'stopwatch' && r.mode !== 'manual').length;
  const planned = Math.round(task.estimateMinutes ?? 0);
  const busy = state.focusSession;
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const back = () => estimate ? setEstimate(false) : onBack();
  const valid = (s: GameState) => taskSchedule(s.quests, owner).some(r => r.key === alarm.key);
  function save(value: number) {
    const actionId = crypto.randomUUID();
    if (value !== planned) onChange(s => valid(s) ? updateTaskSettings(s, task.id, { estimateMinutes: value || null, actionId }) : s);
    setEstimate(false);
  }
  function start() {
    if (busy) return;
    const id = crypto.randomUUID(), at = new Date();
    onChange(s => {
      if (s.focusSession || !valid(s)) return s;
      return watch ? startStopwatch(s, { taskId: task.id }, at, id)
        : startFocus(s, { taskId: task.id, minutes }, at, id);
    });
    onStarted(watch ? 'Секундомер запущен' : 'Фокус запущен на ' + minutes + ' мин');
  }
  return <dialog ref={ref} className="rf-dialog" aria-labelledby="rf-title"
    onCancel={e => { e.preventDefault(); back(); }}>
    <div className="rf-heading">
      {!estimate && <FocusGlass size={48} />}
      <div><h2 id="rf-title">{estimate ? 'Оценка' : 'Фокус'}</h2>
        {!estimate && <div className="rf-task">{task.name}</div>}</div>
      <button aria-label={estimate ? 'Закрыть оценку' : 'Назад к напоминанию'} onClick={back}><Icon name="close"/></button>
    </div>
    {estimate ? <Estimate initial={planned} minutes={minutes} cancel={back} save={save} /> : <>
      <div className="rf-stats">
        <button aria-label="Оценка" onClick={() => setEstimate(true)}>Оценка<b>{planned ? planned % minutes ? planned + ' мин' : planned / minutes + ' 🍅' : '0'} ›</b></button>
        <div>Время фокуса<b>{total ? formatClock(total) : '0 с'}</b></div>
        <div>Помо<b>{count}</b></div>
      </div>
      <div className="rf-tabs">
        <button aria-pressed={!watch} onClick={() => setWatch(false)}>Помо</button>
        <button aria-pressed={watch} onClick={() => setWatch(true)}>Секундомер</button>
      </div>
      {watch ? <div className="rf-watch">00:00</div> : <>
        <div className="rf-preview-timer" role="timer" aria-label="Предпросмотр таймера">
          <BrandLogo size={42} decorative />
          <strong>{formatClock(minutes * 60)}</strong>
        </div>
        <Wheel label="Минуты помо" unit="мин" value={minutes} onChange={setMinutes} {...FOCUS_CUSTOM_MINUTES} />
      </>}
      {busy && <p role="alert">{busy.taskId === task.id ? 'Фокус по этой задаче уже начат.' : 'Сначала заверши текущую сессию фокуса.'}</p>}
      <button className="rf-gold" disabled={!!busy} onClick={start}><Icon name="playFill" size={18}/>Начать</button>
    </>}
  </dialog>;
}
