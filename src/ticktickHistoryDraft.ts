import type { GameState, Quest } from './game.ts';
import { BACKFILL_PREFIX, defaultTaskCoins } from './coinBackfill.ts';
import { canonical } from './stateFingerprint.ts';

const validDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const isLegacyHistory = (q: Quest) => q.sourceType === 'USER_CREATED' && q.done && q.rewardClaimed === true &&
  q.rewardLocked === true && q.rewardCoins === 0 && typeof q.tickTickTaskId === 'string' &&
  !q.rewardClaimedAt && validDate(q.completedAt) && !q.virtualRewardId;

/**
 * 0.99.16–17 saved locally restored history without rewardClaimedAt. Coin backfill could
 * treat these historical tasks as unpaid. Recover only the invalid draft against its
 * confirmed cloud base; never remove a genuine previously saved reward or unrelated edit.
 */
export function repairTickTickHistoryDraft(value: unknown, base: GameState): unknown {
  if (!value || typeof value !== 'object' || !Array.isArray((value as GameState).quests)) return value;
  const state = value as GameState;
  const baseIds = new Set(base.quests.map(q => q.id));
  const history = state.quests.filter(q => !baseIds.has(q.id) && isLegacyHistory(q));
  if (!history.length) return value;
  const historyIds = new Set(history.map(q => q.id));
  const synthetic = state.quests.filter(q => q.id.startsWith(BACKFILL_PREFIX) && !baseIds.has(q.id));
  let next = state;
  if (synthetic.length) {
    // All newly produced backfill rewards must be attributable exclusively to those
    // history records, with complete local receipts and an unchanged cloud baseline.
    const expected = history.reduce((sum, q) => sum + defaultTaskCoins(q.xp), 0);
    const ids = new Set(synthetic.map(q => q.id));
    const coins = synthetic.reduce((sum, q) => sum + (q.rewardCoins ?? 0), 0);
    const xp = synthetic.reduce((sum, q) => sum + q.xp, 0);
    if (base.quests.some(q => q.id.startsWith(BACKFILL_PREFIX)) || coins !== expected ||
      state.coins !== base.coins + coins || state.xp !== base.xp + xp ||
      state.completed !== base.completed + synthetic.length ||
      canonical(state.streakClaims) !== canonical(base.streakClaims) ||
      !synthetic.every(q => q.sourceType === 'USER_CREATED' && q.sphere === 'tasks' &&
        q.difficulty === 'Micro' && q.done && q.rewardClaimed && q.rewardLocked &&
        q.notes === `Начислено за ${history.length} закрытых задач, у которых не было награды.`))
      return value;
    const receipts = state.coinTransactions ?? [];
    const syntheticReceipts = receipts.filter(t => ids.has(t.sourceId));
    if (syntheticReceipts.length !== synthetic.length ||
      !synthetic.every(q => syntheticReceipts.some(t => t.transactionId === `quest:${q.id}` &&
        t.type === 'QUEST_REWARD' && t.amount === q.rewardCoins)) ||
      canonical(receipts.filter(t => !ids.has(t.sourceId))) !== canonical(base.coinTransactions ?? []))
      return value;
    const events = state.events.filter(e => !e.sourceId || !ids.has(e.sourceId));
    const added = state.events.filter(e => e.sourceId && ids.has(e.sourceId));
    if (added.length !== synthetic.length || !synthetic.every(q => added.some(e =>
      e.sourceId === q.id && e.kind === 'quest' && e.xp === q.xp)) ||
      canonical(events) !== canonical(base.events)) return value;
    if (!Object.keys(base.spheres).every(key => {
      const current = state.spheres[key];
      const previous = base.spheres[key];
      return current && previous && current.xp === previous.xp + (key === 'tasks' ? xp : 0);
    })) return value;
    next = {
      ...state, coins: base.coins, xp: base.xp, completed: base.completed,
      spheres: { ...state.spheres, tasks: { ...state.spheres.tasks, xp: base.spheres.tasks.xp } },
      activeDates: base.activeDates, events, coinTransactions: receipts.filter(t => !ids.has(t.sourceId)),
      quests: state.quests.filter(q => !ids.has(q.id)),
    };
  }
  return {
    ...next,
    quests: next.quests.map(q => historyIds.has(q.id) ? {
      ...q, tickTickHistoryImported: true,
      rewardClaimedAt: new Date(q.completedAt!).toISOString(),
      createdAt: validDate(q.createdAt) ? new Date(q.createdAt!).toISOString() : new Date(q.completedAt!).toISOString(),
    } : q),
  };
}
