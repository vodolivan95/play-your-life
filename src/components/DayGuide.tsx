import TimeField from './TimeField';
import { useEffect, useState } from 'react';
import { clockTime, dayWindows } from '../dailyTools';
import type { Quest } from '../game';
import { useDeviceSetting } from './useDeviceSetting';
import './DayGuide.css';

export default function DayGuide({ quests, scheduled, today, ownerId, open, create }: {
  quests: Quest[]; scheduled: Quest[]; today: string; ownerId: string;
  open: (id: string) => void; create: (initial: Partial<Quest>) => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [duration, setDuration] = useDeviceSetting<number>('pyl-day-slot:' + ownerId, 30,
    (v): v is number => typeof v === 'number' && [15,25,30,45,60,90].includes(v));
  const [until, setUntil] = useDeviceSetting<string>('pyl-day-until:' + ownerId, '21:00',
    (v): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const { current, next, conflicts, free, slots } = dayWindows(quests, today, now, duration, until);
  const done = scheduled.filter(q => q.done).length;
  const percent = scheduled.length ? Math.round(100 * done / scheduled.length) : 0;
  const pending = scheduled.filter(q => !q.done);
  const unknown = pending.filter(q => !q.estimateMinutes).length;
  const minutes = pending.reduce((n,q) => n + (q.estimateMinutes ?? 0), 0);
  return <section className="day-guide" aria-label="Ритм дня">
    <div className="day-gauge">
      <progress value={percent} max={100} aria-label="Прогресс дня"/>
      <b>{done} из {scheduled.length} · {percent}%</b>
    </div>
    {!!pending.length && <small>{[minutes > 0 && 'Осталось по плану ' + minutes + ' мин', unknown > 0 && 'Без оценки ' + unknown].filter(Boolean).join(' · ')}</small>}
    {current.map(slot => <button key={slot.q.id} type="button" className="day-now" onClick={() => open(slot.q.id)}>
      <b>Сейчас · ещё {Math.ceil((slot.end - now)/60000)} мин</b><span>{slot.q.name} ›</span>
    </button>)}
    {next && <button className="day-next" type="button" onClick={() => open(next.q.id)}>
      <b>{clockTime(next.start)} · через {Math.ceil((next.start-now)/60000)} мин</b><span>{next.q.name} ›</span>
    </button>}
    {conflicts.size > 0 && <details className="day-collisions">
      <summary>Пересечения в расписании · {conflicts.size}</summary>
      {slots.filter(s => conflicts.has(s.q.id)).map(s => <button type="button" key={s.q.id} onClick={() => open(s.q.id)}>
        {clockTime(s.start)}{s.end !== s.start && '–' + clockTime(s.end)} · {s.q.name}
      </button>)}
    </details>}
    <details>
      <summary>Свободное время · {free.length}</summary>
      <div className="day-range">
        <label>Нужно<select value={duration} onChange={event => setDuration(+event.target.value)}>
          {[15,25,30,45,60,90].map(n => <option value={n} key={n}>{n} мин</option>)}
        </select></label>
        <label>До<TimeField pickerTitle="Свободное время до" type="time" value={until} onValueChange={newTime => { if (newTime) setUntil(newTime); }} /></label>
      </div>
      <small>Учитываются активные задачи с указанным временем. Нажми на окно, чтобы запланировать первые {duration} мин.</small>
      {!free.length && <p>Подходящего окна нет. Выбери меньшую длительность или более позднее время.</p>}
      {free.map(slot => <button type="button" key={slot.start} onClick={() => create({
        startsAt: today + 'T' + clockTime(slot.start), dueAt: today + 'T' + clockTime(slot.start + duration * 60000), estimateMinutes: duration,
      })}>＋ {clockTime(slot.start)}–{clockTime(slot.end)} · {Math.floor((slot.end-slot.start)/60000)} мин</button>)}
    </details>
  </section>;
}
