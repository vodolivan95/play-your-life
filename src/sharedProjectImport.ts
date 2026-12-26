import type { GameState } from './game.ts';

export type ImportInput = Pick<GameState, 'goals' | 'quests'>;
type StagePreview = { sourceId: string; name: string };
type TaskPreview = { sourceId: string; name: string; done: boolean; sourceStageId: string | null };
export type SharedProjectImportPreview = {
  sourceKey: string;
  sourceId: string;
  name: string;
  stages: StagePreview[];
  tasks: TaskPreview[];
};

const nameForPreview = (name: string) => {
  const clean = name.trim();
  return clean && clean.length <= 120 && ![...clean].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ? clean : null;
};

/** Injective within the Firestore document ID limit. Logical identifiers only, never titles. */
export function sharedProjectSourceKey(ownerId: string, projectId: string) {
  if (!ownerId || !projectId) return null;
  try {
    const key = 'import_' + encodeURIComponent(JSON.stringify([ownerId, projectId]));
    return key.length <= 1400 ? key : null;
  } catch { return null; }
}

/** Review-only projection. Does not pass GameState or any original record to the sharing layer. */
export function previewSharedProjectImport(
  state: ImportInput,
  ownerId: string,
  projectId: string,
): SharedProjectImportPreview | null {
  const matches = state.goals.filter(goal => goal.id === projectId);
  const sourceKey = sharedProjectSourceKey(ownerId, projectId);
  if (!sourceKey || matches.length !== 1 || matches[0].sphere !== 'together') return null;
  const goal = matches[0];
  const name = nameForPreview(goal.name);
  if (!name) return null;
  const stages: StagePreview[] = [];
  const stageIds = new Set<string>();
  for (const stage of goal.stages ?? []) {
    const title = nameForPreview(stage.name);
    if (!stage.id || stageIds.has(stage.id) || !title) return null;
    stageIds.add(stage.id);
    stages.push({ sourceId: stage.id, name: title });
  }
  const taskIds = new Set<string>();
  const tasks: TaskPreview[] = [];
  for (const task of state.quests) {
    if (task.goalId !== goal.id || task.sphere !== 'together' ||
      (task.ownerId && task.ownerId !== ownerId) || task.planning?.archivedAt) continue;
    const title = nameForPreview(task.name);
    if (!task.id || taskIds.has(task.id) || !title) return null;
    taskIds.add(task.id);
    tasks.push({
      sourceId: task.id, name: title, done: task.done,
      sourceStageId: task.stageId && stageIds.has(task.stageId) ? task.stageId : null,
    });
  }
  return { sourceKey, sourceId: goal.id, name, stages, tasks };
}
