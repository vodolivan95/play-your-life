import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useDeviceSetting } from './components/useDeviceSetting';
import { acknowledgeOutbox, appendSyncOperation, enqueueOutbox, failOutbox, isSyncHistory } from './syncHistory';
import type { GameState } from './game';
import type { HeldRemovals, RemoteTask, SyncOptions } from './ticktick';
import { applyTickTickResult, bridgeRequest, connectionStorageKey, describeHeldRemovals, isNotFound, newConnection, hasTickTickTargets, matchSphereLists, removeTickTickTaskLink, summarizeHeldRemovals, syncTickTick } from './ticktick';
import type { TickTickConnection } from './ticktick';
import { emptyTickTickSettings, validateTickTickSettings } from './ticktickSettings';
import type { TickTickSettings } from './ticktickSettings';
import { confirmTickTickSettings } from './ticktickSettingsConfirm.ts';
import type { TickTickManager } from './tickTickContext';
import { acceptIncomingTask, dismissIncomingTask, incomingDefaults, findTickTickCalendarTasks, importIncomingTasks, mappedProjectIds, mergeCalendarTasksAfterRefresh } from './ticktickInbox';
import type { IncomingChoice, IncomingTask } from './ticktickInbox';
import type { CalendarLinkSnapshot } from './tasksCalendar';
import { isTickTickAutoSyncDue, TICKTICK_AUTO_SYNC_INTERVAL_MS } from './ticktickScheduler';

function readConnection(storageKey: string): TickTickConnection | null {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (data && typeof data.url === 'string' && /^[a-f0-9]{64}$/.test(data.key) && data.links && Array.isArray(data.dismissed)) {
      newConnection(data.url); // Validate stored origins before forwarding any credential.
      // The first account release did not store the activation flag. Its saved revision
      // or mappings prove prior setup even when no task has been linked yet.
      if (data.auth === 'firebase' && data.activated === undefined) {
        data.activated = Boolean(data.revision > 0 || Object.values(data.sphereLists ?? {}).some(Boolean) || Object.keys(data.links).length || data.lastSync);
      }
      return data;
    }
  } catch { /* Invalid or unavailable storage never grants access. */ }
  return null;
}
type PendingSettings = 'links' | 'manual' | null;
function readPendingSettings(storageKey: string): PendingSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null')?.localPendingSettings;
    return value === 'links' || value === 'manual' ? value : null;
  } catch { return null; }
}
function settings(c: TickTickConnection): TickTickSettings {
  return { sphereLists: c.sphereLists ?? {}, auto: c.auto, deleteRemote: false, links: c.links, dismissed: c.dismissed, lastSync: c.lastSync, revision: c.revision ?? 0 };
}
function wasActivated(c: TickTickConnection | null) {
  return Boolean(c && (c.activated || c.auth !== 'firebase' || Object.keys(c.links).length));
}
function readCache<T>(key: string): T[] {
  try { const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
type Project = { id: string; name: string; kind?: string };
const offlineStatus = 'Нет сети. Изменения задач сохранены в игре; обмен продолжится после подключения.';

function useEnabledTickTick(state: GameState, onChange: Dispatch<SetStateAction<GameState>>, userId?: string, getToken?: () => Promise<string>): TickTickManager {
  const storageKey = userId ? `${connectionStorageKey}:${userId}` : connectionStorageKey;
  const serverUrl = import.meta.env.VITE_TICKTICK_BRIDGE_URL?.trim() ?? '';
  const signedIn = Boolean(userId && getToken);
  const [connection, setConnection] = useState<TickTickConnection | null>(() => {
    const stored = readConnection(storageKey);
    if (stored) return stored;
    if (signedIn && serverUrl) {
      try { return { ...newConnection(serverUrl), ...emptyTickTickSettings(), auth: 'firebase', activated: false }; }
      catch { /* An invalid deployment setting is shown as unconfigured. */ }
    }
    return null;
  });
  const [status, setStatus] = useState('');
  const [syncHistory, setHistory] = useDeviceSetting(`${storageKey}:history`, {}, isSyncHistory);
  const syncHistoryRef = useRef(syncHistory);
  useEffect(() => { syncHistoryRef.current = syncHistory; }, [syncHistory]);
  const recordHistory = (next: typeof syncHistory) => {
    syncHistoryRef.current = next;
    setHistory(next);
  };
  const recordSyncOperation = (patch: Partial<typeof syncHistory>, operation: Parameters<typeof appendSyncOperation>[1]) => {
    const next = appendSyncOperation({ ...syncHistoryRef.current, ...patch }, operation);
    recordHistory(next);
  };
  // TickTick's rate limit applies to provider access, not our local settings read/write.
  // Stop bursts on 429; leave the pending edits in the existing outbox.
  const rateLimitedUntil = useRef(0);
  const providerRequest = async <T,>(c: TickTickConnection, path: string, method: string, data?: unknown, operationId?: string) => {
    const provider = /^\/(api|calendar|habits|create)(\/|\?|$)/.test(path);
    if (provider && Date.now() < rateLimitedUntil.current)
      throw new Error('TickTick просит подождать. Обмен продолжится автоматически (429)');
    try { return await bridgeRequest<T>(c, path, method, data, getToken, operationId); }
    catch (error) {
      if (provider && error instanceof Error && error.message.endsWith('(429)'))
        rateLimitedUntil.current = Date.now() + 60000;
      throw error;
    }
  };
  const stableOperationId = async (path: string, method: string, data: unknown) => {
    const source = `${method}:${path}:${JSON.stringify(data ?? null)}`;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    return `op-${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
  };
  const request = async <T,>(c: TickTickConnection, path: string, method = 'GET', data?: unknown, explicitOperationId?: string) => {
    if (method === 'GET') return providerRequest<T>(c, path, method, data);
    const operationId = explicitOperationId ?? await stableOperationId(path, method, data);
    const existing = syncHistoryRef.current.outbox?.find(item => item.id === operationId);
    recordHistory(enqueueOutbox(syncHistoryRef.current, {
      id: operationId,
      path,
      method: method as 'POST' | 'PUT' | 'DELETE',
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      attempts: existing?.attempts ?? 0,
      ...(existing?.lastError ? { lastError: existing.lastError } : {}),
    }));
    try {
      const result = await providerRequest<T>(c, path, method, data, operationId);
      recordHistory(acknowledgeOutbox(syncHistoryRef.current, operationId));
      return result;
    } catch (error) {
      recordHistory(failOutbox(syncHistoryRef.current, operationId, error instanceof Error ? error.message : 'Ошибка запроса'));
      throw error;
    }
  };
  // Отдельный флаг (не выводится из текста status): завершилась ли последняя попытка обмена
  // ошибкой — нужен, чтобы явно показать «нужно переподключение/повтор», а не полагаться на
  // разбор текста сообщения (ТЗ «0.76.0», раздел 6: «не объявлять задачи актуальными, если
  // последняя синхронизация завершилась ошибкой»).
  const [lastSyncError, setLastSyncError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [pendingSettings, setPendingSettings] = useState<PendingSettings>(() => readPendingSettings(storageKey));
  const dirty = pendingSettings !== null;
  const setDirty = (value: boolean, kind: Exclude<PendingSettings, null> = 'manual') => setPendingSettings(value ? kind : null);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const projectsKey = `${storageKey}:projects`;
  const [projects, setProjects] = useState<Project[]>(() => readCache(projectsKey));
  useEffect(() => { try { localStorage.setItem(projectsKey, JSON.stringify(projects)); } catch { /* кэш необязателен */ } }, [projects, projectsKey]);
  const inboxKey = `${storageKey}:inbox`;
  const calendarKey = `${storageKey}:calendar`;
  const [incoming, setIncoming] = useState<IncomingTask[]>(() => readCache(inboxKey));
  useEffect(() => { try { localStorage.setItem(inboxKey, JSON.stringify(incoming)); } catch { /* кэш необязателен */ } }, [incoming, inboxKey]);
  const [calendarTasks, setCalendarTasks] = useState<IncomingTask[]>(() => readCache(calendarKey));
  useEffect(() => { try { localStorage.setItem(calendarKey, JSON.stringify(calendarTasks)); } catch { /* cache is optional */ } }, [calendarTasks, calendarKey]);
  const [linkedCalendar, setLinkedCalendar] = useState<Map<string, CalendarLinkSnapshot>>(new Map());
  const [inboxBusy, setInboxBusy] = useState(false);
  const [inboxNew, setInboxNew] = useState(0);
  const [recoveryReport, setRecoveryReport] = useState('');
  const [inboxError, setInboxError] = useState('');
  const working = useRef(false);
  const recoveryPending = useRef(false);
  const lastSyncAttemptAt = useRef(0);
  const lastReadAttemptAt = useRef(0);
  const lastSettingsAttemptAt = useRef(0);
  const pendingAutoPush = useRef(false);
  const lastResumeAt = useRef(0);
  const latest = useRef({ state, connection, connected, dirty, pendingSettings, incoming: [] as IncomingTask[] });
  useEffect(() => { latest.current = { state, connection, connected, dirty, pendingSettings, incoming }; }, [state, connection, connected, dirty, pendingSettings, incoming]);
  useEffect(() => {
    try {
      if (connection) localStorage.setItem(storageKey, JSON.stringify({ ...connection, localPendingSettings: pendingSettings }));
      else localStorage.removeItem(storageKey);
    } catch { queueMicrotask(() => setStatus('Браузер не сохраняет настройки подключения.')); }
  }, [connection, storageKey, pendingSettings]);
  async function persistSettings(c: TickTickConnection, desired = c): Promise<TickTickSettings> {
    const payload = settings(desired);
    if (c.auth !== 'firebase') return payload;
    const operationId = await stableOperationId('/settings', 'PUT', payload);
    const saved = await confirmTickTickSettings(payload,
      () => request(c, '/settings', 'PUT', payload, operationId),
      () => request(c, '/settings'));
    recordHistory(acknowledgeOutbox(syncHistoryRef.current, operationId));
    return saved;
  }
  async function fetchProjects(c: TickTickConnection) {
    const result = await request<Project[]>(c, '/api/project');
    if (!Array.isArray(result) || result.some(p => typeof p?.id !== 'string' || typeof p.name !== 'string')) throw new Error('Не удалось прочитать списки TickTick.');
    const taskProjects = result.filter(p => p.kind !== 'NOTE');
    setProjects(taskProjects);
    return taskProjects;
  }
  async function configure(url: string) {
    if (!signedIn) throw new Error('Войдите в аккаунт PLAY YOUR LIFE, чтобы подключить личный TickTick.');
    if (working.current) return;
    working.current = true; setBusy(true);
    try {
      const c: TickTickConnection = { ...newConnection(url.trim()), ...emptyTickTickSettings(), auth: 'firebase', activated: latest.current.connected || wasActivated(latest.current.connection) };
      localStorage.setItem(storageKey, JSON.stringify(c));
      setConnection(c); setConnected(false); setDirty(false);
      const result = await request<{ url: string }>(c, '/authorize', 'POST');
      const target = new URL(result.url);
      if (target.origin !== 'https://ticktick.com' || target.pathname !== '/oauth/authorize') throw new Error('Сервер вернул некорректную ссылку TickTick.');
      window.location.assign(target.toString());
    } finally { working.current = false; setBusy(false); }
  }
  async function refresh(discardPending = false) {
    const c = latest.current.connection;
    if (!c || working.current) return;
    if (!navigator.onLine) { recoveryPending.current = true; return; }
    working.current = true; setBusy(true);
    try {
      const check = await request<{ connected: boolean }>(c, '/status');
      recoveryPending.current = false;
      const cloud = c.auth === 'firebase' ? validateTickTickSettings(await request(c, '/settings')) : settings(c);
      if (!check.connected) {
        setConnected(false); setProjects([]); setIncoming([]); setCalendarTasks([]); setLinkedCalendar(new Map());
        setConnection({ ...c, ...cloud }); setDirty(false);
        setStatus('Аккаунт TickTick не подключён или доступ истёк. Нажмите «Подключить TickTick».');
        return;
      }
      await fetchProjects(c);
      if (latest.current.dirty && !discardPending) {
        setConnected(true);
        setStatus('Локальные настройки и связи сохранены. Обмен продолжится после подтверждения сервером.');
        return;
      }
      setConnected(true); setDirty(false);
      setConnection({ ...c, ...cloud, activated: true });
      setStatus('Доступ к TickTick подтверждён. Выберите списки для своих сфер и сохраните настройки.');
    } catch (error) {
      recoveryPending.current = error instanceof TypeError || (error instanceof Error && (error.name === 'TimeoutError' || error.message.includes('network-request-failed') || /\(50[024]\)$/.test(error.message)));
      if (!recoveryPending.current) setConnected(false);
      setStatus(error instanceof Error ? error.message : 'Не удалось проверить подключение.');
    } finally { working.current = false; setBusy(false); }
  }
  async function save() {
    const { connection: c, connected: ready } = latest.current;
    if (!c || !ready || working.current) return;
    working.current = true; setBusy(true);
    lastSettingsAttemptAt.current = Date.now();
    try {
      const next = await persistSettings(c);
      setConnection({ ...c, ...next }); setDirty(false);
      setStatus(c.auth === 'firebase' ? 'Настройки сохранены в вашем аккаунте. Они доступны на других устройствах.' : 'Настройки сохранены на этом устройстве.');
    } catch (error) {
      if (error instanceof Error && error.message.endsWith('(409)')) setDirty(true, 'manual');
      setStatus(error instanceof Error ? error.message : 'Не удалось сохранить настройки.');
    } finally { working.current = false; setBusy(false); }
  }
  async function sync(taskIds?: readonly string[], automatic = false, removals?: SyncOptions['removals']) {
    const current = latest.current;
    if (working.current || !current.connection || !current.connected || current.dirty || current.state.profile.mode === 'demo') return;
    if (!navigator.onLine) { setStatus(offlineStatus); return; }
    if (Date.now() < rateLimitedUntil.current) { setStatus('TickTick просит подождать. Обмен продолжится автоматически.'); return; }
    working.current = true; setBusy(true);
    if (automatic) pendingAutoPush.current = false;
    lastSyncAttemptAt.current = Date.now();
    const operationId = crypto.randomUUID();
    const attemptAt = new Date(lastSyncAttemptAt.current).toISOString();
    recordSyncOperation(
      { attemptAt, lastError: undefined },
      { id: operationId, at: attemptAt, status: 'started', direction: 'push-pull' },
    );
    let held: HeldRemovals | undefined;
    try {
      let c = current.connection;
      if (c.auth === 'firebase') c = { ...c, ...validateTickTickSettings(await request(c, '/settings')) };
      setConnection(c);
      if ((automatic && !c.auto) || !hasTickTickTargets(c)) return;
      const result = await syncTickTick(latest.current.state, c, (path, method, data) => request(c, path, method, data), taskIds, { removals });
      const applied = applyTickTickResult(latest.current.state, result);
      // Preserve edits made while requests were in flight.
      onChange(state => applyTickTickResult(state, result).state);
      try {
        const next = await persistSettings(c, applied.connection);
        setConnection({ ...c, ...next });
      } catch (error) {
        // TickTick may already have accepted writes. Keep their local state/link and stop auto-sync
        // until settings are refreshed, rather than discarding the result and retrying blindly.
        setConnection(applied.connection);
        setDirty(true, error instanceof Error && error.message.endsWith('(409)') ? 'manual' : 'links');
        lastSettingsAttemptAt.current = Date.now();
        throw error;
      }
      if (result.stopped?.endsWith('(401)')) setConnected(false);
      held = result.held;
      const lines = [...(held && automatic ? [summarizeHeldRemovals(held)] : []), ...applied.warnings];
      setStatus(lines.length ? lines.join('\n') : 'Связанные задачи проектов синхронизированы.');
      setLastSyncError(Boolean(result.stopped || applied.warnings.length));
      const completedAt = new Date().toISOString();
      recordSyncOperation(
        { successAt: completedAt, lastError: result.stopped ? String(result.stopped) : undefined },
        {
          id: operationId,
          at: completedAt,
          status: result.stopped ? 'blocked' : 'success',
          direction: 'push-pull',
          warnings: applied.warnings.length,
          ...(result.stopped ? { error: String(result.stopped) } : {}),
        },
      );
    } catch (error) {
      if (error instanceof Error && error.message.endsWith('(401)')) setConnected(false);
      setStatus(error instanceof Error ? error.message : 'Не удалось синхронизировать.');
      setLastSyncError(true);
      const message = error instanceof Error ? error.message : 'Не удалось синхронизировать.';
      const failedAt = new Date().toISOString();
      recordSyncOperation(
        { lastError: message },
        { id: operationId, at: failedAt, status: 'failed', direction: 'push-pull', error: message },
      );
    } finally { working.current = false; setBusy(false); }
    // Массовое удаление без явного согласия не выполняется: при ручном обмене спрашиваем, при автоматическом только сообщаем.
    if (held && !automatic) await sync(taskIds, false, window.confirm(describeHeldRemovals(held)) ? 'confirm' : 'keep');
  }
  // Читаем все списки, включая не назначенные для экспорта.
  async function loadIncoming(calendar = false, forceCalendarRefresh = false, since?: number): Promise<boolean> {
    const current = latest.current;
    if (working.current || !current.connection || !current.connected || current.dirty || current.state.profile.mode === 'demo' || !navigator.onLine) return false;
    if (Date.now() < rateLimitedUntil.current) { setInboxError('TickTick просит подождать. Входящие обновятся автоматически.'); return false; }
    lastReadAttemptAt.current = Date.now();
    working.current = true; setBusy(true); setInboxBusy(true); setInboxError('');
    try {
      let c = current.connection;
      const [cloud, taskProjects] = await Promise.all([
        c.auth === 'firebase' ? request(c, '/settings').then(validateTickTickSettings) : settings(c),
        fetchProjects(c),
      ]);
      c = { ...c, ...cloud };
      setConnection(c);
      const byProject: Record<string, RemoteTask[]> = {};
      const availableProjects = new Set(taskProjects.map(p => p.id));
      const projectIds = new Set([...mappedProjectIds(c), ...availableProjects]);
      if (since !== undefined) projectIds.add('inbox');
      if (calendar) {
        for (const link of Object.values(c.links)) {
          const project = link.projectId || c.projectId;
          if (project) projectIds.add(project);
        }
      }
      let calendarHistoryLoaded = !calendar || projectIds.size === 0;
      for (const projectId of projectIds) {
        try {
          const data = await request<{ tasks?: RemoteTask[] }>(c, `/api/project/${encodeURIComponent(projectId)}/data`);
          if (!Array.isArray(data?.tasks)) throw new Error('TickTick не вернул список задач.');
          byProject[projectId] = data.tasks;
        } catch (error) {
          if (projectId === 'inbox' && !availableProjects.has(projectId)) {
            setInboxError('TickTick не предоставил отдельную папку Inbox. Проверены остальные списки.');
          } else if (!isNotFound(error) || availableProjects.has(projectId)) throw error;
          projectIds.delete(projectId);
        }
      }
      if ((calendar || since !== undefined) && projectIds.size) {
        const timeZone = since !== undefined ? 'Europe/Moscow' : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const query = new URLSearchParams({ projectIds: [...projectIds].join(','), timeZone });
        if (since !== undefined) query.set('startDate', new Date(since).toISOString());
        if (forceCalendarRefresh) query.set('fresh', '1');
        try {
          const history = await request<{ items?: RemoteTask[] }>(c, `/calendar/completed?${query.toString()}`);
          if (!Array.isArray(history?.items)) throw new Error('TickTick не вернул историю завершённых задач.');
          for (const task of history.items) {
            if (!task?.projectId || !projectIds.has(task.projectId)) continue;
            (byProject[task.projectId] ??= []).push(task);
          }
          calendarHistoryLoaded = true;
        } catch (error) {
          setInboxError(`Архив календаря не обновлён; показаны последние сохранённые записи. ${error instanceof Error ? error.message : ''}`.trim());
        }
      } else if (calendar) calendarHistoryLoaded = true;
      // Передаём идентичность локальных задач: метка [PYL:id] сама по себе не делает копию новой.
      let localTasks = new Map(latest.current.state.quests.map(q => [q.id, { name: q.name, notes: q.notes, distributionStatus: q.distributionStatus }]));
      const discovered = incomingDefaults(latest.current.state, c, taskProjects, byProject, since);
      // Импорт — это создание единой Quest-записи, а не отдельной копии для входящих/календаря.
      const imported = importIncomingTasks(latest.current.state, c, discovered, userId ?? 'local');
      if (imported.failed) setInboxError(previous => [previous, `Не удалось загрузить задач — ${imported.failed}.`].join(' '));
      if (since !== undefined) setRecoveryReport(`Добавлено или восстановлено связей — ${imported.imported}.${imported.held.size ? ` Возможных дублей пропущено — ${imported.held.size}.` : ''}`);
      if (imported.imported) {
        onChange(imported.state);
        c = imported.connection;
        setConnection(c);
        localTasks = new Map(imported.state.quests.map(q => [q.id, { name: q.name, notes: q.notes, distributionStatus: q.distributionStatus }]));
        if (c.auth === 'firebase') {
          try {
            const saved = await persistSettings(c);
            c = { ...c, ...saved }; setConnection(c);
          } catch (error) {
            setDirty(true, error instanceof Error && error.message.endsWith('(409)') ? 'manual' : 'links');
            lastSettingsAttemptAt.current = Date.now();
            setInboxError('Связи пока не подтверждены сервером. Локальная копия сохранена; повтор после восстановления связи.');
          }
        }
      }
      const fresh = incomingDefaults(imported.state, c, taskProjects, byProject)
        .map(item => imported.held.has(item.remote.id) ? { ...item, possibleDuplicate: true } : item);
      if (calendar) {
        const listed = new Map(Object.values(byProject).flat().map(task => [task.id, task]));
        const confirmed = new Map<string, CalendarLinkSnapshot>();
        const quests = new Map(current.state.quests.map(q => [q.id, q]));
        for (const [id, link] of Object.entries(c.links)) {
          const quest = quests.get(id);
          if (!quest) continue;
          const local = { localStart: quest.startsAt, localDue: quest.dueAt, localDone: quest.done };
          const remote = listed.get(link.remoteId);
          if (remote) confirmed.set(link.remoteId, { ...local, remote });
          else if (quest.startsAt || quest.dueAt) {
            // Список активных задач не включает историю. Только ответ 404 подтверждает удаление.
            const project = link.projectId || c.projectId;
            if (!project) continue;
            try {
              const task = await request<RemoteTask>(c, `/api/project/${encodeURIComponent(project)}/task/${encodeURIComponent(link.remoteId)}`);
              if (task?.id === link.remoteId) confirmed.set(link.remoteId, { ...local, remote: task });
            } catch (error) {
              if (!isNotFound(error)) throw error;
              confirmed.set(link.remoteId, { ...local, remote: null });
            }
          }
        }
        setLinkedCalendar(confirmed);
        const freshCalendarTasks = findTickTickCalendarTasks(c, byProject, localTasks, [...projectIds]);
        setCalendarTasks(previous => mergeCalendarTasksAfterRefresh(previous, freshCalendarTasks, calendarHistoryLoaded));
      }
      // Подгружаем только новое: уже известные задачи остаются как есть, исчезнувшие из TickTick убираются.
      const known = new Set(latest.current.incoming.map(i => i.remote.id));
      setInboxNew(fresh.filter(i => !known.has(i.remote.id)).length);
      setIncoming(fresh);
    } catch (error) {
      if (error instanceof Error && error.message.endsWith('(401)')) setConnected(false);
      setInboxError(error instanceof Error ? error.message : 'Не удалось получить новые задачи TickTick.');
    } finally { working.current = false; setBusy(false); setInboxBusy(false); }
    return true;
  }
  // «Обновить»: изменения и удаления в обе стороны только по связанным задачам, затем новые задачи из списков.
  async function refreshAll() { await sync(); await loadIncoming(true, true); }
  async function acceptIncoming(remoteId: string, choice: IncomingChoice): Promise<string> {
    const current = latest.current;
    const item = incoming.find(i => i.remote.id === remoteId);
    if (!item) throw new Error('Задача больше не найдена. Обновите список.');
    if (working.current || !current.connection || !current.connected || current.dirty) throw new Error('Дождитесь окончания обмена или сохраните настройки.');
    working.current = true; setBusy(true);
    try {
      let c = current.connection;
      if (c.auth === 'firebase') c = { ...c, ...validateTickTickSettings(await request(c, '/settings')) };
      const taskId = crypto.randomUUID();
      // Проверка и расчёт без изменений: при ошибке (например, сроки цели) ничего не меняется ни здесь, ни в TickTick.
      const accepted = acceptIncomingTask(latest.current.state, c, item, choice, taskId, userId ?? 'local');
      // Метка PYL в заметке TickTick защищает от копий, даже если сохранение связи прервётся.
      if (accepted.remoteUpdate) await request(c, `/api/task/${encodeURIComponent(item.remote.id)}`, 'POST', accepted.remoteUpdate);
      onChange(state => { try { return acceptIncomingTask(state, c, item, choice, taskId, userId ?? 'local').state; } catch { return state; } });
      setIncoming(list => list.filter(i => i.remote.id !== remoteId));
      setCalendarTasks(list => list.filter(i => i.remote.id !== remoteId));
      try {
        const next = await persistSettings(c, accepted.connection);
        setConnection({ ...c, ...next });
        return choice.linkLocalId ? `Запись TickTick связана с задачей «${accepted.task.name}».` : `Задача «${accepted.task.name}» добавлена в игру и связана с TickTick.`;
      } catch (error) {
        // Задача уже в игре. Оставляем связь здесь и приостанавливаем обмен, чтобы не создать копию.
        setConnection(accepted.connection); setDirty(true, error instanceof Error && error.message.endsWith('(409)') ? 'manual' : 'links');
        lastSettingsAttemptAt.current = Date.now();
        return `Задача «${accepted.task.name}» добавлена, но связь не сохранена: ${error instanceof Error ? error.message : 'нет ответа сервера'}. Нажмите «Сохранить настройки» в профиле.`;
      }
    } finally { working.current = false; setBusy(false); }
  }
  async function dismissIncoming(remoteId: string) {
    const current = latest.current;
    if (working.current || !current.connection || !current.connected || current.dirty) throw new Error('Дождитесь окончания обмена или сохраните настройки.');
    working.current = true; setBusy(true);
    try {
      let c = current.connection;
      if (c.auth === 'firebase') c = { ...c, ...validateTickTickSettings(await request(c, '/settings')) };
      const next = dismissIncomingTask(c, remoteId);
      const saved = await persistSettings(c, next);
      setConnection({ ...c, ...saved });
      setIncoming(list => list.filter(i => i.remote.id !== remoteId));
    } finally { working.current = false; setBusy(false); }
  }
  async function deleteIncoming(remoteId: string, projectId: string) {
    const current = latest.current;
    if (working.current || !current.connection || !current.connected || current.dirty) throw new Error('Дождитесь окончания обмена или сохраните настройки.');
    working.current = true; setBusy(true);
    try {
      let c = current.connection;
      if (c.auth === 'firebase') c = { ...c, ...validateTickTickSettings(await request(c, '/settings')) };
      // Удаляем саму задачу в TickTick: отсутствующая (уже удалённая) задача — тоже успех.
      try { await request(c, `/api/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(remoteId)}`, 'DELETE'); }
      catch (error) { if (!isNotFound(error)) throw error; }
      const next = dismissIncomingTask(c, remoteId);
      const saved = await persistSettings(c, next);
      setConnection({ ...c, ...saved });
      setIncoming(list => list.filter(i => i.remote.id !== remoteId));
      setCalendarTasks(list => list.filter(i => i.remote.id !== remoteId));
    } finally { working.current = false; setBusy(false); }
  }
  async function disconnect() {
    const c = latest.current.connection;
    if (!c) return;
    if (working.current) throw new Error('Дождитесь окончания обмена.');
    working.current = true; setBusy(true);
    try {
      await request(c, '/disconnect', 'POST');
      setHistory({});
      setLinkedCalendar(new Map()); setConnection(null); setProjects([]); setIncoming([]); setCalendarTasks([]); setConnected(false); setDirty(false); setLastSyncError(false);
      onChange(current => ({
        ...current,
        quests: current.quests.map(removeTickTickTaskLink),
      }));
      setStatus('TickTick отключён. Задачи и прогресс в обоих приложениях сохранены.');
    } finally { working.current = false; setBusy(false); }
  }
  // Счётчик «на сегодня» в меню зависит от входящих: подгружаем их при подключении, не дожидаясь открытия вкладки.
  useEffect(() => {
    if (!connected || dirty) return;
    const timer = setTimeout(() => void loadIncoming(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);
  const mappingKey = JSON.stringify(connection?.sphereLists ?? {});
  useEffect(() => {
    if (!connection?.auto || !connected || dirty || state.profile.mode === 'demo') { pendingAutoPush.current = false; return; }
    pendingAutoPush.current = true;
    const timer = setTimeout(() => {
      if (pendingAutoPush.current && !working.current) void sync(undefined, true);
    }, 1800);
    return () => clearTimeout(timer);
    // Latest state and connection are supplied by the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.quests, state.goals, connection?.auto, mappingKey, connected, dirty]);
  useEffect(() => {
    // Правка, сделанная во время сетевого обмена, не ждёт следующего пятиминутного цикла.
    if (busy || !pendingAutoPush.current || !connection?.auto || !connected || dirty) return;
    const timer = setTimeout(() => {
      if (pendingAutoPush.current && !working.current) void sync(undefined, true);
    }, 1800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, connection?.auto, connected, dirty]);
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    let resumePending = false;
    let stopped = false;
    const retryWhenFree = () => {
      retry ??= setTimeout(() => { retry = undefined; poll(); }, 1000);
    };
    const poll = (force = false) => {
      resumePending ||= force;
      if (stopped || !navigator.onLine || document.visibilityState === 'hidden') return;
      const current = latest.current;
      if (!current.connection) return;
      if (current.dirty && current.connected) {
        if (current.pendingSettings === 'links' && (resumePending || Date.now() - lastSettingsAttemptAt.current >= 60000)) {
          if (working.current) retryWhenFree();
          else { resumePending = false; void save(); }
        }
        return;
      }
      if (!current.connected && recoveryPending.current) {
        if (working.current) retryWhenFree();
        else void refresh();
        return;
      }
      if (!current.connected || current.state.profile.mode === 'demo') return;
      const now = Date.now();
      if (now < rateLimitedUntil.current) return;
      const push = current.connection.auto && hasTickTickTargets(current.connection)
        && (resumePending || isTickTickAutoSyncDue(lastSyncAttemptAt.current, now));
      const read = resumePending || isTickTickAutoSyncDue(lastReadAttemptAt.current, now);
      if (!push && !read) return;
      if (working.current) {
        retryWhenFree();
        return;
      }
      resumePending = false;
      void (async () => {
        if (push) await sync(undefined, true);
        if (read && !stopped) await loadIncoming();
      })();
    };
    const check = () => poll();
    const onResume = () => {
      const now = Date.now();
      if (now - lastResumeAt.current >= 30000) { lastResumeAt.current = now; poll(true); }
      else poll();
    };
    const onOnline = () => { setOffline(false); setStatus(previous => previous === offlineStatus ? '' : previous); poll(true); };
    const onOffline = () => {
      setOffline(true);
      if (latest.current.connected) setStatus(offlineStatus);
    };
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') onResume(); };
    const timer = setInterval(check, TICKTICK_AUTO_SYNC_INTERVAL_MS / 10);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('pyl-app-resume', onResume);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const outcome = location.hash;
    if (outcome.startsWith('#ticktick=')) history.replaceState(null, '', location.pathname + location.search + '#profile');
    if (outcome === '#ticktick=cancelled' || outcome === '#ticktick=failed') queueMicrotask(() => setStatus(outcome.endsWith('cancelled') ? 'Подключение TickTick отменено.' : 'TickTick не подтвердил подключение. Попробуйте снова.'));
    else if (latest.current.connection) void refresh();
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
      window.removeEventListener('pyl-app-resume', onResume);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
    // Each App instance is keyed by the authenticated Firebase UID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restoreBlocked = connected || wasActivated(connection);
  const bridge = <T,>(path: string, method = 'GET', data?: unknown): Promise<T> => {
    const c = latest.current.connection;
    return c ? request<T>(c, path, method, data) : Promise.reject(new Error('TickTick не подключён.'));
  };
  return { request: bridge, connection, status, lastSyncError, lastAttempt: syncHistory.attemptAt, busy, projects, connected, offline, signedIn, dirty, restoreBlocked, configure, refresh, sync, save, disconnect, incoming, calendarTasks, linkedCalendar, inboxBusy, inboxError, inboxNew, loadIncoming, recoveryReport, recover: () => loadIncoming(false, true, Date.parse('2026-10-01T00:00:00+03:00')), refreshAll, acceptIncoming, dismissIncoming, deleteIncoming,
    update: patch => { if (!working.current) { setConnection(c => c ? { ...c, ...patch } : c); setDirty(true); } },
    suggest: () => { const c = latest.current.connection; if (c && !working.current) { setConnection({ ...c, sphereLists: matchSphereLists(projects, c.sphereLists) }); setDirty(true); } },
  };
}


// TickTick is retired for Play Your Life. Keep the legacy implementation above for
// backwards-compatible data/tests, but the runtime manager never creates a provider
// connection or sends a request. Existing task fields remain local-only.
const disabledTickTickManager: TickTickManager = {
  connection: null, status: '', lastSyncError: false, lastAttempt: undefined, busy: false,
  connected: false, offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  signedIn: false, dirty: false, restoreBlocked: false, projects: [],
  configure: async () => {}, update: () => {}, refresh: async () => {}, sync: async () => {},
  disconnect: async () => {}, save: async () => {}, suggest: () => {}, incoming: [],
  calendarTasks: [], linkedCalendar: new Map(), inboxBusy: false, inboxError: '', inboxNew: 0,
  loadIncoming: async () => false, recoveryReport: '', recover: async () => false,
  refreshAll: async () => {}, acceptIncoming: async () => '', dismissIncoming: async () => {},
  deleteIncoming: async () => {}, request: async () => { throw new Error('Синхронизация с TickTick отключена.'); },
};

export default function useTickTick(...args: Parameters<typeof useEnabledTickTick>): TickTickManager {
  void args;
  return disabledTickTickManager;
}
export { useEnabledTickTick };
