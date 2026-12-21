import type { GameState, Goal, GoalStage } from './game.ts';
import { goalProgressValue, stageAccess, stageMetrics } from './goalWorkspace.ts';
import { planningDay } from './planningData.ts';
import { focusRecords } from './focusCore.ts';
import { finishStage } from './planning.ts';
import { updateProjectMaterial } from './projectMaterials.ts';
import { reportId, resolveStage } from './stagePrompts.ts';
import type { StageTarget } from './stagePrompts.ts';

function count(days: number, one: string, few: string, many: string) {
  const n = Math.abs(days);
  const unit = n % 100 >= 11 && n % 100 <= 14 ? many :
    n % 10 === 1 ? one : [2, 3, 4].includes(n % 10) ? few : many;
  return n + ' ' + unit;
}

function dayCount(days: number) {
  return count(days, 'день', 'дня', 'дней');
}

// Сравнение календарных дат без сдвига из-за времени суток и перевода часов.
function day(value: string) {
  return Date.parse(planningDay(value)!) / 86400000;
}

export function stageSummary(state: GameState, goal: Goal, stage: GoalStage, now = new Date()) {
  const metrics = stageMetrics(state, goal, stage);
  const stages = goal.stages ?? [];
  const index = stages.indexOf(stage);
  const projected = { ...goal, stages: stages.map(s =>
    s.id === stage.id ? { ...s, status: 'completed' as const } : s) };
  const progress = goalProgressValue(state, projected);
  const open = stages.filter(s => s.id !== stage.id && !stageMetrics(state, goal, s).complete);
  const available = open.filter(s => s.status !== 'paused' && !stageAccess(state, projected, s));
  const next = available.find(s => stages.indexOf(s) > index) ?? available[0];
  const focus = focusRecords(state).filter(r => r.goalId === goal.id && r.stageId === stage.id);
  const end = day(stage.completedAt ?? now.toISOString());
  const start = stage.startsAt || stage.createdAt;
  const remaining = stage.dueAt ? day(stage.dueAt) - end : null;
  const xp = state.events.reduce((sum, e) =>
    e.kind === 'quest' && e.goalId === goal.id && e.stageId === stage.id ? sum + e.xp : sum, 0);
  return {
    ...metrics, index, stages, next, xp, completed: stages.length - open.length,
    progress: progress < 100 ? Math.min(99, Math.round(progress)) : 100, projectReady: progress >= 100,
    nextTasks: next ? count(stageMetrics(state, goal, next).total, 'задача', 'задачи', 'задач') : '',
    days: start && day(start) <= end ? dayCount(end - day(start) + 1) : '—',
    timing: remaining === null ? '' : remaining === 0 ? 'Точно в срок' :
      remaining > 0 ? 'На ' + dayCount(remaining) + ' раньше срока' : 'На ' + dayCount(remaining) + ' позже срока',
    late: remaining !== null && remaining < 0,
    planned: metrics.tasks.reduce((sum, task) => sum + (task.estimateMinutes ?? 0) * 60, 0),
    actual: focus.reduce((sum, record) => sum + record.seconds, 0),
    sessions: focus.filter(r => r.status === 'completed' && r.mode !== 'manual').length,
  };
}

// 7 символов обрамления, до 63 для импортированного этапа и 30 для уникальной части.
// Старые вложения тестовой версии используют UUID с дефисами.
export function stageFileId(stageId: string) {
  return 'stage-' + stageId + '-' + crypto.randomUUID().replaceAll('-', '').slice(0, 30);
}

export function belongsToStage(fileId: string, stageId: string) {
  const prefix = 'stage-' + stageId + '-';
  return fileId.startsWith(prefix) &&
    /^(?:[a-f0-9]{30}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(fileId.slice(prefix.length));
}

export type StageReport = { rating: number; cost: string; notes: string };

// Обычная заметка проекта. Доступна в материалах, переносится с облаком и резервной копией.

export function readReport(goal: Goal, stage: GoalStage): StageReport {
  const material = goal.materials?.find(m => m.id === reportId(stage));
  const entries = /^Оценка: (—|[1-5])(?: из 5)?\nЗатраты: (—|[\d.,]+)(?: ₽)?\n\n([\s\S]*)$/.exec(material?.text ?? '');
  return { rating: Number(entries?.[1]) || 0, cost: entries && entries[2] !== '—' ? entries[2] : '', notes: entries?.[3] ?? '' };
}

export function saveStageReport(state: GameState, target: StageTarget, report: StageReport) {
  const found = resolveStage(state, target);
  if (!found) throw new Error('Состояние этапа изменилось. Откройте его заново.');
  const { goal, stage } = found;
  const { rating, notes } = report;
  const cost = report.cost.trim().replace(/\s/g, '').replace(',', '.');
  if (cost && !/^\d{1,10}(?:\.\d{1,2})?$/.test(cost)) throw new Error('Укажите затраты в рублях с точностью до копеек.');
  if (!Number.isInteger(rating) || rating < 0 || rating > 5 || notes.length > 3000)
    throw new Error('Проверьте оценку и текст итогов.');
  const next = finishStage(state, goal.id, stage.id);
  const id = reportId(stage);
  const old = goal.materials?.find(m => m.id === id);
  if (!rating && !cost && !notes.trim() && !old) return next;
  const text = 'Оценка: ' + (rating ? rating + ' из 5' : '—') + '\nЗатраты: ' +
    (cost ? cost.replace('.', ',') + ' ₽' : '—') + '\n\n' + notes.trim();
  if (old?.text === text) return next;
  return updateProjectMaterial(next, goal.id, {
    id, kind: 'note', title: 'Итоги этапа «' + stage.name + '»', text,
    starred: old?.starred ?? false, updatedAt: new Date().toISOString(),
  });
}
