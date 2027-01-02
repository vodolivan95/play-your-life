import { deleteField, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import type { GameState, Quest } from './game.ts';
import { createSharedProjectNode, placeSharedTask, renameSharedProjectNode } from './sharedProjects.ts';
import type { SharedProjectNode } from './sharedProjects.ts';
import type { SharedTask } from './sharedTasks.ts';
import { sharedFields } from './sharedWorkspace.ts';

export type SharedTarget = {
  database: Firestore; spaceId: string; userId: string; project: SharedProjectNode;
  stages: SharedProjectNode[]; tasks: SharedTask[];
};

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export async function writeTask(target: Pick<SharedTarget, 'database' | 'userId' | 'spaceId'>, before: Quest | undefined, after: Quest | undefined) {
  const { database, userId, spaceId } = target;
  if (!before && !after) return;
  const fields = sharedFields.filter(key => after && !equal(before?.[key], after[key]));
  if (before && after && !fields.length) return;
  const ref = doc(database, 'sharedSpaces', spaceId, 'tasks', (before ?? after)!.id);
  await runTransaction(database, async tx => {
    const current = (await tx.get(ref)).data() as SharedTask | undefined;
    if (!!before !== !!current || current?.archived) throw new Error('Список задач изменился. Открой проект заново.');
    const patch: Record<string, unknown> = {};
    for (const key of fields) {
      if (before && current && !equal(current[key], before[key]) && !equal(current[key], after?.[key]))
        throw new Error('Это поле изменил второй участник. Проверь актуальные данные.');
      patch[key] = after?.[key] ?? deleteField();
    }
    const meta = { updatedBy: userId, updatedAt: serverTimestamp(), revision: (current?.revision ?? 0) + 1 };
    if (!current) tx.set(ref, { sphere:'together', archived:false, subtasks:[], ...patch, ...meta });
    else tx.update(ref, { ...patch, ...meta, archived: !after });
  });
}

export async function writeProject(target: SharedTarget, before: GameState, after: GameState) {
  const { database, spaceId, userId, project } = target;
  const old = before.goals[0];
  const next = after.goals.find(goal => goal.id === project.id);
  if (!next || next.sphere !== 'together') throw new Error('Общий проект должен остаться в совместной сфере.');
  if (old.stages?.some(s => !next.stages?.some(item => item.id === s.id)))
    throw new Error('Удаление общих этапов недоступно.');
  if (old.name !== next.name) await renameSharedProjectNode(database, spaceId, userId, project, next.name);
  for (const stage of next.stages ?? []) {
    const was = old.stages?.find(item => item.id === stage.id);
    if (!was) await createSharedProjectNode(database, spaceId, userId, stage.name, project.id, stage.id);
    else if (was.name !== stage.name) {
      const node = target.stages.find(item => item.id === stage.id);
      if (!node) throw new Error('Этап изменился.');
      await renameSharedProjectNode(database, spaceId, userId, node, stage.name, project.id);
    }
  }
  for (const task of after.quests) {
    const prev = before.quests.find(item => item.id === task.id);
    if (task.goalId !== project.id || task.sphere !== 'together')
      throw new Error('Выбери текущий общий проект.');
    await writeTask(target, prev, task);
    if (!prev || prev.stageId !== task.stageId) await placeSharedTask(database, spaceId, userId, task.id,
      { projectId: project.id, stageId: task.stageId ?? null });
  }
  for (const prev of before.quests) {
    if (!after.quests.some(task => task.id === prev.id)) await writeTask(target, prev, undefined);
  }
}
