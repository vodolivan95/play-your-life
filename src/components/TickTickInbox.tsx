import { importLinks } from '../attachments/ticktick';
import './TickTickInbox.css';
import { useContext, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { spheres } from '../game';
import type { GameState, Quest } from '../game';
import TaskCreationForm from './TaskCreationForm';
import { remoteFields } from '../ticktick';
import { TickTickContext } from '../tickTickContext';
import { canLinkIncomingTask, filterIncomingTasks, formatIncomingDate, goalsForSphere, incomingForScope, openStages } from '../ticktickInbox';
import type { IncomingChoice, IncomingFilter, IncomingScope, IncomingTask } from '../ticktickInbox';

const pageSize = 20;

export function IncomingTaskEditor({ initialStage, item, state, onChange, scope, onClose, onAccept }: {
  initialStage?: string;
  item: IncomingTask;
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  scope?: IncomingScope;
  onClose: () => void;
  onAccept: (choice: IncomingChoice) => Promise<unknown>;
}) {
  const sphere = scope?.sphereId ?? item.sphere;
  const goal = goalsForSphere(state, sphere).find(g => g.id === (scope?.goalId ?? item.goalId));
  const stage = openStages(goal).find(s => s.id === (scope?.stageId??initialStage));
  return <TaskCreationForm state={state} onGlobalChange={onChange} scopeSphere={scope?.sphereId}
      initial={{ ...remoteFields(item.remote), ...importLinks(item.remote), name: item.remote.title.slice(0, 100), sphere, difficulty: 'Medium', goalId: goal?.id, stageId: stage?.id, tickTickSharedAt: new Date().toISOString() }}
      taskLabels={state.taskLabels ?? []} submitLabel="Принять в игру" onClose={onClose} onSave={async (task, labels) => {
        await onAccept({ sphere: task.sphere, goalId: task.goalId ?? '', stageId: task.stageId, editor: task, labels });
      }} />;
}

function Row({ compact: requestedCompact, item, state, onChange, busy, listName, scope, candidates, onAccept, onDismiss, onDelete }: {
  compact?:boolean; item: IncomingTask; state: GameState; onChange: Dispatch<SetStateAction<GameState>>; busy: boolean;
  listName: string; scope?: IncomingScope;
  candidates: Quest[];
  onAccept: (choice: IncomingChoice) => Promise<string>; onDismiss: () => Promise<void>; onDelete: () => Promise<void>;
}) {
  const compact = import.meta.env.VITE_ANDROID_APP === 'true' && requestedCompact;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [expanded,expand]=useState(false);
  const [sphere,setSphere]=useState(item.sphereAssigned===false?'':item.sphere);
  const [goalId,setGoal]=useState(item.goalId??'');
  const [stageId,setStage]=useState('');
  const goals=compact && expanded ? goalsForSphere(state,sphere) : [];
  const goal=goals.find(g=>g.id===goalId);
  const stages=openStages(goal);
  async function run(action: () => Promise<unknown>) {
    try { setError(''); await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); }
  }
  return <li className="ticktick-inbox-item">
    <div className="ticktick-inbox-title"><strong>{item.remote.title}</strong>
      {item.possibleDuplicate && <p className="ticktick-possible-duplicate" role="note">Возможный дубль: похожая задача уже есть в игре или в TickTick. Проверь, что это отдельная задача, прежде чем принимать её.</p>}
      <div className="ticktick-inbox-meta"><span className="ticktick-pill">Список: {listName}</span>
        <span className="ticktick-pill">{item.sphereAssigned === false ? 'Без сферы' : spheres.find(s => s.id === item.sphere)?.name}</span>
        {item.goalId && <span className="ticktick-pill">{state.goals.find(g => g.id === item.goalId)?.name}</span>}
        <span className="ticktick-pill">{formatIncomingDate(item.remote.dueDate) || 'Без срока'}</span></div>
    </div>
    {compact && expanded && <div className="mt-assign">
      <label>Сфера<select value={sphere} onChange={e=>{setSphere(e.target.value);setGoal('');setStage('');}}>
        <option value="">Выбери сферу</option>{spheres.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Проект<select disabled={!sphere} value={goal?.id??''} onChange={e=>{setGoal(e.target.value);setStage('');}}>
        <option value="">Без проекта</option>{goals.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <label>Этап<select disabled={!goal} value={stageId} onChange={e=>setStage(e.target.value)}>
        <option value="">Без этапа</option>{stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className="mt-primary" disabled={busy || !sphere || (!!goalId && !goal) || (!!stageId && !stages.some(s=>s.id===stageId))}
        onClick={()=>void run(()=>onAccept({sphere,goalId,stageId:stageId||undefined}))}>✓ Принять в игру</button>
    </div>}
    {candidates.length > 0 && (!compact || expanded || item.possibleDuplicate) && <div className="quick-task-actions">
      <label>Возможный дубль <select value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Выбрать задачу из игры</option>
        {candidates.map(task => <option key={task.id} value={task.id}>{task.name} · {state.goals.find(goal => goal.id === task.goalId)?.name ?? 'Без проекта'} · {task.dueAt?.slice(0, 10) ?? 'Без даты'}</option>)}
      </select></label>
      <button type="button" className="secondary-button" disabled={busy || !selected} onClick={() => {
        const task = candidates.find(candidate => candidate.id === selected);
        if (task) void run(() => onAccept({ sphere: task.sphere, goalId: task.goalId ?? '', linkLocalId: task.id }));
      }}>Связать с существующей</button>
    </div>}
    <div className="ticktick-inbox-actions">
      {compact && <button className="ticktick-sort-button" disabled={busy} aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Свернуть':'Разобрать'}</button>}
      {(!compact || expanded) && <button className="ticktick-sort-button" disabled={busy} onClick={() => setOpen(true)}>{compact?'Все поля':'Разобрать'}</button>}
      <button className="text-button" disabled={busy} onClick={() => void run(onDismiss)}>Пропустить</button>
      {(!compact || expanded) && <button className="text-button danger" disabled={busy} onClick={() => {
        if (window.confirm(`Удалить задачу «${item.remote.title}»? Она пропадёт и из TickTick.`)) void run(onDelete);
      }}>Удалить</button>}
    </div>
    {open && <IncomingTaskEditor item={compact?{...item,sphere:sphere||item.sphere,goalId:goal?.id}:item} initialStage={compact?stageId:undefined} state={state} onChange={onChange} scope={scope} onClose={() => setOpen(false)} onAccept={onAccept} />}
    {error && <p className="transfer-message" role="alert">{error}</p>}
  </li>;
}
export default function TickTickInbox({ state, onChange, scope, compact: requestedCompact }: { compact?:boolean; state: GameState; onChange: Dispatch<SetStateAction<GameState>>; scope?: IncomingScope }) {
  const compact = import.meta.env.VITE_ANDROID_APP === 'true' && requestedCompact;
  const manager = useContext(TickTickContext);
  const [shown, setShown] = useState(pageSize);
  const [filter, setFilter] = useState<IncomingFilter>('all');
  const [notice, setNotice] = useState('');
  const active = Boolean(manager?.connection && manager.connected && state.profile.mode !== 'demo');
  // Если диалог открылся во время обмена, дождёмся освобождения менеджера.
  const requested = useRef(false);
  useEffect(() => {
    if (!active || manager?.offline || manager?.dirty) {
      requested.current = false;
    } else if (manager && !manager.busy && !requested.current) {
      requested.current = true;
      void manager.loadIncoming().then(started => { if (!started) requested.current = false; });
    }
  }, [active, manager]);
  if (!manager?.connection || !active) return null;
  const { connection } = manager;
  const names = new Map(manager.projects.map((p) => [p.id, p.name]));
  const scopedItems = incomingForScope(manager.incoming, connection, scope);
  const items = filterIncomingTasks(scopedItems, filter);
  const visibleItems = items.slice(0, shown);
  const mapped = !scope || items.length > 0 || Boolean(manager.connection?.sphereLists?.[scope.sphereId]);
  return <section className="ticktick-inbox" aria-label="Входящие из TickTick">
    <div className="ticktick-inbox-head">
      <h3>Входящие из TickTick{items.length > 0 && <span className="ticktick-badge-count" aria-label={`Задач: ${items.length}`}>{items.length}</span>}</h3>
      <span className="ticktick-inbox-note">Без ограничения по сроку{manager.inboxNew > 0 ? ` · новых: ${manager.inboxNew}` : ''}</span>
      <div className="ticktick-inbox-choice" role="group" aria-label="Фильтр входящих">
        {([['all', 'Все'], ['duplicates', 'Дубли'], ['today', 'Сегодня'], ['unassigned', 'Без сферы']] as const).map(([id, label]) => (
          <button key={id} type="button" className="ticktick-chip" aria-pressed={filter === id} onClick={() => { setFilter(id); setShown(pageSize); }}>{label}</button>
        ))}
      </div>
      <button className="ticktick-refresh" disabled={manager.busy || manager.offline} onClick={() => void manager.refreshAll()}>{manager.inboxBusy ? 'Проверяем…' : 'Обновить'}</button>
    </div>
    {compact && (manager.offline || manager.dirty) && <p role="status">{manager.offline?'Нет подключения':'Дождись сохранения изменений'}</p>}
    {!scope && <button className="secondary-button" disabled={manager.busy || manager.offline || manager.dirty}
      onClick={() => void manager.recover()}>Загрузить открытые и завершённые с 1 октября 2026</button>}
    {!scope && manager.recoveryReport && <p role="status">{manager.recoveryReport}</p>}
    {manager.inboxError && <p className="transfer-message" role="alert">{manager.inboxError}</p>}
    {!mapped && <p className="empty">Сопоставь эту сферу со списком в настройках TickTick ниже и сохрани настройки.</p>}
    {mapped && !items.length && !manager.inboxError && <p className="empty">{manager.inboxBusy ? 'Загружаем входящие…' : filter !== 'all' ? 'По этому фильтру задач нет.' : scope ? 'Новых задач в списке этой сферы нет.' : 'Новых задач в сопоставленных списках нет.'}</p>}
      {items.length > 0 && <ul className="ticktick-inbox-list">
      {visibleItems.map((item) => <Row compact={compact} key={`${scope?.sphereId ?? ''}:${scope?.goalId ?? ''}:${scope?.stageId ?? ''}:${item.remote.id}`} item={item} state={state} onChange={onChange} busy={manager.busy || !!(compact && (manager.offline || manager.dirty))} scope={scope}
        candidates={state.quests.filter(task => canLinkIncomingTask(task, connection, item))}
        listName={names.get(item.projectId) ?? 'без названия'}
        onAccept={async (choice) => { const message = await manager.acceptIncoming(item.remote.id, choice); setNotice(message); return message; }}
        onDismiss={() => manager.dismissIncoming(item.remote.id)}
        onDelete={async () => { await manager.deleteIncoming(item.remote.id, item.projectId); setNotice(`Задача «${item.remote.title}» удалена из игры и из TickTick.`); }} />)}
    </ul>}
    {items.length > visibleItems.length && <button className="text-button" onClick={() => setShown((n) => n + pageSize)}>Показать ещё ({items.length - visibleItems.length})</button>}
    {notice && <p className="transfer-message" role="status">{notice}</p>}
  </section>;
}
