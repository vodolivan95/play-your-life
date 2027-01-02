import { useAttachments } from '../attachments/controller';
import type { TaskAttachment } from '../taskDetails';
import { useState } from 'react';
import type { GameState, Quest, TaskLabel } from '../game';
import { parseQuickTask, type QuickInput } from '../quickTask';
import { repeatLabels } from '../taskSettings';
import TaskCreationForm, { type TaskInput } from './TaskCreationForm';
import { validateTaskEditorFields } from '../taskEditor';
import { useDeviceSetting } from './useDeviceSetting';
import './QuickTaskForm.css';

const isDraftName = (value: unknown): value is string => typeof value === 'string' && value.length <= 100;
function stamp(value: string) {
  const [day, time] = value.split('T');
  return day.split('-').reverse().join('.') + (time ? ' в ' + time : '');
}

export default function QuickTaskForm({ state, initial, ownerId, labels, onSave, onAdvanced, onClose, spoken, defaultDay }: {
  state: GameState; initial?: Partial<Quest>;
  spoken?: string;
  defaultDay?: string;
  ownerId: string;
  labels?: TaskLabel[];
  onSave: (task: TaskInput, again: boolean, labels: TaskLabel[]) => void;
  onAdvanced: (task: QuickInput, clear: () => void) => void;
  onClose: () => void;
}) {
  const { files } = useAttachments();
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [savedName, saveName] = useDeviceSetting(`pyl-quick-task:${ownerId}`, '', isDraftName);
  const [voice, setVoice] = useState(spoken);
  const name = voice ? [savedName, voice].filter(Boolean).join(' ').slice(0,100) : savedName;
  function setName(next:string) { setVoice(undefined); saveName(next); }
  const [steps, setSteps] = useDeviceSetting('pyl-quick-steps:' + ownerId, '', (v): v is string => typeof v === 'string' && v.length <= 4000);
  const items = steps.split(/\r?\n/).map(s => s.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')).filter(Boolean);
  const invalid = loading || items.length > 30 || items.some(s => s.length > 100);
  const [sequence, setSequence] = useState(0);
  const [literal, setLiteral] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const parsed = parseQuickTask(name, now, labels, defaultDay);
  const detected = parsed.name !== name.trim();
  const value = literal ? { name: name.trim() } : parsed;
  const task = defaultDay && !value.dueAt && !value.startsAt ? {...value, dueAt: defaultDay} : value;
  const advance = task.details?.reminders?.[0];
  const preview = [
    task.dueAt && (task.startsAt ? stamp(task.startsAt) + ' – ' +
      (task.startsAt.slice(0, 10) === task.dueAt.slice(0, 10) ? task.dueAt.slice(11) : stamp(task.dueAt)) : stamp(task.dueAt)),
    task.repeat && repeatLabels.find(([id]) => id === task.repeat)?.[1],
    task.priority && (task.planning?.urgent ? 'Критичный' : task.priority === 'high' ? 'Высокий' : 'Низкий'),
    task.labelId && '#' + labels?.find(l => l.id === task.labelId)?.name,
    task.estimateMinutes && task.estimateMinutes + ' мин',
    task.pinned && 'Закреплена',
    task.details?.reminders?.length === 0 ? 'Без сигнала' : advance ? 'Сигнал за ' + (advance === 1440 ? 'сутки' : advance + ' мин') : task.dueAt?.includes('T') && 'Сигнал в момент начала',
  ].filter(Boolean);
  function edit(value: string) {
    setName(value);
    setNow(new Date());
  }
  function commit(input: TaskInput, labels: TaskLabel[], mode?: 'more' | 'edit') {
    if (invalid || !task.name) throw new Error('Проверьте название, вложения и пункты задачи.');
    const draft: TaskInput = {
      ...input, ...task,
      details: { ...input.details, ...task.details,
        attachments: [...(input.details?.attachments ?? []), ...attachments] },
      subtasks: [...(input.subtasks ?? []), ...items.map(title => ({ id: crypto.randomUUID(), title, done: false }))],
    };
    if (!draft.subtasks?.length) delete draft.subtasks;
    validateTaskEditorFields(draft);
    if (mode === 'edit') {
      return onAdvanced(draft, () => {
        const titleKey = 'pyl-quick-task:' + ownerId;
        const stepsKey = 'pyl-quick-steps:' + ownerId;
        try {
          // A newer draft may already exist in another tab.
          if ((localStorage.getItem(titleKey) ?? '""') !== JSON.stringify(savedName) ||
              (localStorage.getItem(stepsKey) ?? '""') !== JSON.stringify(steps)) return;
          localStorage.removeItem(titleKey);
          localStorage.removeItem(stepsKey);
        } catch { /* Storage is optional. */ }
      });
    }
    onSave(draft, mode === 'more', labels);
    setName('');
    setSteps('');
    setAttachments([]);
    setLiteral(false);
    if (mode === 'more') setSequence(n => n + 1);
  }
  const options = <>
      {name.length >= 75 && <small aria-live="polite">{name.length} из 100 символов</small>}
      {!literal && !parsed.dueAt && <div className="quick-picks">{['Сегодня', 'Завтра', 'Через 30 мин'].map(token =>
        <button key={token} type="button" disabled={!name.trim() || name.trim().length + token.length >= 100}
          onClick={() => edit(name.trim() + ' ' + token.toLowerCase())}>{token}</button>)}</div>}
      <div aria-live="polite">{!literal && detected && <div className="quick-preview">
        <strong>{task.name}</strong><div>{preview.map(value => <span key={String(value)}>{value}</span>)}</div>
        {task.details?.reminders?.length !== 0 && task.dueAt?.includes('T') && Date.parse(task.startsAt || task.dueAt) - (advance || 0) * 60000 < now.getTime() && <small>Время сигнала уже прошло. Проверь дату.</small>}
      </div>}</div>
      {(detected || literal) && <button className="text-button" type="button" onClick={() => setLiteral(!literal)}>
        {literal ? 'Распознать параметры' : 'Оставить всё в названии'}</button>}
      <details className="quick-help quick-steps" open={steps ? true : undefined}><summary>Чек-лист{items.length ? ' · ' + items.length : ''}</summary>
        <textarea aria-label="Пункты чек-листа" rows={3} maxLength={4000} placeholder="Вставь по одному пункту в строке" value={steps} onChange={e => setSteps(e.target.value)} />
        {invalid && <small role="alert">До 30 пунктов, каждый до 100 символов.</small>}
        {steps && <button className="text-button" type="button" onClick={() => setSteps('')}>Очистить пункты</button>}
      </details>
      <details className="quick-help"><summary>Вложения · {attachments.length}</summary>
        <input type="file" aria-label="Вложение быстрой задачи" disabled={loading || attachments.length >= 10} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setLoading(true); setFileError('');
          void files.add({ kind: 'task', key: 'quick', sphere: 'tasks' }, file)
            .then(ref => setAttachments(list => [...list, ref])).catch(error => setFileError(error.message)).finally(() => setLoading(false));
        }} />
        {attachments.map(a => <p key={a.id}>{a.name} · Ожидает загрузки <button type="button" onClick={() => {
          setAttachments(old => old.filter(f => f.id !== a.id));
          void files.control(a.id, 'discard');
        }}>Убрать</button></p>)}
        {fileError && <p role="alert">{fileError}</p>}
      </details>
      <details className="quick-help"><summary>Как вводить в одну строку</summary>
        <p>Созвон в пятницу 10:00–11:30 за 15 мин</p>
        <p>Отчёт 25.12 на 40 мин !! #Работа</p>
        <p>Можно указать «5 мая», «пт в 9», «через 3 дня», «через 2 недели». Подойдут «через 2 часа», «послезавтра», «каждый день», «по будням», «каждую неделю», «каждый месяц». Для сигнала укажи время и опережение от минуты до 30 дней, например «за 10 мин». Команда «без сигнала» отключит его, «!закрепить» закрепит задачу.</p>
        <p>! низкий, !! высокий, !!! критичный. Используй существующую метку, например #«Мой дом».</p>
      </details>
  </>;
  return <TaskCreationForm key={sequence} state={state} initial={{ sphere: 'tasks', difficulty: 'Simple', ...initial }}
    quick={{ name, edit, options }} submitLabel="Сохранить" onSave={commit} onClose={onClose} />;
}
