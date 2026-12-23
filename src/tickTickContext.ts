import { createContext } from 'react';
import type { CalendarLinkSnapshot } from './tasksCalendar';
import type { TickTickConnection } from './ticktick';
import type { IncomingChoice, IncomingTask } from './ticktickInbox';
export type TickTickManager = {
  connection: TickTickConnection | null;
  status: string;
  /** Последняя попытка обмена (sync) завершилась ошибкой — сам текст status не парсится, это отдельный флаг (0.76.0, раздел 6). */
  lastSyncError: boolean;
  lastAttempt?: string;
  busy: boolean;
  connected: boolean;
  offline: boolean;
  signedIn: boolean;
  dirty: boolean;
  restoreBlocked: boolean;
  projects: { id: string; name: string }[];
  configure: (url: string) => Promise<void>;
  update: (patch: Partial<TickTickConnection>) => void;
  refresh: (discardPending?: boolean) => Promise<void>;
  sync: (taskIds?: readonly string[]) => Promise<void>;
  disconnect: () => Promise<void>;
  save: () => Promise<void>;
  suggest: () => void;
  incoming: IncomingTask[];
  /** Датированные записи сопоставленных списков для календаря, включая даты за пределами inbox-окна. */
  calendarTasks: IncomingTask[];
  linkedCalendar: Map<string, CalendarLinkSnapshot>;
  inboxBusy: boolean;
  inboxError: string;
  loadIncoming: (calendar?: boolean) => Promise<boolean>;
  recoveryReport: string;
  recover: () => Promise<boolean>;
  refreshAll: () => Promise<void>;
  inboxNew: number;
  acceptIncoming: (remoteId: string, choice: IncomingChoice) => Promise<string>;
  dismissIncoming: (remoteId: string) => Promise<void>;
  /** Удаляет входящую задачу и в TickTick: в отличие от «Пропустить», она не вернётся во входящие. */
  deleteIncoming: (remoteId: string, projectId: string) => Promise<void>;
  /** Запрос к серверу подключения от имени текущего аккаунта. Токены TickTick браузеру не передаются. */
  request: <T>(path: string, method?: string, data?: unknown) => Promise<T>;
};
export const TickTickContext = createContext<TickTickManager | null>(null);
export type TickTickHabitsManager = import('./useTickTickHabits').TickTickHabitsApi;
export const TickTickHabitsContext = createContext<TickTickHabitsManager | null>(null);
