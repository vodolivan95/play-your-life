import type { SaveRow } from './accountPersistence.ts';
import type { Quest } from './game.ts';
import { canonical } from './stateFingerprint.ts';
import { validateState } from './stateValidation.ts';

export type TaskCloudInspection = {
  status: 'match' | 'different' | 'local-only' | 'cloud-only' | 'missing' |
    'not-ready' | 'superseded' | 'unavailable' | 'stale' | 'invalid';
};

export function compareConfirmedTask(
  visible: readonly Quest[],
  confirmed: SaveRow | null,
  minimumRevision: number,
  taskId: string,
): TaskCloudInspection {
  if (!confirmed) return { status: 'unavailable' };
  if (!Number.isSafeInteger(confirmed.revision) || confirmed.revision < 0)
    return { status: 'invalid' };
  if (confirmed.revision < minimumRevision) return { status: 'stale' };
  try {
    validateState(confirmed.state);
    const local = visible.filter(task => task.id === taskId);
    const cloud = confirmed.state.quests.filter(task => task.id === taskId);
    if (local.length > 1 || cloud.length > 1) return { status: 'invalid' };
    if (!local.length) return { status: cloud.length ? 'cloud-only' : 'missing' };
    if (!cloud.length) return { status: 'local-only' };
    return { status: canonical(local[0]) === canonical(cloud[0]) ? 'match' : 'different' };
  } catch {
    return { status: 'invalid' };
  }
}
