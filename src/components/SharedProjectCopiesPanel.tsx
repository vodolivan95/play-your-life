import type { SharedProjectCopy } from '../sharedProjectCopyPayload';
import SharedProjectWorkspace from './SharedProjectWorkspace';
import { useEffect, useState } from 'react';
import SharedProjectCard from './SharedProjectCard';
import type { Firestore } from 'firebase/firestore';
import type { ImportInput } from '../sharedProjectImport';
import { previewAllSharedProjectCopies, activateSharedProjects, shareProjectsForEditing, subscribeSharedProjectCopies, withdrawSharedProjectCopy } from '../sharedProjectCopies';

export default function SharedProjectCopiesPanel({ database, spaceId, userId, source }: {
  database: Firestore; spaceId: string; userId: string; source: ImportInput;
}) {
  type Rows = Parameters<Parameters<typeof subscribeSharedProjectCopies>[2]>[0];
  const [openId, setOpenId] = useState('');
  const [rows, setRows] = useState<Rows>([]);
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawMessage, setWithdrawMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof previewAllSharedProjectCopies>>([]);
  const mine = rows.filter(row => row.createdBy === userId);
  const count = source.goals.filter(goal => goal.sphere === 'together').length;

  useEffect(() => subscribeSharedProjectCopies(database, spaceId, setRows,
    () => setMessage('Не получилось загрузить опубликованные проекты.')), [database, spaceId]);

  return <section aria-label="Проекты из совместной сферы">
    {(count > 0 || rows.length > 0) && <h3>Перенос в совместные проекты</h3>}
    {mine.length > 0 && <button type="button" className="primary-button" disabled={pending} onClick={async () => {
      if (!window.confirm('Сделать все мои опубликованные копии общими проектами? Оба участника смогут менять этапы и задачи. Отозвать доступ как у копии уже не получится. Личные оригиналы останутся отдельно.')) return;
      setPending(true);
      try {
        await activateSharedProjects(database, spaceId, userId, mine);
        setMessage('Открой «Совместные проекты». Изменения видны обоим участникам.');
      } catch { setMessage('Перенос не завершён. Проверь подключение и повтори перенос.'); }
      finally { setPending(false); }
    }}>Включить совместную работу для всех моих копий ({mine.length})</button>}
    {count > 0 && <p>Перенеси личные проекты этой сферы один раз. Дальше вносите изменения в «Совместных проектах». Личные оригиналы сохранятся отдельно.</p>}
    {count > 0 && <button type="button" className="secondary-button" disabled={pending} onClick={() => {
      try { setPreview(previewAllSharedProjectCopies(source, userId)); setMessage(''); }
      catch (error) { setPreview([]); setMessage(error instanceof Error ? error.message : 'Не удалось подготовить проекты.'); }
    }}>Перенести проекты этой сферы ({count})</button>}
    {preview.length > 0 && <div>
      <p>В общие проекты попадут названия проектов, этапов, задач и отметки выполнения. Оба участника смогут их изменять. Уже перенесённые проекты пропускаются. Отозвать доступ как у копии нельзя.</p>
      {preview.map(({ id, name, body }) => <details key={id}><summary>{name}</summary>
        <SnapshotContents {...JSON.parse(body) as Content} />
      </details>)}
      <button type="button" className="primary-button" disabled={pending} onClick={async () => {
        setPending(true);
        try {
          await shareProjectsForEditing(database, spaceId, userId, source, preview);
          setMessage('Проекты доступны обоим участникам в «Совместных проектах».');
          setPreview([]);
        } catch (error) {
          setMessage(error instanceof Error ? error.message : 'Не удалось открыть доступ. Повтори попытку.');
        } finally { setPending(false); }
      }}>Подтвердить доступ ({preview.length})</button>
    </div>}
    <div className="gl-list shared-project-cards">{rows.map(row => <SharedProjectCard key={row.id} name={row.name}
      done={row.tasks.filter(task => task.done).length} total={row.tasks.length} kind="copy" open={openId === row.id} onOpen={() => setOpenId(openId === row.id ? '' : row.id)}>
      <SharedProjectWorkspace project={row.name} projectId={'copy_' + row.id} spaceId={spaceId} userId={userId} onClose={() => setOpenId('')}
        stages={row.stages.map((name, i) => ({ id: String(i), name }))}
        tasks={row.tasks.map((task, i) => ({ ...task, id: String(i), stageId: task.stage === null ? null : String(task.stage) }))}>
      {row.createdBy === userId && <button type="button" className="secondary-button" disabled={pending} onClick={async () => {
        if (!window.confirm('Отозвать доступ к копии проекта? Исходный проект останется.')) return;
        setPending(true);
        setWithdrawError('');
        try { await withdrawSharedProjectCopy(database, spaceId, row.id); setMessage('Доступ к копии отозван.'); }
        catch (error) {
          setWithdrawError(row.id);
          setWithdrawMessage(error instanceof Error && error.message.startsWith('Перенос уже начат')
            ? error.message : 'Не удалось отозвать доступ. Повтори попытку.');
        }
        finally { setPending(false); }
      }}>Отозвать доступ</button>}
      {withdrawError === row.id && <p role="alert">{withdrawMessage}</p>}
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

