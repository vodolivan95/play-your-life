import { showSystemNotification } from './systemNotify.ts';

const running = new Map<string, Promise<unknown>>();
const direct = new Map<string, Notification>();

// Показываем, отменяем и при необходимости снова показываем строго по очереди
// для одного тега. Иначе медленный showNotification может закончиться после close.
function queue<T>(tag: string, action: () => Promise<T>) {
  const operation = (running.get(tag) ?? Promise.resolve()).then(action, action);
  running.set(tag, operation);
  const cleanup = () => { if (running.get(tag) === operation) running.delete(tag); };
  void operation.then(cleanup, cleanup);
  return operation;
}

export function showTaskNotification(title: string, body: string, hash: string, tag: string) {
  return queue(tag, () => showSystemNotification(title, body, hash, tag, note => {
    direct.set(tag, note);
    note.addEventListener('close', () => { if (direct.get(tag) === note) direct.delete(tag); }, { once: true });
  }));
}

export function cancelTaskNotification(tag: string, isStillCurrent?: () => boolean) {
  return queue(tag, async () => {
    if (isStillCurrent?.()) return false;
    const note = direct.get(tag);
    direct.delete(tag);
    try { note?.close(); } catch { /* Уведомление могло исчезнуть само. */ }
    if (!('serviceWorker' in navigator)) return true;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const items = await registration?.getNotifications({ tag });
      if (isStillCurrent?.()) return false;
      for (const item of items ?? []) if (item.tag === tag) item.close();
    } catch { /* Браузер мог отозвать доступ к системным уведомлениям. */ }
    return true;
  });
}

/** Уже показанные через SW напоминания переживают закрытие вкладки. */
export async function reconcileTaskNotifications(owner: string, isCurrent: (key: string) => boolean) {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    for (const note of await registration?.getNotifications() ?? []) {
      if (!note.tag.startsWith(owner + '[')) continue;
      const key = note.tag.slice(owner.length);
      try {
        const parts = JSON.parse(key);
        if (!Array.isArray(parts) || parts.length !== 4 || !parts[0] || typeof parts[0] !== 'string' ||
          !parts.slice(1, 3).every(value => value === null || typeof value === 'string') ||
          typeof parts[3] !== 'number' || JSON.stringify(parts) !== key || isCurrent(key)) continue;
        void cancelTaskNotification(note.tag, () => isCurrent(key));
      } catch { /* Другой формат тега; не закрываем его. */ }
    }
  } catch { /* Системный список недоступен. */ }
}
