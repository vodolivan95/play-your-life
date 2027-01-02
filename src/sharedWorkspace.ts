import type { GameState, Goal, Quest } from './game.ts';
import { newAccountGame } from './accountGame.ts';
import type { SharedTask } from './sharedTasks.ts';
import type { SharedProjectNode } from './sharedProjects.ts';

export type ProjectRow = { id: string; name: string; done: boolean; stageId: string | null; details?: SharedTask };
export type ProjectData = { projectId: string; project: string; stages: Pick<SharedProjectNode, 'id' | 'name'>[]; tasks: ProjectRow[] };
export const sharedFields = ['name','done','completedAt','startsAt','dueAt','deadlineAt','priority','notes','subtasks','currentValue','targetValue','unit'] as const;

export function projectState(data: ProjectData, local?: GameState): GameState {
  const base = local ?? newAccountGame('Совместные задачи');
  const previous = base.goals.find(item => item.id === data.projectId);
  const goal: Goal = {
    created: new Date().toISOString(), reward: 0, rewarded: false, current: 0, target: 100, ...previous,
    id: data.projectId, name: data.project, sphere: 'together', progressMode: 'tasks',
    stages: data.stages.map(stage => ({
      ...previous?.stages?.find(item => item.id === stage.id), id: stage.id, name: stage.name,
    })),
  };
  const quests = data.tasks.map(({ id, name, done, stageId, details }): Quest => ({
    xp: 0, difficulty: 'Simple', sourceType: 'USER_CREATED',
    ...base.quests.find(item => item.id === id),
    id, name, done, sphere: 'together', goalId: goal.id, stageId: stageId ?? undefined,
    notes: details?.notes, startsAt: details?.startsAt, dueAt: details?.dueAt, deadlineAt: details?.deadlineAt,
    completedAt: details?.completedAt, priority: details?.priority, subtasks: details?.subtasks ?? [],
    currentValue: details?.currentValue, targetValue: details?.targetValue, unit: details?.unit,
  }));
  return { ...base, goals: [goal], quests };
}
