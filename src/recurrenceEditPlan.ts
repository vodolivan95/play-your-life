import type { Quest } from './game.ts';

export type RecurrenceEditScope = 'occurrence' | 'future' | 'series';
export type SeriesTemplatePatch = Readonly<Partial<Pick<Quest, 'name' | 'notes' | 'priority' | 'repeat'>>>;
type SeriesZone = { kind: 'named'; timeZone: string } | { kind: 'legacy-local' };

export type RecurrenceEditPlan =
  | { kind: 'blocked'; reason: 'missing' | 'not-local-series' | 'completed' | 'ambiguous' | 'invalid-edit' }
  | {
    kind: 'occurrence' | 'future' | 'series';
    originalSeriesAnchorId: string;
    selectedOccurrenceId: string;
    templateAnchorId: string;
    occurrenceIds: readonly string[];
    patch: SeriesTemplatePatch;
  };

const blocked = (reason: Extract<RecurrenceEditPlan, { kind: 'blocked' }>['reason']): RecurrenceEditPlan =>
  ({ kind: 'blocked', reason });

/** Stage 1 emits instructions only. Never mutates GameState or rewires repeatParentId. */
export function planRecurrenceEdit(
  quests: readonly Quest[],
  ownerId: string,
  selectedId: string,
  scope: RecurrenceEditScope,
  patch: SeriesTemplatePatch,
): RecurrenceEditPlan {
  const allowed = new Set(scope === 'occurrence' ? ['name', 'notes', 'priority'] : ['name', 'notes', 'priority', 'repeat']);
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(key => !allowed.has(key)) ||
    (Object.hasOwn(patch, 'name') && (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.length > 100)) ||
    (Object.hasOwn(patch, 'notes') && (typeof patch.notes !== 'string' || patch.notes.length > 2000)) ||
    (Object.hasOwn(patch, 'priority') && !['low', 'normal', 'high'].includes(patch.priority ?? '')) ||
    (Object.hasOwn(patch, 'repeat') && !['daily', 'weekdays', 'weekly', 'monthly'].includes(patch.repeat ?? '')))
    return blocked('invalid-edit');

  const byId = new Map<string, Quest[]>();
  const children = new Map<string, Quest[]>();
  for (const task of quests) {
    byId.set(task.id, [...(byId.get(task.id) ?? []), task]);
    if (task.repeatParentId && task.ownerId === ownerId)
      children.set(task.repeatParentId, [...(children.get(task.repeatParentId) ?? []), task]);
  }
  const matches = byId.get(selectedId) ?? [];
  if (!matches.length || matches.every(task => task.ownerId !== ownerId)) return blocked('missing');
  if (matches.length !== 1) return blocked('ambiguous');
  const selected = matches[0];
  if (selected.done || selected.completedAt || selected.rewardClaimed || selected.rewardClaimedAt)
    return blocked('completed');
  const linked = (task: Quest) => task.tickTickTaskId || task.tickTickRepeatFlag || task.tickTickHistoryImported;
  if (!selected.repeat || linked(selected)) return blocked('not-local-series');

  let root = selected;
  const ancestry = new Set<string>([root.id]);
  while (root.repeatParentId) {
    const parents = byId.get(root.repeatParentId);
    if (parents?.length !== 1) return blocked('ambiguous');
    const [parent] = parents;
    if (parent.ownerId !== ownerId || linked(parent)) return blocked('not-local-series');
    if (ancestry.has(parent.id)) return blocked('ambiguous');
    ancestry.add(parent.id);
    root = parent;
  }

  const seen = new Set<string>();
  const occurrenceIds: string[] = [];
  let afterSelection = false;
  for (let task: Quest | undefined = root; task;) {
    if (seen.has(task.id) || byId.get(task.id)?.length !== 1) return blocked('ambiguous');
    if (linked(task)) return blocked('not-local-series');
    seen.add(task.id);
    if (task.id === selected.id) afterSelection = true;
    if ((!task.done && !task.completedAt && !task.rewardClaimed && !task.rewardClaimedAt) &&
      (scope === 'series' || (scope === 'future' && afterSelection) || task.id === selected.id))
      occurrenceIds.push(task.id);
    const next: Quest[] = children.get(task.id) ?? [];
    if (next.length > 1) return blocked('ambiguous');
    task = next[0];
  }
  return {
    kind: scope,
    originalSeriesAnchorId: root.id,
    selectedOccurrenceId: selected.id,
    templateAnchorId: scope === 'series' ? root.id : selected.id,
    occurrenceIds,
    patch: { ...patch },
  };
}

/** No stored-field migration; missing metadata explicitly preserves the old local-clock rule. */
export function recurrenceSeriesZone(timeZone?: string): SeriesZone {
  if (timeZone === undefined) return { kind: 'legacy-local' };
  // Numeric offsets are not named zones and cannot carry DST history.
  if (!/^[a-zA-Z][a-zA-Z0-9_+/-]*$/.test(timeZone)) throw new RangeError('Invalid named series time zone');
  const canonicalZone = new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
  return { kind: 'named', timeZone: canonicalZone };
}

/** Projection only, not a rule for converting a skipped or duplicated wall time back to an instant. */
export function recurrenceWallMinute(instant: Date, zone: SeriesZone) {
  if (zone.kind === 'legacy-local') {
    const date = [instant.getFullYear(), instant.getMonth() + 1, instant.getDate()];
    const time = [instant.getHours(), instant.getMinutes()];
    return { day: date.map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-'), time: time.map(part => String(part).padStart(2, '0')).join(':') };
  }
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone.timeZone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
