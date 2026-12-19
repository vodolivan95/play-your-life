import { useState } from 'react';
import { reminderPlan } from '../taskReminders';
import type { Quest } from '../game';

export default function TaskSignals({task, disabled, change}: {
  task: Quest; disabled: boolean; change: (offsets: number[] | undefined) => void;
}) {
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState(1);
  const { base, offsets } = reminderPlan(task);
  const at = base ? Date.parse(base.length === 10 ? base + 'T09:00' : base) : undefined;
  const delta = Number(amount) * unit;
  const full = offsets.length >= 5;
  const repeated = offsets.includes(delta);
  const valid = Number.isInteger(Number(amount)) && delta > 0 && delta <= 43200;
  const timeline = offsets.slice().sort((a,b) => b - a);
  return <>
    {at !== undefined && timeline.length > 0 && <small aria-live="polite" className="daily-signals">
      {timeline.map(n => {
        const when = new Date(at - n * 60000);
        return <span key={n}>⏰ {when.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>;
      })}
    </small>}
    {!disabled && <details className="daily-custom">
      <summary>Настроить сигналы · {offsets.length} из 5</summary>
      <div>
        <input aria-label="За сколько напомнить" type="number" inputMode="numeric" min="1" max={43200/unit} placeholder="10" value={amount} onChange={e => setAmount(e.target.value)} />
        <select aria-label="Единица опережения" value={unit} onChange={e => setUnit(+e.target.value)}>
          <option value="1">минут</option><option value="60">часов</option><option value="1440">дней</option>
        </select>
        <button type="button" disabled={!valid || repeated || full} onClick={() => { change([...offsets, delta]); setAmount(''); }}>Добавить сигнал</button>
      </div>
      <small role="status">{full ? 'Достигнут лимит. Сними один из сигналов.' : amount && !valid ? 'Укажи целое число от 1 минуты до 30 дней.' : amount && repeated ? 'Такой сигнал уже есть.' : 'Отсчёт до начала или окончания задачи.'}</small>
      <div>
        <button type="button" disabled={!offsets.length} onClick={() => change([])}>Выключить все</button>
        <button type="button" disabled={task.details?.reminders === undefined} onClick={() => change(undefined)}>Вернуть автосигнал</button>
      </div>
    </details>}
  </>;
}
