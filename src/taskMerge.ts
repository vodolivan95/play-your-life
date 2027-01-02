import type { Quest } from './game.ts';
import { canonical } from './stateFingerprint.ts';

const groups = {
  title: { fields: ['name'], independent: true },
  notes: { fields: ['notes'], independent: true },
  priority: { fields: ['priority'], independent: true },
  estimate: { fields: ['estimateMinutes'], independent: true },
  pin: { fields: ['pinned'], independent: true },
  // Планирование включает зависимости, стадии и историю сдвигов. Нельзя
  // отдельно подставить дату или этап без проверки остальной игры.
  planning: { fields: ['startsAt', 'dueAt', 'deadlineAt', 'repeat', 'repeatParentId',
    'sphere', 'goalId', 'stageId', 'required', 'weight', 'labelId', 'planning'], independent: false },
  completion: { fields: ['done', 'completedAt', 'subtasks', 'currentValue', 'targetValue', 'unit',
    'difficulty', 'xp', 'rewardCoins', 'virtualRewardId', 'rewardClaimed', 'rewardClaimedAt',
    'rewardLocked', 'wontDo'], independent: false },
  attachments: { fields: ['coverImage', 'details'], independent: false },
  identity: { fields: ['ownerId', 'sourceType', 'createdAt'], independent: false },
  ticktick: { fields: ['tickTickTaskId', 'tickTickListId', 'tickTickSharedAt', 'tickTickHistoryImported',
    'tickTickReopenAt', 'tickTickSync', 'tickTickRepeatFlag', 'distributionStatus', 'sphereAssigned'], independent: false },
  // updatedAt, version, syncStatus и lastSyncedAt — производные метки обмена,
  // не правки пользователя. Новые поля остаются облачными до явной классификации.
} as const satisfies Record<string, { fields: readonly (keyof Quest)[]; independent: boolean }>;

export type TaskEditGroup = keyof typeof groups;
export type TaskEditDecision = {
  group: TaskEditGroup;
  fields: readonly (keyof Quest)[];
  source: 'local' | 'cloud' | 'equal' | 'conflict';
  independent: boolean;
};

function matches(fields: readonly (keyof Quest)[], a: Quest, b: Quest) {
  return fields.every(field => a[field] === b[field] || canonical(a[field]) === canonical(b[field]));
}

/** Явное трёхстороннее сравнение одной карточки. Нет записи в облако. */
export function classifyTaskEdits(base: Quest, local: Quest, cloud: Quest): TaskEditDecision[] {
  if (base.id !== local.id || base.id !== cloud.id)
    throw new Error('Для сравнения нужна одна и та же задача.');
  const result: TaskEditDecision[] = [];
  // «Высокий» + «Срочно» отображается как отдельный критичный приоритет.
  const urgencyChanged = [local, cloud].some(q => Boolean(q.planning?.urgent) !== Boolean(base.planning?.urgent));
  for (const group of Object.keys(groups) as TaskEditGroup[]) {
    const { fields, independent } = groups[group];
    const localChanged = !matches(fields, base, local), cloudChanged = !matches(fields, base, cloud);
    if (!localChanged && !cloudChanged) continue;
    const source = !localChanged ? 'cloud' : !cloudChanged ? 'local' :
      matches(fields, local, cloud) ? 'equal' : 'conflict';
    result.push({ group, fields, source, independent: independent && !(group === 'priority' && urgencyChanged) });
  }
  return result;
}

/**
 * Черновой кандидат поверх облака, а не разрешённая к записи версия.
 * Применяет только односторонние независимые поля. Конфликтные/связанные
 * местные значения остаются в исходном черновике. Вызывающей стороне нужны
 * проверка состояния целиком, совместимость идентификации и CAS по ревизии.
 */
export function reviewIndependentTaskEdits(base: Quest, local: Quest, cloud: Quest) {
  const decisions = classifyTaskEdits(base, local, cloud);
  const candidate = structuredClone(cloud);
  const sameIdentity = !decisions.some(({ group }) => group === 'identity' || group === 'ticktick');
  if (sameIdentity) {
    for (const { source, fields, independent } of decisions) {
      if (source !== 'local' || !independent) continue;
      for (const field of fields) {
        const value = local[field];
        if (value === undefined) Reflect.deleteProperty(candidate, field);
        else Object.assign(candidate, { [field]: value });
      }
    }
  }
  return { candidate, decisions };
}
