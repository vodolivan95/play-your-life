import { useState } from 'react';
import type { GameState, Goal } from '../game';
import { saveGoal, saveStage, saveTask } from '../planning';
import { parseDay } from '../tasksCalendar';
import { shiftDate } from '../taskSettings';
import ScreenDialog from './ScreenDialog';

export default function ProjectCopyDialog({ state, source, onClose, onSave }: {
  state: GameState;
  source: Goal;
  onClose: () => void;
  onSave: (state: GameState, id: string) => void;
}) {
  const stages = source.stages ?? [];
  const tasks = state.quests.filter(task => task.goalId === source.id && !task.planning?.archivedAt);
  const [name, setName] = useState(`${source.name.slice(0, 94)} копия`);
  const [start, setStart] = useState('');
  const [selectedStages, setSelectedStages] = useState(() => new Set(stages.map(stage => stage.id)));
  const [selectedTasks, setSelectedTasks] = useState(() => new Set(tasks.map(task => task.id)));
  const [error, setError] = useState('');
  const toggle = (current: Set<string>, id: string) => {
    const updated = new Set(current);
    if (updated.has(id)) updated.delete(id);
    else updated.add(id);
    return updated;
  };
  function create() {
    try {
      const base = source.startsAt ?? [...stages, ...tasks].flatMap(item => item.startsAt ?? item.dueAt ?? []).sort()[0];
      const shift = start && base ? Math.round((parseDay(start).getTime() - parseDay(base.slice(0, 10)).getTime()) / 86400000) : 0;
      const date = (value?: string) => start && value ? shiftDate(value, shift) : undefined;
      let next = saveGoal(state, {
        name, sphere: source.sphere, target: source.target, reward: source.reward,
        description: source.description, image: source.image, progressMode: source.progressMode,
        startsAt: start || undefined, dueAt: date(source.dueAt),
      });
      const id = next.goals.at(-1)!.id;
      const stageIds = new Map<string, string>();
      for (const stage of stages.filter(item => selectedStages.has(item.id))) {
        next = saveStage(next, id, {
          name: stage.name, description: stage.description, completionMode: stage.completionMode,
          completionCondition: stage.completionCondition, status: 'planned',
          whyImportant: stage.whyImportant, startsAt: date(stage.startsAt), dueAt: date(stage.dueAt),
        });
        stageIds.set(stage.id, next.goals.find(goal => goal.id === id)!.stages!.at(-1)!.id);
      }
      for (const stage of stages) {
        const stageId = stageIds.get(stage.id);
        const prerequisiteId = stageIds.get(stage.prerequisiteId ?? '');
        if (!stageId || !prerequisiteId) continue;
        const saved = next.goals.find(goal => goal.id === id)!.stages!.find(item => item.id === stageId)!;
        next = saveStage(next, id, { ...saved, prerequisiteId });
      }
      for (const task of tasks.filter(item => selectedTasks.has(item.id))) {
        next = saveTask(next, {
          name: task.name, sphere: source.sphere, difficulty: task.difficulty, goalId: id,
          stageId: stageIds.get(task.stageId ?? ''), notes: task.notes, estimateMinutes: task.estimateMinutes,
          startsAt: date(task.startsAt), dueAt: date(task.dueAt), priority: task.priority,
          targetValue: task.targetValue, unit: task.unit, weight: task.weight, required: task.required,
          subtasks: task.subtasks?.map(step => ({ id: crypto.randomUUID(), title: step.title, done: false })),
        });
      }
      onSave(next, id);
    } catch (failure) { setError((failure as Error).message); }
  }
  return <ScreenDialog label="Создать проект по образцу" className="quick-task-dialog" onClose={onClose}>
    <form className="panel quick-task-form monthly-focus-picker project-copy" onSubmit={event => { event.preventDefault(); create(); }}>
      <h2>Создать проект по образцу</h2>
      <label>Название <input value={name} onChange={event => setName(event.target.value)} maxLength={100} required /></label>
      <label>Новая дата начала <input type="date" value={start} onChange={event => setStart(event.target.value)} /></label>
      <small>Без даты начала задачи и этапы копируются без дат.</small>
      {stages.length > 0 && <fieldset><legend>Этапы</legend>{stages.map(stage => <label key={stage.id}>
        <input type="checkbox" checked={selectedStages.has(stage.id)} onChange={() => setSelectedStages(value => toggle(value, stage.id))} /> {stage.name}
      </label>)}</fieldset>}
      {tasks.length > 0 && <fieldset><legend>Задачи</legend>{tasks.map(task => <label key={task.id}>
        <input type="checkbox" checked={selectedTasks.has(task.id)} onChange={() => setSelectedTasks(value => toggle(value, task.id))} /> {task.name}
      </label>)}</fieldset>}
      {error && <p role="alert">{error}</p>}
      <div className="quick-task-actions"><button type="button" className="secondary-button" onClick={onClose}>Отмена</button><button type="submit" className="primary-button">Создать проект</button></div>
    </form>
  </ScreenDialog>;
}
