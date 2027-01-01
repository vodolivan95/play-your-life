import { useState } from 'react';
import type { ReactNode } from 'react';
import type { SharedTask } from '../sharedTasks';
import Icon from './Icon';

type Stage = { id: string; name: string; settings?: ReactNode };
type Row = Pick<SharedTask, 'name' | 'done' | 'id'> & {
  stageId: string | null;
  details?: SharedTask;
  controls?: ReactNode;
};
type Props = {
  project: string;
  stages: Stage[];
  tasks: Row[];
  children?: ReactNode;
};

function TaskDetails({ task }: { task: SharedTask }) {
  const dates = [['Начало', task.startsAt], ['Окончание', task.dueAt], ['Крайний срок', task.deadlineAt], ['Выполнена', task.completedAt]];
  return <>
    {task.notes && <p className="shared-notes">{task.notes}</p>}
    {dates.map(([label, date]) => date && <p key={label}>{label} · {Number.isNaN(Date.parse(date)) || date.length <= 10 ? date : new Date(date).toLocaleString('ru-RU')}</p>)}
    {task.priority && <p>Приоритет · {{ low: 'Низкий', normal: 'Обычный', high: 'Высокий' }[task.priority]}</p>}
    {task.targetValue != null && <p>{task.currentValue ?? 0} из {task.targetValue} {task.unit}</p>}
    {!!task.subtasks?.length && <ul>{task.subtasks.map(step => <li key={step.id}>{step.done ? '✓' : '○'} {step.title}</li>)}</ul>}
  </>;
}

export default function SharedProjectWorkspace({ project, stages, tasks, children }: Props) {
  const [stageId, setStage] = useState<string>();
  const [taskId, setTask] = useState<string>();
  const [projectTab, setProjectTab] = useState('Обзор');
  const [stageTab, setStageTab] = useState('Обзор');
  const stage = stages.find(item => item.id === stageId);
  const task = tasks.find(item => item.id === taskId);
  const tab = stage ? stageTab : projectTab;
  const rows = stage ? tasks.filter(item => item.stageId === stage.id) : tasks;
  const done = rows.filter(item => item.done).length;
  const tabs = stage ? ['Обзор', 'Задачи', 'Статистика'] : ['Обзор', 'Этапы', 'Задачи', 'Статистика'];
  const groups = [...stages, { id: null, name: 'Без этапа' }];
  const taskList = (items: Row[]) => items.length ? <ul className="gw-stage-tasks shared-project-stage-tasks">
    {items.map(item => <li key={item.id} className={item.done ? 'gw-task gw-task-done' : 'gw-task'}>
      <span className="gw-task-check" aria-label={item.done ? 'Выполнена' : 'Открыта'}>{item.done ? '✓' : ''}</span>
      <button type="button" className="gw-task-name" onClick={() => setTask(item.id)}>
        <strong>{item.name}</strong>
      </button>
    </li>)}
  </ul> : <p className="gw-muted">Задач пока нет</p>;

  if (task) return <section className="shared-detail">
    <button className="text-button" type="button" onClick={() => setTask(undefined)}>← {stage ? 'К этапу' : 'К проекту'}</button>
    <p>{project} / {stages.find(item => item.id === task.stageId)?.name ?? 'Без этапа'}</p>
    <h2>{task.name}</h2>
    <strong>{task.done ? 'Выполнена' : 'Открыта'}</strong>
    {task.details && <TaskDetails task={task.details} />}
    {task.controls}
  </section>;

  return <>
    {stage && <button className="text-button" type="button" onClick={() => setStage(undefined)}>← К проекту</button>}
    <h2>{stage?.name ?? project}</h2>
    <nav className="gw-tabs" aria-label={stage ? 'Разделы этапа' : 'Разделы проекта'}>
      {tabs.map(name => <button key={name} type="button" aria-current={tab === name ? 'page' : undefined}
        className={tab === name ? 'selected' : ''} onClick={() => (stage ? setStageTab : setProjectTab)(name)}>{name}</button>)}
    </nav>
    {tab === 'Статистика' ? <section className="shared-detail">
      <h3>Выполнено {rows.length ? Math.round(done * 100 / rows.length) : 0}%</h3>
      <progress value={done} max={rows.length || 1} aria-label="Прогресс задач" />
      <p>Всего задач · {rows.length}</p><p>Выполнено · {done}</p><p>Осталось · {rows.length - done}</p>
    </section> : stage || tab === 'Задачи' ? <>
      {tab === 'Обзор' && <p>Выполнено {done} из {rows.length} задач</p>}
      {taskList(rows)}
      {tab === 'Обзор' && stage?.settings}
    </> : <>
      {!stages.length && !tasks.length && <p>В проекте пока нет этапов и задач.</p>}
      <div className="gw-roadmap">{groups.map((group, index) => {
        const items = tasks.filter(item => item.stageId === group.id);
        const id = group.id;
        if (id === null && !items.length) return null;
        return <section className="gw-roadmap-stage" key={id ?? 'none'}>
          <span className="gw-stage-marker" aria-hidden="true">{id === null ? '·' : index + 1}</span>
          <div className="gw-stage-row">{id === null ? <strong>Без этапа</strong> :
            <button type="button" className="gw-stage-title" onClick={() => { setStageTab('Обзор'); setStage(id); }}>
              <strong>{group.name}</strong> <Icon name="arrow" size={14} />
            </button>}</div>
          {tab === 'Обзор' || id === null ? taskList(items) : <p>Задач · {items.length}</p>}
        </section>;
      })}</div>
      {children}
    </>}
  </>;
}
