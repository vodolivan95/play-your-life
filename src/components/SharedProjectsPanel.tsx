import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { SharedTask } from '../sharedTasks';
import {
  createSharedProjectNode, placeSharedTask, renameSharedProjectNode,
  subscribeSharedPlacements, subscribeSharedProjects, subscribeSharedStages,
} from '../sharedProjects';
import type { SharedProjectNode, SharedTaskPlacement } from '../sharedProjects';

type Props = { database: Firestore; spaceId: string; userId: string; tasks: SharedTask[] };

function Alert({ message }: { message: string }) {
  return message ? <p role="status">{message}</p> : null;
}

function NodeEditor({ node, label, save, busy }: {
  node?: SharedProjectNode; label: string; save: (name: string) => Promise<boolean>; busy: boolean;
}) {
  const [name, setName] = useState(node?.name ?? '');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    if (await save(name) && !node) setName('');
  };
  return <form onSubmit={submit}>
    <label>{label} <input value={name} onChange={event => setName(event.target.value)} maxLength={120} required /></label>{' '}
    <button type="submit" className="secondary-button" disabled={busy || !name.trim() || name.trim() === node?.name}>
      {node ? 'Сохранить название' : 'Добавить'}
    </button>
  </form>;
}

export default function SharedProjectsPanel({ database, spaceId, userId, tasks }: Props) {
  const [projects, setProjects] = useState<SharedProjectNode[]>([]);
  const [relations, setRelations] = useState<SharedTaskPlacement[]>([]);
  const [selectedId, select] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const project = projects.find(item => item.id === selectedId) ?? projects[0];
  const active = tasks.filter(task => !task.archived);

  useEffect(() => {
    const fail = () => setMessage('Совместные проекты сейчас недоступны. Проверь подключение.');
    const stopProjects = subscribeSharedProjects(database, spaceId, setProjects, fail);
    const stopRelations = subscribeSharedPlacements(database, spaceId, setRelations, fail);
    return () => { stopProjects(); stopRelations(); };
  }, [database, spaceId]);

  const run = async (write: () => Promise<unknown>) => {
    setBusy(true);
    setMessage('');
    try { await write(); return true; }
    catch (error) {
      setMessage(error instanceof Error ? error.message : 'Изменение не сохранено.');
      return false;
    } finally { setBusy(false); }
  };
  return <details>
    <summary>Совместные проекты</summary>
    <p>Проекты видны только двум участникам этой сферы. Личные проекты сюда не попадают.</p>
    <NodeEditor label="Название нового общего проекта" busy={busy} save={name => run(async () => {
      select(await createSharedProjectNode(database, spaceId, userId, name));
    })} />
    {project && <>
      <label>Совместный проект <select value={project.id} onChange={event => select(event.target.value)}>
        {projects.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <NodeEditor key={project.id + ':' + project.revision} node={project} label="Название проекта" busy={busy}
        save={name => run(() => renameSharedProjectNode(database, spaceId, userId, project, name))} />
      <ProjectStages key={project.id} {...{ database, spaceId, userId, project, relations, busy, run }} tasks={active} />
    </>}
    <Alert message={message} />
  </details>;
}

function ProjectStages({ database, spaceId, userId, tasks, project, relations, busy, run }: Props & {
  project: SharedProjectNode;
  relations: SharedTaskPlacement[];
  busy: boolean;
  run: (write: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [stages, setStages] = useState<SharedProjectNode[]>([]);
  const [error, setError] = useState('');
  const [taskId, setTaskId] = useState('');
  const [stageId, setStageId] = useState('');
  useEffect(() => subscribeSharedStages(database, spaceId, project.id, setStages,
    () => setError('Не удалось получить этапы проекта.')), [database, spaceId, project.id]);
  const assignment = new Map(relations.map(row => [row.taskId, row]));
  const assigned = tasks.filter(task => assignment.get(task.id)?.projectId === project.id);
  const unassigned = tasks.filter(task => !assignment.has(task.id));
  const move = (id: string, stage: string | null) =>
    run(() => placeSharedTask(database, spaceId, userId, id, { projectId: project.id, stageId: stage }));
  return <div>
    <h3>Этапы и задачи проекта</h3>
    <NodeEditor label="Название нового этапа" busy={busy}
      save={name => run(() => createSharedProjectNode(database, spaceId, userId, name, project.id))} />
    {stages.map(stage => <NodeEditor key={stage.id + ':' + stage.revision} label={'Название этапа «' + stage.name + '»'}
      node={stage} busy={busy} save={name => run(() => renameSharedProjectNode(database, spaceId, userId, stage, name, project.id))} />)}
    {assigned.length ? <ul>{assigned.map(task => <li key={task.id}>
      <span>{task.done ? '✓ ' : ''}{task.name}</span>{' '}
      <label>Этап <select aria-label={'Этап задачи «' + task.name + '»'} value={assignment.get(task.id)?.stageId ?? ''} disabled={busy}
        onChange={event => void move(task.id, event.target.value || null)}>
        <option value="">Без этапа</option>
        {stages.map(stage => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
      </select></label>{' '}
      <button type="button" className="text-button" disabled={busy}
        onClick={() => void run(() => placeSharedTask(database, spaceId, userId, task.id, null))}>Убрать из проекта</button>
    </li>)}</ul> : <p>Задач в этом проекте пока нет.</p>}
    {!!unassigned.length && <form onSubmit={event => {
      event.preventDefault();
      if (!unassigned.some(task => task.id === taskId) || busy) return;
      void move(taskId, stageId || null).then(saved => { if (saved) setTaskId(''); });
    }}>
      <label>Добавить общую задачу <select value={taskId} onChange={event => setTaskId(event.target.value)}>
        <option value="">Выбери задачу</option>
        {unassigned.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
      </select></label>{' '}
      <label>Этап <select value={stageId} onChange={event => setStageId(event.target.value)}>
        <option value="">Без этапа</option>
        {stages.map(stage => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
      </select></label>{' '}
      <button type="submit" className="secondary-button" disabled={!taskId || busy}>Добавить в проект</button>
    </form>}
    <Alert message={error} />
  </div>;
}
