import type { SharedProjectImportPreview } from './sharedProjectImport.ts';

export const SHARED_COPY_STAGE_LIMIT = 12;
export const SHARED_COPY_TASK_LIMIT = 60;
export const SHARED_COPY_BODY_LIMIT = 12000;
export type SharedProjectCopy = {
  stages: string[];
  tasks: { name: string; stage: number | null; done: boolean }[];
};

const validName = (name: unknown): name is string =>
  typeof name === 'string' && !!name.trim() && name.length <= 120;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function encodeSharedProjectCopy(preview: SharedProjectImportPreview): string {
  const stageMap = new Map(preview.stages.map((stage, index) => [stage.sourceId, index]));
  const payload: SharedProjectCopy = {
    stages: preview.stages.map(stage => stage.name),
    tasks: preview.tasks.map(task => ({
      name: task.name,
      stage: task.sourceStageId === null ? null : stageMap.get(task.sourceStageId) ?? null,
      done: task.done,
    })),
  };
  const encoded = JSON.stringify(payload);
  if (!decodeSharedProjectCopy(encoded)) throw new Error('В копию можно включить до 12 этапов и 60 задач. Большой проект не опубликован.');
  return encoded;
}

export function decodeSharedProjectCopy(body: unknown): SharedProjectCopy | null {
  if (typeof body !== 'string' || body.length > SHARED_COPY_BODY_LIMIT) return null;
  try {
    const value: unknown = JSON.parse(body);
    if (!object(value) || Object.keys(value).length !== 2 ||
      !Array.isArray(value.stages) || value.stages.length > SHARED_COPY_STAGE_LIMIT || !value.stages.every(validName) ||
      !Array.isArray(value.tasks) || value.tasks.length > SHARED_COPY_TASK_LIMIT) return null;
    const stageCount = value.stages.length;
    if (!value.tasks.every(task => object(task) && Object.keys(task).length === 3 &&
      validName(task.name) && typeof task.done === 'boolean' &&
      (task.stage === null || (typeof task.stage === 'number' && Number.isInteger(task.stage) && task.stage >= 0 && task.stage < stageCount)))) return null;
    return value as SharedProjectCopy;
  } catch { return null; }
}

/** No personal identifier needs to be written in the shared snapshot document. */
export async function sharedProjectCopyId(sourceKey: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourceKey)));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
