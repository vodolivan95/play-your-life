import { useState } from 'react';
import { batchActions, type BatchAction } from '../taskBatch';
import type { Quest } from '../game';

export default function TaskBatch({ tasks, apply, invert }: {
  tasks: Quest[]; apply: (action: BatchAction, value: string) => void; invert: () => void;
}) {
  const [action, setAction] = useState<BatchAction>('pin');
  const [minutes, setMinutes] = useState('30');
  const [priority, setPriority] = useState('high');
  const total = tasks.reduce((sum,q) => sum + (q.estimateMinutes || 0), 0);
  const unknown = tasks.filter(q => !q.estimateMinutes).length;
  return <section className="daily-batch" aria-label="Групповые действия">
    <small>Выбрано {tasks.length} · {total} мин{unknown > 0 && ' · Без оценки ' + unknown}</small>
    <button type="button" onClick={invert}>Обратить выбор</button>
    <select aria-label="Действие с выбранными" value={action} onChange={event => setAction(event.target.value as BatchAction)}>
      {Object.entries(batchActions).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
    </select>
    {action === 'estimate' && <label>Минут на задачу <input type="number" min={1} max={43200} value={minutes} onChange={e => setMinutes(e.target.value)}/></label>}
    {action === 'priority' && <select aria-label="Общий приоритет" value={priority} onChange={e => setPriority(e.target.value)}>
      <option value="low">Низкий</option><option value="normal">Средний</option><option value="high">Высокий</option><option value="critical">Критичный</option>
    </select>}
    {action === 'auto' && <small>Ручные сигналы заменятся одним по времени задачи. Для даты без времени сигнал отключится.</small>}
    {action === 'clear' && <small>Дедлайны сохранятся. Напоминания останутся без даты.</small>}
    <button type="button" disabled={!tasks.length} onClick={() => {
      const value = action === 'estimate' ? minutes : priority;
      if (window.confirm(batchActions[action] + ' для задач (' + tasks.length + ')?')) apply(action, value);
    }}>Применить к выбранным</button>
  </section>;
}
