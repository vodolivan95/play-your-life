import { useState } from 'react';
import type { TaskLabel } from '../game';
import { parseQuickTask, type QuickInput } from '../quickTask';
import { repeatLabels } from '../taskSettings';
import ScreenDialog from './ScreenDialog';
import { useDeviceSetting } from './useDeviceSetting';
import './QuickTaskForm.css';

const isDraftName = (value: unknown): value is string => typeof value === 'string' && value.length <= 100;
function stamp(value: string) {
  const [day, time] = value.split('T');
  return day.split('-').reverse().join('.') + (time ? ' в ' + time : '');
}

export default function QuickTaskForm({ ownerId, labels, onSave, onAdvanced, onClose }: {
  ownerId: string;
  labels?: TaskLabel[];
  onSave: (task: QuickInput) => void;
  onAdvanced: (task: QuickInput) => void;
  onClose: () => void;
}) {
  const [name, setName] = useDeviceSetting(`pyl-quick-task:${ownerId}`, '', isDraftName);
  const [literal, setLiteral] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const parsed = parseQuickTask(name, now, labels);
  const detected = parsed.name !== name.trim();
  const task = literal ? { name: name.trim() } : parsed;
  const advance = task.details?.reminders?.[0];
  const preview = [
    task.dueAt && (task.startsAt ? stamp(task.startsAt) + ' – ' +
      (task.startsAt.slice(0, 10) === task.dueAt.slice(0, 10) ? task.dueAt.slice(11) : stamp(task.dueAt)) : stamp(task.dueAt)),
    task.repeat && repeatLabels.find(([id]) => id === task.repeat)?.[1],
    task.priority && (task.planning?.urgent ? 'Критичный' : task.priority === 'high' ? 'Высокий' : 'Низкий'),
    task.labelId && '#' + labels?.find(l => l.id === task.labelId)?.name,
    task.estimateMinutes && task.estimateMinutes + ' мин',
    advance ? 'Сигнал за ' + (advance === 1440 ? 'сутки' : advance + ' мин') : task.dueAt?.includes('T') && 'Сигнал в момент начала',
  ].filter(Boolean);
  function edit(value: string) {
    setName(value);
    setNow(new Date());
  }
  return <ScreenDialog label="Быстрая задача" className="quick-task-dialog" onClose={onClose}>
    <form className="panel quick-task-form" onSubmit={event => {
      event.preventDefault();
      if (!task.name) return;
      onSave(task);
      setName('');
    }}>
      <div className="quick-heading"><strong>Быстрая задача</strong><button type="button" className="text-button" aria-label="Закрыть" onClick={onClose}>×</button></div>
      <label>Название задачи<textarea required autoFocus rows={2} enterKeyHint="done" maxLength={100} value={name}
        placeholder="Созвон завтра в 10:30" onChange={event => edit(event.target.value.replace(/[\n\r]/g, ' '))}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} /></label>
      {!literal && !parsed.dueAt && <div className="quick-picks">{['Сегодня', 'Завтра', 'Через 30 мин'].map(token =>
        <button key={token} type="button" disabled={!name.trim() || name.trim().length + token.length >= 100}
          onClick={() => edit(name.trim() + ' ' + token.toLowerCase())}>{token}</button>)}</div>}
      <div aria-live="polite">{!literal && detected && <div className="quick-preview">
        <strong>{task.name}</strong><div>{preview.map(value => <span key={String(value)}>{value}</span>)}</div>
        {task.dueAt?.includes('T') && Date.parse(task.startsAt || task.dueAt) - (advance || 0) * 60000 < now.getTime() && <small>Время сигнала уже прошло. Проверь дату.</small>}
      </div>}</div>
      {(detected || literal) && <button className="text-button" type="button" onClick={() => setLiteral(!literal)}>
        {literal ? 'Распознать параметры' : 'Оставить всё в названии'}</button>}
      <details className="quick-help"><summary>Как вводить в одну строку</summary>
        <p>Созвон в пятницу 10:00–11:30 за 15 мин</p>
        <p>Отчёт 25.12 на 40 мин !! #Работа</p>
        <p>Подойдут «через 2 часа», «послезавтра», «каждый день», «по будням», «каждую неделю», «каждый месяц». Для сигнала укажи время и «за 15 мин», «за 1 час» или «за 24 часа».</p>
        <p>! низкий, !! высокий, !!! критичный. Используй существующую метку, например #«Мой дом».</p>
      </details>
      <div className="quick-task-actions">
        <button type="button" className="secondary-button" onClick={() => { onAdvanced(task); setName(''); }}>Все поля</button>
        <button type="submit" className="primary-button" disabled={!task.name}>Сохранить</button>
      </div>
    </form>
  </ScreenDialog>;
}
