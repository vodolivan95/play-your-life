import { useEffect, useState } from 'react';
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
import './SharedTasksPanel.css';

type Props = { database: Firestore; userId: string; userName: string };

export default function SharedTasksPanel({ database, userId, userName }: Props) {
  const [spaceId, setSpaceId] = useState(() => readSharedSpaceId(localStorage, userId));
  const [space, setSpace] = useState<SharedSpace | null>(null);
  const [tasks, setTasks] = useState<SharedTask[]>([]);
  const [history, setHistory] = useState<SharedHistory[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [projectName, setProjectName] = useState('Наши совместные задачи');
  const [invite, setInvite] = useState('');
  const [taskName, setTaskName] = useState('');
  const [comment, setComment] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!spaceId) return;
    const fail = (error: Error) => setMessage(error.message || 'Не удалось синхронизировать общие задачи.');
    const unsubSpace = subscribeSharedSpace(database, spaceId, setSpace, fail);
    const unsubTasks = subscribeSharedTasks(database, spaceId, setTasks, fail);
    const unsubHistory = subscribeSharedHistory(database, spaceId, setHistory, fail);
    return () => { unsubSpace(); unsubTasks(); unsubHistory(); };
  }, [database, spaceId]);
  async function run(action: () => Promise<void>, success: string) {
    setBusy(true); setMessage('');
    try { await action(); setMessage(success); } catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось выполнить действие.'); }
    finally { setBusy(false); }
  }
  function remember(id: string) { rememberSharedSpaceId(localStorage, userId, id); setSpaceId(id); }
  return (
    <section className="panel shared-tasks-panel" aria-label="Совместные задачи">
      <div className="shared-tasks-heading">
        <div><span className="profile-section-label">Совместный проект</span><h2>Совместные задачи</h2></div>
        {space && <span className="shared-status">{space.memberIds.length}/2 участника</span>}
      </div>
      <p className="shared-tasks-note">Только этот проект синхронизируется с другим пользователем. Остальные сферы, проекты и личные задачи приватны.</p>
      {!spaceId && <div className="shared-setup">
        <label>Название проекта<input value={projectName} maxLength={120} onChange={event => setProjectName(event.target.value)} /></label>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => remember(await createSharedSpace(database, userId, projectName, userName)), 'Проект создан. Теперь пригласи второго участника.')}>Создать общий проект</button>
        <div className="shared-divider">или</div>
        <label>Код приглашения<input value={invite} maxLength={10} onChange={event => setInvite(event.target.value.toUpperCase())} /></label>
        <button type="button" className="secondary-button" disabled={busy || invite.length !== 10} onClick={() => void run(async () => remember(await acceptSharedInvite(database, invite, userId, userName)), 'Ты подключён к общему проекту.')}>Принять приглашение</button>
      </div>}
      {space && <>
        <div className="shared-members">{space.memberIds.map(id => <span key={id}>{space.members[id]?.name || 'Участник'}{id === space.ownerId ? ' · владелец' : ''}</span>)}</div>
        {space.memberIds.length < 2 && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(async () => setInvite(await createSharedInvite(database, space.id, userId)), 'Код приглашения создан на 7 дней.')}>Создать код приглашения</button>}
        {invite && <p className="shared-invite" role="status">Код: <strong>{invite}</strong> · передай его второму пользователю</p>}
        <div className="shared-new-task"><input aria-label="Название общей задачи" placeholder="Новая общая задача" value={taskName} maxLength={120} onChange={event => setTaskName(event.target.value)} /><button type="button" className="primary-button" disabled={busy || !taskName.trim()} onClick={() => void run(async () => { await createSharedTask(database, space.id, userId, taskName); setTaskName(''); }, 'Задача добавлена.')}>Добавить</button></div>
        <div className="shared-task-list">{tasks.filter(task => !task.archived).map(task => <article className={task.done ? 'shared-task is-done' : 'shared-task'} key={task.id}>
          <label><input type="checkbox" checked={task.done} disabled={busy} onChange={() => void run(() => updateSharedTask(database, space.id, userId, task, { done: !task.done, completedAt: !task.done ? new Date().toISOString() : undefined }, task.done ? 'Снята отметка выполнения' : 'Задача выполнена'), 'Изменение синхронизировано.')} /><strong>{task.name}</strong></label>
          <small>Изменено участником · ревизия {task.revision}</small>
          <div className="shared-comment"><input aria-label={`Комментарий к ${task.name}`} placeholder="Комментарий" value={comment[task.id] ?? ''} onChange={event => setComment(current => ({ ...current, [task.id]: event.target.value }))} /><button type="button" disabled={busy || !comment[task.id]?.trim()} onClick={() => void run(async () => { await addSharedComment(database, space.id, task.id, userId, comment[task.id]); setComment(current => ({ ...current, [task.id]: '' })); }, 'Комментарий отправлен.')}>Добавить</button></div>
        </article>)}</div>
        {history.length > 0 && <details className="shared-history"><summary>История общей сферы ({history.length})</summary>{history.slice(0, 20).map(item => <p key={item.id}>{item.summary} · ревизия {item.revision}</p>)}</details>}
      </>}
      {message && <p className="shared-message" role="status">{message}</p>}
    </section>
  );
}
