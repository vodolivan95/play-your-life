import type { SharedProjectCopy } from '../sharedProjectCopyPayload';
import SharedProjectWorkspace from './SharedProjectWorkspace';
import { useEffect, useState } from 'react';
import SharedProjectCard from './SharedProjectCard';
import type { Firestore } from 'firebase/firestore';
import type { ImportInput } from '../sharedProjectImport';
import { previewAllSharedProjectCopies, publishAllSharedProjectCopies, subscribeSharedProjectCopies, withdrawSharedProjectCopy } from '../sharedProjectCopies';

export default function SharedProjectCopiesPanel({ database, spaceId, userId, source }: {
  database: Firestore; spaceId: string; userId: string; source: ImportInput;
}) {
  type Rows = Parameters<Parameters<typeof subscribeSharedProjectCopies>[2]>[0];
  const [rows, setRows] = useState<Rows>([]);
  const [withdrawError, setWithdrawError] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof previewAllSharedProjectCopies>>([]);
  const count = source.goals.filter(goal => goal.sphere === 'together').length;

  useEffect(() => subscribeSharedProjectCopies(database, spaceId, setRows,
    () => setMessage('Не получилось загрузить опубликованные проекты.')), [database, spaceId]);

  return <section aria-label="Проекты из совместной сферы">
    <h3>Проекты из совместной сферы</h3>
    {count > 0 && <p>Партнёр увидит опубликованную копию. Правки исходного проекта и перенос в другую сферу не меняют копию: доступ можно отозвать здесь.</p>}
    {count > 0 && <button type="button" className="secondary-button" disabled={pending} onClick={() => {
      try { setPreview(previewAllSharedProjectCopies(source, userId)); setMessage(''); }
      catch (error) { setPreview([]); setMessage(error instanceof Error ? error.message : 'Не удалось подготовить проекты.'); }
    }}>Открыть доступ ко всем проектам ({count})</button>}
    {preview.length > 0 && <div>
      <p>Партнёр увидит только названия проектов, этапов, задач и отметки выполнения. Исходные данные не изменятся.</p>
      {preview.map(({ id, name, body }) => <details key={id}><summary>{name}</summary>
        <SnapshotContents {...JSON.parse(body) as Content} />
      </details>)}
      <button type="button" className="primary-button" disabled={pending} onClick={async () => {
        setPending(true);
        try {
          const published = await publishAllSharedProjectCopies(database, spaceId, userId, source, preview);
          setMessage(published ? 'Партнёр может открыть проекты из списка.' : 'Эти копии уже доступны партнёру.');
          setPreview([]);
        } catch (error) {
          setMessage(error instanceof Error ? error.message : 'Не удалось открыть доступ. Повтори попытку.');
        } finally { setPending(false); }
      }}>Подтвердить доступ ({preview.length})</button>
    </div>}
    <div className="gl-list shared-project-cards">{rows.map(row => <SharedProjectCard key={row.id} name={row.name}
      done={row.tasks.filter(task => task.done).length} total={row.tasks.length} kind="copy">
      <SharedProjectWorkspace project={row.name}
        stages={row.stages.map((name, i) => ({ id: String(i), name }))}
        tasks={row.tasks.map((task, i) => ({ ...task, id: String(i), stageId: task.stage === null ? null : String(task.stage) }))}>
      {row.createdBy === userId && <button type="button" className="secondary-button" disabled={pending} onClick={async () => {
        if (!window.confirm('Отозвать доступ к копии проекта? Исходный проект останется.')) return;
        setPending(true);
        setWithdrawError('');
        try { await withdrawSharedProjectCopy(database, spaceId, row.id); setMessage('Доступ к копии отозван.'); }
        catch { setWithdrawError(row.id); }
        finally { setPending(false); }
      }}>Отозвать доступ</button>}
      {withdrawError === row.id && <p role="alert">Не удалось отозвать доступ. Повтори попытку.</p>}
      </SharedProjectWorkspace>
    </SharedProjectCard>)}</div>
    {message && <p role="status">{message}</p>}
  </section>;
}

type Content = SharedProjectCopy;
function SnapshotContents({ stages, tasks }: Pick<Content, 'stages' | 'tasks'>) {
  const format = (stage: number | null) => tasks.filter(task => task.stage === stage);
  return <div className="gw-roadmap">{[...stages.map((name, i) => ({ name, index: i })), { name: 'Без этапа', index: null }].filter(group =>
    group.index !== null || format(null).length > 0).map(group => (
    <section className="gw-roadmap-stage" key={group.index ?? 'none'}>
      <span className="gw-stage-marker" aria-hidden="true">{group.index === null ? '·' : group.index + 1}</span>
      <div className="gw-stage-row"><strong className="gw-stage-title">{group.name}</strong></div>
      <ul className="gw-stage-tasks shared-project-stage-tasks">{format(group.index).map((task, i) => <li className={`gw-task${task.done ? ' gw-task-done' : ''}`} key={i}>
        <span className="gw-task-check" aria-label={task.done ? 'Выполнена' : 'Открыта'}>{task.done ? '✓' : ''}</span>
        <span className="gw-task-name"><strong>{task.name}</strong></span>
      </li>)}</ul>
    </section>
  ))}</div>;
}

