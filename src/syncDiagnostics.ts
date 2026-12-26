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

const statusLabel = (status: SaveStatus, online: boolean) => {
  if (status === 'conflict') return 'Конфликт версий';
  if (!online) return 'Устройство не в сети';
  switch (status) {
    case 'saved': return 'Обмен подтверждён';
    case 'pending': return 'Ожидает отправки';
    case 'saving': return 'Идёт отправка';
    case 'offline': return 'Не удалось обменяться с облаком';
    case 'error': return 'Не удалось загрузить данные из облака';
    default: return 'Подключение к аккаунту';
  }
};

function revisionLabel(value: number | undefined) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? `№${value}` : 'Неизвестна';
}

function successLabel(value: number | undefined, utc: boolean) {
  if (typeof value !== 'number' || value <= 0) return 'Не зафиксирован в этой вкладке';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Не зафиксирован в этой вкладке';
  return utc ? date.toISOString() : date.toLocaleString('ru-RU');
}

/** Только технические поля: без почты, задач, ID аккаунта, ошибок SDK и токенов. */
export function syncDiagnosticRows(input: SyncDiagnosticInput, utc = false): [string, string][] {
  const rows: [string, string][] = [
    ['Клиент', input.client === 'android' ? 'Android' : 'Сайт'],
    ['Сеть', input.online ? 'Устройство в сети' : 'Устройство не в сети'],
    ['Состояние обмена', statusLabel(input.status, input.online)],
    ['Известная ревизия', revisionLabel(input.revision)],
  ];
  if (input.status === 'conflict') rows.push(['Облачная ревизия при конфликте', revisionLabel(input.remoteRevision)]);
  rows.push(
    ['Ожидают отправки', typeof input.queued === 'number' && Number.isSafeInteger(input.queued) && input.queued >= 0 ? String(input.queued) : 'Не подсчитаны'],
    ['Последний успешный обмен', successLabel(input.lastSuccessfulAt, utc)],
    ['Локальный черновик', input.localSaved ? 'Нет предупреждения о записи' : 'Не удалось сохранить; скачайте копию перед закрытием'],
  );
  return rows;
}

export function syncDiagnosticReport(input: SyncDiagnosticInput) {
  return ['Play Your Life — диагностика синхронизации', ...syncDiagnosticRows(input, true).map(([field, value]) => `${field}: ${value}`)].join('\n');
}
