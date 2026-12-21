import type { GameState, GoalStage } from './game.ts';
import { stageAccess, stageMetrics } from './goalWorkspace.ts';

export function reportId(stage: GoalStage) {
  return 'stage-result-' + stage.id;
}

export type StageTarget = { goalId: string; stageId: string; automatic?: boolean };

export function resolveStage(state: GameState, target: StageTarget) {
  const goal = state.goals.find(g => g.id === target.goalId);
  const stage = goal?.stages?.find(s => s.id === target.stageId);
  if (!goal || !stage || stageAccess(state, goal, stage)) return;
  if (target.automatic) {
    const { tasks, complete } = stageMetrics(state, goal, stage);
    if (goal.paused || stage.status === 'paused' || (!complete && stage.completionMode !== 'manual') ||
      !tasks.some(q => q.done) || tasks.some(q => !q.done && !q.wontDo && !q.planning?.archivedAt)) return;
  }
  return { goal, stage };
}

// Изменение процента, удаление задачи и открытие сохранения не являются выполнением.
export function newlyFinishedStages(before: GameState, after: GameState) {
  if (before.quests === after.quests) return [];
  const previous = new Map(before.quests.map(task => [task.id, task]));
  const targets = new Map<string, StageTarget>();
  for (const q of after.quests) {
    if (!q.done || !q.goalId || !q.stageId) continue;
    const old = previous.get(q.id);
    if (!old || old.done || old.goalId !== q.goalId || old.stageId !== q.stageId) continue;
    const stage = before.goals.find(g => g.id === q.goalId)?.stages?.find(s => s.id === q.stageId);
    if (!stage || (stage.status === 'completed' && stage.completionMode === 'manual')) continue;
    const target = { goalId: q.goalId, stageId: q.stageId, automatic: true };
    if (resolveStage(after, target)) targets.set(JSON.stringify([q.goalId, q.stageId]), target);
  }
  return [...targets.values()];
}
