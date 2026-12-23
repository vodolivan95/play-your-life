export function saveError(error: unknown, pending = true): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String(error.code)
      : '';
  if (error instanceof Error && (error.message.startsWith('Часть сохранения') ||
      error.message.startsWith('Файл содержит повреждённые') ||
      error.message.startsWith('Некорректная версия сохранения'))) return error.message;
  if (code.includes('unauthenticated')) return 'Firebase не подтвердил вход. Повторите загрузку.';
  if (code.includes('permission-denied'))
    return 'Firebase отклонил доступ. Проверьте опубликованные правила Firestore. Текущая игра не сбрасывается.';
  if (code.includes('resource-exhausted'))
    return !pending ? 'Достигнут лимит Firebase.' : 'Достигнут лимит Firebase. Изменения сохранены локально и ожидают отправки.';
  if (error instanceof Error && error.message.includes('слишком большое'))
    return error.message;
  if (code.includes('failed-precondition'))
    return 'Облачное хранилище пока недоступно. Проверьте настройку Firestore.';
  if (!pending) {
    const reason = /^[a-z-]{2,36}$/.test(code) ? code : 'load-failed';
    return `Не удалось загрузить игру из Firestore (${reason}). Данные не перезаписаны.`;
  }
  return 'Не удалось связаться с облаком. Локальные изменения ожидают отправки.';
}
