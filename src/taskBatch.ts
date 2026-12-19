import type { GameState, Quest } from './game.ts';
import { updateTaskSettings, type TaskPatch } from './taskSettings.ts';

export const batchActions = {
  pin: 'Закрепить', unpin: 'Открепить', priority: 'Назначить приоритет',
  estimate: 'Указать оценку времени', week: 'Сдвинуть на неделю', clear: 'Убрать даты',
  mute: 'Выключить напоминания', auto: 'Вернуть автосигнал', review: 'На пересмотр', reviewed: 'Снять с пересмотра',
};
export type BatchAction = keyof typeof batchActions;

function patchFor(task: Quest, action: BatchAction, value: string): TaskPatch {
  switch (action) {
    case 'pin': case 'unpin': return { pinned: action === 'pin' };
    case 'priority': {
      if (!['low','normal','high','critical'].includes(value)) throw new Error('Проверь приоритет.');
      return { priority: value === 'critical' ? 'high' : value as Quest['priority'],
        planning: { ...task.planning, urgent: value === 'critical' } };
    }
    case 'estimate':
      if (!Number.isInteger(+value) || +value < 1 || +value > 43200) throw new Error('Оценка от 1 до 43 200 минут.');
      return { estimateMinutes: +value };
    case 'week': return { shiftDays: 7 };
    case 'clear': return { startsAt: null, dueAt: null };
    case 'mute': return { details: { ...task.details, reminders: [] } };
    case 'auto': {
      const details = { ...task.details };
      delete details.reminders;
      return { details };
    }
    case 'review': case 'reviewed': return { planning: { ...task.planning, needsReview: action === 'review' } };
  }
}

// A rejected patch aborts the whole operation before the caller publishes the new state.
export function applyBatch(state: GameState, owner: string, ids: string[], action: BatchAction, value: string) {
  return [...new Set(ids)].reduce((current,id) => {
    const task = current.quests.find(q => q.id === id);
    if (!task || (task.ownerId && task.ownerId !== owner) || task.done || task.wontDo || task.planning?.archivedAt)
      throw new Error('Список изменился. Проверь выбранные задачи.');
    if (action === 'week' && !task.startsAt && !task.dueAt) throw new Error('Для сдвига на неделю у каждой задачи должна быть дата.');
    return updateTaskSettings(current, id, patchFor(task,action,value));
  },state);
}
