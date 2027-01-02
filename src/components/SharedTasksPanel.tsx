import SharedListEditor from './SharedListEditor';
import { useEffect, useRef, useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import {
  acceptSharedInvite,
  addSharedComment,
  createSharedInvite,
  createSharedSpace,
  createSharedTask,
  readSharedSpaceId,
  rememberSharedSpaceId,
  subscribeSharedHistory,
  subscribeSharedSpace,
  subscribeSharedTasks,
  updateSharedTask,
} from '../sharedTasks';
import type { SharedHistory, SharedSpace, SharedTask } from '../sharedTasks';
import SharedProjectCopiesPanel from './SharedProjectCopiesPanel';
import type { ImportInput } from '../sharedProjectImport';
import SharedProjectsPanel from './SharedProjectsPanel';
import './SharedTasksPanel.css';

type Props = { sync?: { owner: string; spaceId: string }; onSync: (id?: string) => void; projectsOnly?: boolean; database: Firestore; userId: string; userName: string; savedId?: string; projectSource: ImportInput; onLink: (id: string) => void };

export default function SharedTasksPanel({ sync, onSync, projectsOnly = false, database, userId, userName, savedId, projectSource, onLink }: Props) {
  const spaceId = savedId ?? readSharedSpaceId(localStorage, userId);
  const [space, setSpace] = useState<SharedSpace | null>(null);
  const [openedTask, openTask] = useState('');
  const [tasks, setTasks] = useState<SharedTask[]>([]);
  const [history, setHistory] = useState<SharedHistory[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const actionInFlight = useRef(false);
  const [myCode, setMyCode] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [invite, setInvite] = useState('');
  const [taskName, setTaskName] = useState('');
  const [comment, setComment] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!spaceId) return;
    const fail = (error: Error) => setMessage(error.message || 'Не удалось синхронизировать общие задачи.');
    const unsubSpace = subscribeSharedSpace(database, spaceId, setSpace, fail);
    const unsubTasks = subscribeSharedTasks(database, spaceId, list => { setTasks(list); setLoaded(true); }, fail);
    const unsubHistory = projectsOnly ? undefined : subscribeSharedHistory(database, spaceId, setHistory, fail);
    return () => { unsubSpace(); unsubTasks(); unsubHistory?.(); };
  }, [database, spaceId, projectsOnly]);
  async function run(action: () => Promise<void>, success: string) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true); setMessage('');
    try { await action(); setMessage(success); } catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось выполнить действие.'); }
    finally { actionInFlight.current = false; setBusy(false); }
  }
  const archived = tasks.filter(task => task.archived);
  function toggleArchive(task: SharedTask) {
    if (!space || space.memberIds.length !== 2) return;
    const label = task.archived ? 'Задача восстановлена' : 'Задача перемещена в общую корзину';
    void run(() => updateSharedTask(database, space.id, userId, task, { archived: !task.archived }, label), `${label}.`);
  }
  function remember(id: string) { rememberSharedSpaceId(localStorage, userId, id); onLink(id); }
  return (
    <section className="panel shared-tasks-panel" aria-label="Совместные задачи">
      <div className="shared-tasks-heading">
        <div><span className="profile-section-label">Сфера для двоих</span><h2>Совместные задачи</h2></div>
        {space && <span className="shared-status">{space.memberIds.length}/2 участника</span>}
      </div>
      {!projectsOnly && <p className="shared-tasks-note">Задачи из этого списка видны обоим участникам в сфере «Совместные задачи». Личные задачи, проекты и остальные сферы доступны только тебе.</p>}
      {space && <div className="shared-members">{space.memberIds.map(id => <span key={id}>{space.members[id]?.name || 'Участник'}{id === space.ownerId ? ' · владелец' : ''}</span>)}</div>}
      {(!spaceId || space?.memberIds.length === 1) && <div className="shared-setup">
        <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => {
          const id = spaceId ?? await createSharedSpace(database, userId, 'Совместные задачи', userName);
          remember(id);
          setMyCode(await createSharedInvite(database, id, userId));
        }, 'Код действует до 7 дней. Передай его только второму участнику.')}>Создать код приглашения</button>
        {myCode && <p className="shared-invite">Твой код <strong>{myCode}</strong></p>}
        {(!spaceId || (loaded && !tasks.length)) && <>
          <div className="shared-divider">или</div>
          <label>Код другого пользователя<input value={invite} autoComplete="off" spellCheck={false} maxLength={10} onChange={event => setInvite(event.target.value.trim().toUpperCase())} /></label>
          <button type="button" className="secondary-button" disabled={busy || invite.length !== 10} onClick={() => void run(async () => {
            const id = await acceptSharedInvite(database, invite, userId, userName);
            setSpace(null); setTasks([]); setHistory([]); setMyCode(''); setInvite('');
            remember(id);
          }, 'Совместная сфера подключена.')}>Принять приглашение</button>
        </>}
      </div>}
      {space?.memberIds.length === 2 && <SharedProjectsPanel key={space.id} database={database} spaceId={space.id} userId={userId} tasks={tasks} expanded />}
      {space?.memberIds.length === 2 && <details open={!sync || sync.owner !== userId || sync.spaceId !== space.id}>
        <summary>Синхронизация проектов этой сферы</summary>
        <p>Оба участника смогут менять все текущие и будущие проекты этой сферы. Переносятся названия, этапы, задачи и отметки выполнения. Личные оригиналы остаются отдельно. Работайте в разделе «Совместные проекты».</p>
        <button type="button" className="secondary-button" onClick={() => {
          if (sync?.owner === userId && sync.spaceId === space.id) onSync();
          else if (window.confirm('Перенести мои опубликованные копии и все проекты этой сферы, включая будущие? Уже перенесённые проекты останутся у обоих даже после отключения.')) onSync(space.id);
        }}>{sync?.owner === userId && sync.spaceId === space.id ? 'Остановить перенос новых проектов' : 'Подключить все проекты сферы'}</button>
      </details>}
      {space?.memberIds.length === 2 && <SharedProjectCopiesPanel key={userId + ':' + space.id} database={database} spaceId={space.id} userId={userId} source={projectSource} />}
      {space && !projectsOnly && <>
        <div className="shared-new-task"><input aria-label="Название общей задачи" placeholder="Новая общая задача" value={taskName} maxLength={120} onChange={event => setTaskName(event.target.value)} /><button type="button" className="primary-button" disabled={busy || !taskName.trim()} onClick={() => void run(async () => { await createSharedTask(database, space.id, userId, taskName); setTaskName(current => current === taskName ? '' : current); }, 'Задача добавлена.')}>Добавить</button></div>
        <div className="shared-task-list">{tasks.filter(task => !task.archived).map(task => <article className={task.done ? 'shared-task is-done' : 'shared-task'} key={task.id}>
          <div><input type="checkbox" aria-label={'Выполнение: ' + task.name} checked={task.done} disabled={busy} onChange={() => void run(() => updateSharedTask(database, space.id, userId, task, { done: !task.done, completedAt: !task.done ? new Date().toISOString() : undefined }, task.done ? 'Снята отметка выполнения' : 'Задача выполнена'), 'Изменение синхронизировано.')} /><button className="shared-open-task" type="button" onClick={() => openTask(task.id)}><strong>{task.name}</strong></button></div>
          {task.id === openedTask && <SharedListEditor database={database} userId={userId} spaceId={space.id}
            task={task} onClose={() => openTask('')} notify={setMessage} />}
          <small>Изменено участником · ревизия {task.revision}</small>
          {space.memberIds.length === 2 && <button type="button" className="secondary-button" disabled={busy} aria-label={`В корзину: ${task.name}`} onClick={() => toggleArchive(task)}>В корзину</button>}
          <div className="shared-comment"><input aria-label={`Комментарий к ${task.name}`} placeholder="Комментарий" value={comment[task.id] ?? ''} onChange={event => setComment(current => ({ ...current, [task.id]: event.target.value }))} /><button type="button" disabled={busy || !comment[task.id]?.trim()} onClick={() => void run(async () => { await addSharedComment(database, space.id, task.id, userId, comment[task.id]); setComment(current => current[task.id] === comment[task.id] ? { ...current, [task.id]: '' } : current); }, 'Комментарий отправлен.')}>Добавить</button></div>
        </article>)}</div>
        {space.memberIds.length === 2 && archived.length > 0 && <details className="shared-history">
          <summary>Общая корзина ({archived.length})</summary>
          {archived.map(task => <div className="shared-task" key={task.id}>
            <strong>{task.name}</strong>
            <button type="button" className="secondary-button" disabled={busy} aria-label={`Восстановить: ${task.name}`} onClick={() => toggleArchive(task)}>Восстановить</button>
          </div>)}
        </details>}
        {history.length > 0 && <details className="shared-history"><summary>Последние события общей сферы ({history.length})</summary>{history.map(item => <p key={item.id}>{item.summary} · ревизия {item.revision}</p>)}</details>}
      </>}
      {message && <p className="shared-message" role="status">{message}</p>}
    </section>
  );
}
