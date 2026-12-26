import type { SaveStatus } from './accountPersistence.ts';

export type SyncDiagnosticInput = {
  client: 'android' | 'web';
  online: boolean;
  status: SaveStatus;
  revision: number;
  remoteRevision?: number;
  queued?: number;
  lastSuccessfulAt?: number;
  localSaved: boolean;
};

const labels: Record<SaveStatus, string> = {
  conflict: 'Конфликт версий',
  loading: 'Подключение',
  pending: 'Ожидает отправки',
  saving: 'Идёт отправка',
  saved: 'Обмен подтверждён',
  offline: 'Не удалось обменяться с облаком',
  error: 'Ошибка загрузки из облака',
};

const revision = (n = 0) => Number.isSafeInteger(n) && n > 0 ? `№${n}` : 'Неизвестна';

/** Явный список технических полей; данные аккаунта в отчёт не передаются. */
export function syncDiagnosticReport(i: SyncDiagnosticInput) {
  const d = new Date(i.lastSuccessfulAt ?? 0);
  return `Клиент: ${i.client === 'android' ? 'Android' : 'Сайт'}
Сеть: ${i.online ? 'В сети' : 'Устройство не в сети'}
Состояние обмена: ${i.online || i.status === 'conflict' ? labels[i.status] : 'Устройство не в сети'}
Известная ревизия: ${revision(i.revision)}${i.status === 'conflict' ? '\nОблачная ревизия при конфликте: ' + revision(i.remoteRevision) : ''}
Ожидают отправки: ${Number.isSafeInteger(i.queued) ? i.queued : 'Не подсчитаны'}
Последний успешный обмен: ${d.getTime() > 0 ? d.toISOString() : 'Не зафиксирован'}
Локальный черновик: ${i.localSaved ? 'Без предупреждений' : 'Не удалось сохранить; скачайте копию'}`;
}
