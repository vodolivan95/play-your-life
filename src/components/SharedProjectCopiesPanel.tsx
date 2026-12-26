import { useEffect, useState } from 'react';
import type { Firestore } from 'firebase/firestore';
import { previewSharedProjectImport } from '../sharedProjectImport';
import type { ImportInput } from '../sharedProjectImport';
import type { SharedProjectCopy } from '../sharedProjectCopyPayload';
import { encodeSharedProjectCopy } from '../sharedProjectCopyPayload';
import { publishSharedProjectCopy, subscribeSharedProjectCopies, withdrawSharedProjectCopy } from '../sharedProjectCopies';

export default function SharedProjectCopiesPanel({ database, spaceId, userId, source }: {
  database: Firestore; spaceId: string; userId: string; source: ImportInput;
}) {
  type Rows = Parameters<Parameters<typeof subscribeSharedProjectCopies>[2]>[0];
  const [rows, setRows] = useState<Rows>([]);
  const [chosen, setChosen] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<{ id: string; name: string; body: string }>();
  const eligible = source.goals.filter(goal => goal.sphere === 'together');
  const current = chosen ? previewSharedProjectImport(source, userId, chosen) : null;

  useEffect(() => subscribeSharedProjectCopies(database, spaceId, setRows,
    () => setMessage('Не получилось загрузить опубликованные проекты.')), [database, spaceId]);

  return <section aria-label="Проекты из совместной сферы">
    <h3>Проекты из совместной сферы</h3>
    <p>Партнёр увидит опубликованную копию. Правки исходного проекта и перенос в другую сферу не меняют копию: доступ можно отозвать здесь.</p>
    {eligible.length > 0 && <label>Проект <select value={chosen} disabled={pending} onChange={event => {
      setChosen(event.target.value); setPreview(undefined); setMessage('');
    }}>
      <option value="">Выбери проект</option>
      {eligible.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
    </select></label>}{' '}
    {current && <button type="button" className="secondary-button" disabled={pending} onClick={() => {
      try { setPreview({ id: current.sourceId, name: current.name, body: encodeSharedProjectCopy(current) }); setMessage(''); }
      catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось подготовить копию.'); }
    }}>Предварительный просмотр</button>}
    {preview && <PublicationPreview name={preview.name} body={preview.body} disabled={pending} publish={async () => {
      setPending(true);
      try {
        const result = await publishSharedProjectCopy(database, spaceId, userId, source, preview.id, preview.name, preview.body);
        setMessage(result === 'published' ? 'Партнёр может открыть проект.' : 'Копия уже опубликована. Она не была перезаписана.');
        setPreview(undefined);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Копия не опубликована. Повтори попытку.');
      } finally { setPending(false); }
    }} />}
    {rows.map(row => <details key={row.id}><summary>{row.name} · общая копия</summary>
      <SnapshotContents stages={row.stages} tasks={row.tasks} />
      {row.createdBy === userId && <button type="button" className="secondary-button" disabled={pending} onClick={async () => {
        if (!window.confirm('Отозвать доступ к копии проекта? Исходный проект останется.')) return;
        setPending(true);
        try { await withdrawSharedProjectCopy(database, spaceId, row.id); setMessage('Доступ к копии отозван.'); }
        catch { setMessage('Не удалось отозвать доступ. Повтори попытку.'); }
        finally { setPending(false); }
      }}>Отозвать доступ</button>}
    </details>)}
    {message && <p role="status">{message}</p>}
  </section>;
}

type Content = SharedProjectCopy;
function SnapshotContents({ stages, tasks }: Pick<Content, 'stages' | 'tasks'>) {
  const format = (stage: number | null) => tasks.filter(task => task.stage === stage);
  return <>{[...stages.map((name, i) => ({ name, index: i })), { name: 'Без этапа', index: null }].map(group => (
    <div key={group.index ?? 'none'}><strong>{group.name}</strong>
      <ul>{format(group.index).map((task, i) => <li key={i}>{task.done ? '✓ ' : ''}{task.name}</li>)}</ul>
    </div>
  ))}</>;
}

function PublicationPreview({ name, body, publish, disabled }: { name: string; body: string; publish: () => Promise<void>; disabled: boolean }) {
  // Produced synchronously by the bounded encoder; no untrusted network payload here.
  const snapshot = JSON.parse(body) as Content;
  return <div><h4>{name}</h4>
    <p>Партнёр увидит названия проекта и этапов, названия задач и отметки выполнения. Исходные данные не изменятся.</p>
    <SnapshotContents stages={snapshot.stages} tasks={snapshot.tasks} />
    <button type="button" className="primary-button" disabled={disabled} onClick={() => void publish()}>
      {disabled ? 'Публикуется…' : 'Опубликовать копию для партнёра'}
    </button>
  </div>;
}
