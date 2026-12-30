import { validBook } from './financeBook.ts';
import { validProjectMaterials } from './projectMaterials.ts';
import { validTaskPlanning, validPlanningSettings, validPlanningEvent, validActiveFocus, validDay } from './planningData.ts';
import { validPersonalState, validQuestExtension } from './questValidation.ts';
import { SPHERE_PROGRESSION_MODEL } from './sphereProgress.ts';
import { validCity, cityPrices, cityRooms } from './city.ts';
import { validRooms } from './roomEngine.ts';
import { shopItems, customRewardIdPattern, MAX_CUSTOM_REWARDS, MAX_CUSTOM_REWARD_PRICE } from './shop.ts';
import { validProjectImage } from './projectImage.ts';
import { validSkillTrees } from './skillTree.ts';
import { validMonthlyFocus } from './monthlyFocus.ts';
import { validKeySpheres } from './lifePlanMap.ts';
import { validReview, validMoodCheckins } from './keyResults.ts';
import { validImportance } from './monthReport.ts';
import { validWeeklyReview } from './weeklyReview.ts';
import { validWeekPlanOutcomes } from './weekPlan.ts';
import type { GameState, Quest } from './game.ts';
import { validDependencyGraph } from './taskDependencies.ts';
import {
  MAX_GOAL_CHECKPOINTS,
  GOAL_CHECKPOINT_TEXT_MAX,
  GOAL_WEEKLY_FOCUS_MAX,
  GOAL_FINAL_RESULT_MAX,
  STAGE_WHY_IMPORTANT_MAX,
  GOAL_WOOP_FIELD_MAX,
  MAX_GOAL_IF_THEN_RULES,
  GOAL_IF_THEN_TEXT_MAX,
  GOAL_WEEKLY_FOCUS_GOAL_TEXT_MAX,
  GOAL_WEEKLY_FOCUS_GOAL_TARGET_MAX,
} from './game.ts';
import { imageDocPattern, imageRefPattern, monthPattern } from './cloudSplit.ts';
import { validTaskLabels } from './taskLabels.ts';
import {
  defaultFinanceCategories,
  validFinanceCategories,
  validFinancePayments,
  validFinanceTransactions,
} from './finance.ts';

type SavedState = Omit<GameState, 'profile' | 'mainGoalId'> &
  Partial<Pick<GameState, 'profile' | 'mainGoalId'>>;
const sphereIds = [
  'health',
  'sport',
  'growth',
  'english',
  'finance',
  'together',
  'driving',
  'tasks',
  'hobby',
  'psychology',
  'family',
  'career',
];
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;
const text = (v: unknown) => typeof v === 'string';
const date = (v: unknown) =>
  text(v) && Number.isFinite(new Date(v as string).getTime());
const score = (v: unknown) =>
  number(v) && Number.isInteger(v) && (v as number) <= 9;
const optionalText = (v: unknown) =>
  v === undefined || (text(v) && (v as string).length <= 8000);
const optionalDate = (v: unknown) => v === undefined || date(v);
function list(v: unknown, check: (item: Record<string, unknown>) => boolean) {
  return (
    Array.isArray(v) &&
    v.every((item) => record(item) && check(item)) &&
    new Set(v.map((item) => item.id)).size === v.length
  );
}
/**
 * Чинит сохранения версий 0.34–0.36.1: одиночная задача, принятая из входящих TickTick,
 * помечалась «созданной игроком» без владельца и лайфкоинов, и всё сохранение отклонялось проверкой.
 * Такой задаче убираем пометку, остальные данные не трогаем. Меняет переданный объект.
 */
export function repairState(value: unknown): void {
  if (!record(value) || !Array.isArray(value.quests)) return;
  value.quests = value.quests.map((q: unknown) => {
    if (!record(q) || q.sourceType !== 'USER_CREATED') return q;
    if (typeof q.ownerId === 'string' && q.ownerId && Number.isInteger(q.rewardCoins)) return q;
    const rest = { ...q };
    delete rest.sourceType;
    return rest;
  });
}
export function validateState(value: unknown): asserts value is SavedState {
  const fail = () => {
    throw new Error(
      'Файл содержит повреждённые или неподдерживаемые данные PLAY YOUR LIFE. Текущая игра не изменена.',
    );
  };
  if (!record(value) || value.version !== 1) return fail();
  if (!validPersonalState(value)) return fail();
  if (value.planningSettings !== undefined && !validPlanningSettings(value.planningSettings)) return fail();
  if (value.focusSession !== undefined && !validActiveFocus(value.focusSession)) return fail();
  if (value.taskLabels !== undefined && !validTaskLabels(value.taskLabels)) return fail();
  const taskLabelIds = new Set(
    validTaskLabels(value.taskLabels) ? value.taskLabels.map((label) => label.id) : [],
  );
  if (value.financeCategories !== undefined && !validFinanceCategories(value.financeCategories))
    return fail();
  const financeCategoryIds = new Set([
    ...defaultFinanceCategories.map((c) => c.id),
    ...(validFinanceCategories(value.financeCategories) ? value.financeCategories.map((c) => c.id) : []),
  ]);
  if (
    value.financeTransactions !== undefined &&
    !validFinanceTransactions(value.financeTransactions, financeCategoryIds)
  )
    return fail();
  if (value.financeBook !== undefined && !validBook(value.financeBook)) return fail();
  if (value.financePayments !== undefined && !validFinancePayments(value.financePayments))
    return fail();
  if (value.rooms !== undefined && !validRooms(value.rooms)) return fail();
  if (value.cityPurchases !== undefined) {
    if (
      !list(
        value.cityPurchases,
        (p) =>
          text(p.id) &&
          !!p.id &&
          text(p.sphere) &&
          Object.hasOwn(cityRooms, p.sphere as string) &&
          Number.isInteger(p.slot) &&
          (p.slot as number) >= 0 &&
          (p.slot as number) <= 2 &&
          p.price === cityPrices[p.slot as number] &&
          date(p.date),
      )
    )
      return fail();
    const purchases = value.cityPurchases as Record<string, unknown>[];
    if (
      new Set(purchases.map((p) => String(p.sphere) + ':' + String(p.slot)))
        .size !== purchases.length
    )
      return fail();
  }
  if (
    value.sphereProgressionModel !== undefined &&
    value.sphereProgressionModel !== SPHERE_PROGRESSION_MODEL
  )
    return fail();
  if (value.city !== undefined && !validCity(value.city)) return fail();
  if (value.skillTrees !== undefined && !validSkillTrees(value.skillTrees))
    return fail();
  if (value.skillTreeResetVersion !== undefined && value.skillTreeResetVersion !== 1)
    return fail();
  if (value.practiceSessions !== undefined && (!list(value.practiceSessions, (p) => {
    if (!text(p.goalId) || !text(p.sourceTaskId) || !text(p.skillNodeId) ||
      !text(p.sphere) || !sphereIds.includes(p.sphere) || !text(p.taskName) ||
      !p.taskName.trim() || p.taskName.length > 200 || !date(p.createdAt) ||
      !optionalDate(p.completedAt) || !Array.isArray(p.subtasks) || p.subtasks.length > 50) return false;
    const steps = p.subtasks as unknown[];
    return steps.every((step) => record(step) && text(step.id) && !!step.id && step.id.length <= 80 &&
      text(step.title) && !!step.title.trim() && step.title.length <= 200 && typeof step.done === 'boolean') &&
      new Set(steps.map((step) => (step as Record<string, unknown>).id)).size === steps.length;
  }) || (value.practiceSessions as unknown[]).length > 500)) return fail();
  if (value.monthlyFocus !== undefined && !validMonthlyFocus(value.monthlyFocus))
    return fail();
  if (value.keySpheres !== undefined && !validKeySpheres(value.keySpheres))
    return fail();
  if (
    value.historyIndex !== undefined &&
    (!record(value.historyIndex) ||
      !Object.entries(value.historyIndex).every(
        ([month, signature]) =>
          monthPattern.test(month) &&
          typeof signature === 'string' &&
          /^\d{1,7}-[0-9a-f]{8}$/.test(signature),
      ))
  )
    return fail();
  if (
    value.imageRefs !== undefined &&
    (!record(value.imageRefs) ||
      !Object.entries(value.imageRefs).every(
        ([key, id]) =>
          imageRefPattern.test(key) &&
          typeof id === 'string' &&
          imageDocPattern.test(id) &&
          id.startsWith(key.slice(0, key.indexOf(':')) + '-' + key.slice(key.indexOf(':') + 1) + '-'),
      ))
  )
    return fail();
  if (value.shop !== undefined) {
    const shop = value.shop;
    if (!record(shop)) return fail();
    if (
      shop.customRewards !== undefined &&
      (!list(
        shop.customRewards,
        (r) =>
          text(r.id) &&
          customRewardIdPattern.test(r.id as string) &&
          text(r.name) &&
          !!(r.name as string).trim() &&
          (r.name as string).length <= 60 &&
          (r.description === undefined || (text(r.description) && (r.description as string).length <= 200)) &&
          Number.isSafeInteger(r.price) &&
          (r.price as number) >= 1 &&
          (r.price as number) <= MAX_CUSTOM_REWARD_PRICE &&
          validProjectImage(r.image) &&
          date(r.createdAt) &&
          (r.archived === undefined || typeof r.archived === 'boolean') &&
          (r.lux === undefined || typeof r.lux === 'boolean'),
      ) ||
        (shop.customRewards as Record<string, unknown>[]).filter((r) => !r.archived).length > MAX_CUSTOM_REWARDS)
    )
      return fail();
    const customIds = new Set(
      ((shop.customRewards ?? []) as Record<string, unknown>[]).map((r) => r.id),
    );
    if (
      !list(
        shop.purchases,
        (p) =>
          text(p.id) &&
          !!p.id &&
          (shopItems.some((i) => i.id === p.itemId) || customIds.has(p.itemId)) &&
          number(p.price) &&
          date(p.date) &&
          optionalDate(p.usedAt),
      )
    )
      return fail();
    if (
      shop.rewardTargetId !== undefined &&
      !shopItems.some(
        (i) => i.kind === 'reward' && i.id === shop.rewardTargetId,
      ) &&
      !customIds.has(shop.rewardTargetId)
    )
      return fail();
    const purchases = shop.purchases as Record<string, unknown>[];
    const frames = purchases.filter((p) =>
      shopItems.some((i) => i.id === p.itemId && i.kind === 'frame'),
    );
    if (
      new Set(frames.map((p) => p.itemId)).size !== frames.length ||
      (shop.equippedFrame !== undefined &&
        !frames.some((p) => p.itemId === shop.equippedFrame))
    )
      return fail();
  }
  if (
    ![value.xp, value.coins, value.completed].every(number) ||
    !Number.isInteger(value.completed)
  )
    return fail();
  if (
    !record(value.spheres) ||
    !sphereIds.every((id) => {
      const s = (value.spheres as Record<string, unknown>)[id];
      // Старое сохранение может не знать о сфере, добавленной позже (например, «Психология»,
      // версия 0.53.0): отсутствующий ключ допускается здесь и дополняется чистым состоянием
      // в migrateState(), иначе валидация отклоняла бы облачные сохранения всех игроков,
      // которые не заходили в игру после появления новой сферы.
      if (s === undefined) return true;
      return (
        record(s) &&
        number(s.xp) &&
        score(s.score) &&
        score(s.previousScore) &&
        score(s.highScore) &&
        (s.highScore as number) >= (s.score as number)
      );
    })
  )
    return fail();
  if (
    !list(
      value.quests,
      (q) =>
        validQuestExtension(q) &&
        validTaskPlanning(q.planning) &&
        text(q.id) &&
        !!q.id &&
        text(q.name) &&
        sphereIds.includes(q.sphere as string) &&
        number(q.xp) &&
        ['Micro', 'Simple', 'Medium', 'Hard', 'Very Hard'].includes(
          q.difficulty as string,
        ) &&
        (q.priority === undefined ||
          ['low', 'normal', 'high'].includes(q.priority as string)) &&
        typeof q.done === 'boolean' &&
        optionalDate(q.startsAt) &&
        optionalDate(q.dueAt) &&
        optionalDate(q.deadlineAt) &&
        optionalDate(q.completedAt) &&
        (q.estimateMinutes === undefined ||
          (number(q.estimateMinutes) &&
            (q.estimateMinutes as number) > 0 &&
            (q.estimateMinutes as number) <= 43200)) &&
        (q.goalId === undefined || text(q.goalId)) &&
        (q.stageId === undefined || text(q.stageId)) &&
        (q.required === undefined || typeof q.required === 'boolean') &&
        (q.weight === undefined ||
          (number(q.weight) &&
            Number(q.weight) > 0 &&
            Number(q.weight) <= 1000)) &&
        (q.notes === undefined || text(q.notes)) &&
        (q.labelId === undefined || taskLabelIds.has(String(q.labelId))) &&
        (q.pinned === undefined || typeof q.pinned === 'boolean') &&
        (q.wontDo === undefined || typeof q.wontDo === 'boolean'),
    )
  )
    return fail();
  if (!validDependencyGraph(value.quests as Quest[])) return fail();
  if (
    !list(
      value.goals,
      (g) =>
        validProjectMaterials(g.materials) &&
        (g.notesStarred === undefined || typeof g.notesStarred === 'boolean') &&
        text(g.id) &&
        !!g.id &&
        text(g.name) &&
        sphereIds.includes(g.sphere as string) &&
        validProjectImage(g.image) &&
        number(g.current) &&
        number(g.target) &&
        (g.target as number) > 0 &&
        number(g.reward) &&
        typeof g.rewarded === 'boolean' &&
        date(g.created) &&
        (g.projectReview === undefined || (record(g.projectReview) &&
          date(g.projectReview.completedAt) && text(g.projectReview.skillNodeId) && !!g.projectReview.skillNodeId &&
          text(g.projectReview.skillName) && !!g.projectReview.skillName.trim() && g.projectReview.skillName.length <= 40 &&
          ['continue', 'branch', 'new'].includes(g.projectReview.placement as string) &&
          [g.projectReview.whatWorked, g.projectReview.challenge, g.projectReview.takeaway].every(optionalText))) &&
        optionalDate(g.startsAt) &&
        optionalDate(g.dueAt) &&
        (g.description === undefined || text(g.description)) &&
        optionalText(g.motivation) &&
        optionalText(g.achievementTitle) &&
        (g.rarity === undefined ||
          ['common', 'rare', 'epic', 'legendary'].includes(String(g.rarity))) &&
        (g.manualProgress === undefined ||
          (record(g.manualProgress) &&
            number(g.manualProgress.current) &&
            number(g.manualProgress.target) &&
            (g.manualProgress.target as number) > 0)) &&
        (g.progressMode === undefined ||
          ['manual', 'tasks'].includes(g.progressMode as string)) &&
        (g.stages === undefined ||
          list(
            g.stages,
            (stage) =>
              text(stage.id) &&
              !!stage.id &&
              text(stage.name) &&
              optionalText(stage.description) &&
              optionalText(stage.notes) &&
              optionalText(stage.completionCondition) &&
              optionalText(stage.achievementTitle) &&
              optionalText(stage.prerequisiteId) &&
              (stage.rarity === undefined ||
                ['common', 'rare', 'epic', 'legendary'].includes(
                  String(stage.rarity),
                )) &&
              (stage.status === undefined ||
                ['active', 'planned', 'paused', 'locked', 'completed'].includes(
                  String(stage.status),
                )) &&
              (stage.completionMode === undefined ||
                ['tasks', 'manual'].includes(String(stage.completionMode))) &&
              optionalDate(stage.createdAt) &&
              optionalDate(stage.completedAt) &&
              optionalDate(stage.startsAt) &&
              optionalDate(stage.dueAt) &&
              (stage.whyImportant === undefined ||
                (text(stage.whyImportant) &&
                  (stage.whyImportant as string).length <=
                    STAGE_WHY_IMPORTANT_MAX)),
          )) &&
        (g.paused === undefined || typeof g.paused === 'boolean') &&
        (g.reviewOn == null || (typeof g.reviewOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.reviewOn))) &&
        (g.weeklyFocus === undefined ||
          (text(g.weeklyFocus) &&
            (g.weeklyFocus as string).length <= GOAL_WEEKLY_FOCUS_MAX)) &&
        (g.checkpoints === undefined ||
          (list(
            g.checkpoints,
            (c) =>
              text(c.id) &&
              !!c.id &&
              text(c.text) &&
              !!(c.text as string).trim() &&
              (c.text as string).length <= GOAL_CHECKPOINT_TEXT_MAX &&
              typeof c.done === 'boolean',
          ) &&
            (g.checkpoints as unknown[]).length <= MAX_GOAL_CHECKPOINTS)) &&
        (g.finalResult === undefined ||
          (text(g.finalResult) &&
            (g.finalResult as string).length <= GOAL_FINAL_RESULT_MAX)) &&
        (g.weeklyFocusGoal === undefined ||
          (record(g.weeklyFocusGoal) &&
            text(g.weeklyFocusGoal.text) &&
            !!(g.weeklyFocusGoal.text as string).trim() &&
            (g.weeklyFocusGoal.text as string).length <=
              GOAL_WEEKLY_FOCUS_GOAL_TEXT_MAX &&
            number(g.weeklyFocusGoal.target) &&
            (g.weeklyFocusGoal.target as number) > 0 &&
            (g.weeklyFocusGoal.target as number) <=
              GOAL_WEEKLY_FOCUS_GOAL_TARGET_MAX &&
            number(g.weeklyFocusGoal.done) &&
            (g.weeklyFocusGoal.done as number) >= 0 &&
            (g.weeklyFocusGoal.done as number) <=
              (g.weeklyFocusGoal.target as number))) &&
        (g.woop === undefined ||
          (record(g.woop) &&
            [g.woop.wish, g.woop.outcome, g.woop.obstacle, g.woop.plan].every(
              (v) =>
                v === undefined ||
                (text(v) && (v as string).length <= GOAL_WOOP_FIELD_MAX),
            ))) &&
        (g.ifThenRules === undefined ||
          (list(
            g.ifThenRules,
            (r) =>
              text(r.id) &&
              !!r.id &&
              text(r.ifText) &&
              !!(r.ifText as string).trim() &&
              (r.ifText as string).length <= GOAL_IF_THEN_TEXT_MAX &&
              text(r.thenText) &&
              !!(r.thenText as string).trim() &&
              (r.thenText as string).length <= GOAL_IF_THEN_TEXT_MAX,
          ) &&
            (g.ifThenRules as unknown[]).length <= MAX_GOAL_IF_THEN_RULES)),
    )
  )
    return fail();
  if (
    !list(
      value.events,
      (e) =>
        validPlanningEvent(e) &&
        (e.sourceId === undefined || text(e.sourceId)) &&
        optionalText(e.goalId) &&
        optionalText(e.stageId) &&
        (e.goalProgress === undefined ||
          (number(e.goalProgress) && Number(e.goalProgress) <= 100)) &&
        (e.stageProgress === undefined ||
          (number(e.stageProgress) && Number(e.stageProgress) <= 100)) &&
        text(e.id) &&
        !!e.id &&
        text(e.title) &&
        sphereIds.includes(e.sphere as string) &&
        number(e.xp) &&
        date(e.date),
    )
  )
    return fail();
  if (
    !Array.isArray(value.activeDates) ||
    !value.activeDates.every(date) ||
    !Array.isArray(value.streakClaims) ||
    !value.streakClaims.every(text)
  )
    return fail();
  if (
    value.profile !== undefined &&
    (!record(value.profile) ||
      !text(value.profile.name) ||
      (value.profile.sharedTaskSpaceId !== undefined &&
        (typeof value.profile.sharedTaskSpaceId !== 'string' || !/^shared_[^/]{1,160}$/.test(value.profile.sharedTaskSpaceId))) ||
      !(value.profile.name as string).trim() ||
      !['character', '🧑🏻‍🚀', '👩🏻‍🚀', '🦊', '🐼', '🦁', '🦉'].includes(
        value.profile.avatar as string,
      ) ||
      !validProjectImage(value.profile.photo) ||
      !['demo', 'personal'].includes(value.profile.mode as string) ||
      (value.profile.onboardingComplete !== undefined &&
        typeof value.profile.onboardingComplete !== 'boolean'))
  )
    return fail();
  if (
    value.monthlyTracking !== undefined &&
    (!record(value.monthlyTracking) ||
      !date(value.monthlyTracking.since) ||
      !record(value.monthlyTracking.scores) ||
      !sphereIds.every((id) => {
        const v = (value.monthlyTracking as { scores: Record<string, unknown> })
          .scores[id];
        // Как и у value.spheres выше: сфера, добавленная позже, может отсутствовать
        // в старом сохранении — это чинит migrateState().
        return v === undefined || score(v);
      }))
  )
    return fail();
  if (
    value.monthlyReflections !== undefined &&
    (!record(value.monthlyReflections) ||
      !Object.entries(value.monthlyReflections).every(
        ([key, r]) =>
          /^\d{4}-\d{2}$/.test(key) &&
          record(r) &&
          [r.highlights, r.challenges, r.lessons, r.nextMonth].every(text) &&
          (r.mood === null ||
            (number(r.mood) &&
              Number.isInteger(r.mood) &&
              (r.mood as number) >= 1 &&
              (r.mood as number) <= 5)) &&
          ['draft', 'completed'].includes(r.status as string) &&
          date(r.updatedAt) &&
          (r.review === undefined || validReview(r.review)),
      ))
  )
    return fail();
  if (!validMoodCheckins(value.moodCheckins)) return fail();
  if (!validImportance(value.sphereImportance)) return fail();
  if (value.weekPlanOutcomes !== undefined && !validWeekPlanOutcomes(value.weekPlanOutcomes)) return fail();
  if (
    value.weeklyReviews !== undefined &&
    (!record(value.weeklyReviews) ||
      !Object.entries(value.weeklyReviews).every(([key, r]) => validDay(key) && validWeeklyReview(r)))
  )
    return fail();
}
