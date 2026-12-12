import { useState } from 'react';
import { differingAccountFields } from '../accountDiff';
import type { GameState } from '../game';

const labels: Record<string, string> = { quests: 'Задачи', goals: 'Проекты', habits: 'Привычки', profile: 'Профиль', name: 'Имя или название', notes: 'Заметки', dueAt: 'Срок', startsAt: 'Начало', xp: 'Опыт', coins: 'Лайфкоины', done: 'Выполнено', financeTransactions: 'Финансовые записи' };
const preview = (value: unknown) => value === undefined ? 'пусто' : typeof value === 'string' ? value.slice(0, 170) : JSON.stringify(value).slice(0, 170);

export default function AccountConflictFields({ local, cloud, onApply }: {
  local: GameState; cloud: GameState; onApply: (fields: ReadonlySet<string>) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [count, setCount] = useState(30);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = differingAccountFields(local, cloud);
  return <details>
    <summary>Сравнить поля · {fields.length}</summary>
    <p>Отметь поля, для которых нужно взять значение из облака. Для остальных будет использовано значение устройства.</p>
    {fields.slice(0, count).map(field => <fieldset key={field.id}>
      <legend>{field.path.map(part => typeof part === 'string' ? labels[part] ?? part : part.id).join(' · ')}</legend>
      <p>Устройство · {preview(field.local)}</p>
      <label><input type="checkbox" checked={picked.includes(field.id)} onChange={event => setPicked(event.target.checked ? [...picked, field.id] : picked.filter(id => id !== field.id))} /> Облако · {preview(field.cloud)}</label>
    </fieldset>)}
    {fields.length > count && <button className="text-button" type="button" onClick={() => setCount(count + 30)}>Показать ещё</button>}
    <button className="primary-button" type="button" disabled={busy || !picked.length} onClick={async () => {
      setBusy(true);
      setError('');
      try { await onApply(new Set(picked)); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось сохранить выбранные поля.'); }
      finally { setBusy(false); }
    }}>Сохранить выбор полей</button>
    {error && <p role="alert">{error}</p>}
  </details>;
}
