import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { splitForCloud } from '../cloudSplit';
import { assertDocumentFits } from '../firebaseSave';
import { formatRubles } from '../finance';
import type { GameState } from '../game';
import { monthKey } from '../monthly';
import { mergeZenMoney, possibleZenDuplicates, zenChanges } from '../zenMoneyFinance';
import { isSyncHistory, syncHistoryDate } from '../syncHistory';
import { useDeviceSetting } from './useDeviceSetting';
import { zenDate } from '../zenMoneyProtocol';
import type { ZenErrorCode, ZenPreview, ZenSnapshot, ZenStatus } from '../zenMoneyProtocol';

const configuredUrl = import.meta.env.VITE_ZENMONEY_BRIDGE_URL?.trim();
const bridge = configuredUrl && /^https:\/\/[a-z\d.-]+$/.test(configuredUrl) ? configuredUrl : '';
const fiveMinutes = 300_000;
class ZenRequestError extends Error {
  constructor(message: string, readonly code?: ZenErrorCode) { super(message); }
}

export default function ZenMoneyConnection({ state, onChange, accountToken, ownerId, hideAmounts }: {
  ownerId: string;
  hideAmounts: boolean;
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  accountToken?: () => Promise<string>;
}) {
  const [history, setHistory] = useDeviceSetting(`pyl-zen-history:${ownerId}`, {}, isSyncHistory);
  const historyRef = useRef(history);
  useEffect(() => { historyRef.current = history; }, [history]);
  const available = !!accountToken && state.profile.mode !== 'demo';
  const latest = useRef({ state, onChange, accountToken });
  useEffect(() => { latest.current = { state, onChange, accountToken }; }, [state, onChange, accountToken]);
  const pending = useRef<AbortController | null>(null);
  const personalToken = useRef<HTMLInputElement>(null);
  const [replaceToken, setReplaceToken] = useState(false);
  const last = useRef(0);
  const waitingForReview = useRef(false);
  const [from, setFrom] = useState(() => monthKey() + '-01');
  const [connected, setConnected] = useState(false);
  const [disclosure, setDisclosure] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState<{ message: string; code?: ZenErrorCode } | null>(null);
  const [changes, setChanges] = useState<ReturnType<typeof zenChanges>>();
  const [preview, setPreview] = useState<ZenPreview | null>(null);
  const [success, setSuccess] = useState<{ syncedAt: string; count: number; excluded: number } | null>(null);

  const run = useCallback(async (action: 'refresh' | 'connect' | 'sync' | 'disconnect' | 'review', date?: string, review?: ZenPreview) => {
    if (action === 'refresh' && waitingForReview.current) return;
    if (!bridge || !available || !navigator.onLine || pending.current || !latest.current.accountToken) return;
    const tokenInput = action === 'connect' ? personalToken.current : null;
    const providerToken = tokenInput?.value.trim();
    if (action === 'connect' && (!tokenInput || !providerToken || !date || !zenDate(date))) return;
    if (tokenInput) tokenInput.value = '';
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setProblem(null);
    const attemptAt = new Date().toISOString();
    if (action !== 'connect' && action !== 'disconnect') {
      last.current = Date.now();
      setHistory({ ...historyRef.current, attemptAt });
    }
    const request = async <T,>(path: string, method: string, data?: object): Promise<T> => {
      let token: string;
      try { token = await latest.current.accountToken!(); }
      catch { throw new ZenRequestError('Войдите в аккаунт Play Your Life заново.', 'app-auth'); }
      const response = await fetch(bridge + path, {
        method, signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, ...(data ? { 'Content-Type': 'application/json' } : {}) },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        const code = result?.code ?? (response.status === 401 ? 'app-auth' : response.status === 429 ? 'rate-limit' : undefined);
        throw new ZenRequestError(result?.error ?? 'Сервер подключения временно недоступен.', code);
      }
      return result;
    };
    try {
      if (action === 'disconnect') {
        await request('/connection', 'DELETE');
        if (controller.signal.aborted) return;
        setConnected(false);
        setReplaceToken(false);
        setSuccess(null);
        setHistory({});
        setPreview(null);
        waitingForReview.current = false;
        setMessage('Дзен-мани отключён. Загруженные операции сохранены.');
        return;
      }
      if (action === 'connect') {
        const status = await request<ZenStatus>('/connect-token', 'POST', { token: providerToken, from: date });
        if (controller.signal.aborted) return;
        if (!status.connected || status.from !== date) throw new Error('Сервер не подтвердил подключение Дзен-мани.');
        setConnected(true);
        setReplaceToken(false);
        setDisclosure(true);
        setSuccess(null);
      }
      if (action === 'refresh') {
        const status = await request<ZenStatus>('/status', 'GET');
        if (controller.signal.aborted) return;
        setConnected(status.connected);
        if (!status.connected) return;
        date = status.from;
        setFrom(date);
      }
      const result = review ?? await request<ZenPreview>('/preview', 'POST', { from: date });
      if (controller.signal.aborted) return;
      const applySnapshot = (current: GameState) => {
        const updated = mergeZenMoney(current, result);
        if (current !== updated) {
          try { assertDocumentFits({ state: splitForCloud(updated).stored }); }
          catch { throw new Error('В аккаунте не хватает места для этого периода. Выберите более позднюю дату начала.'); }
        }
        return updated;
      };
      const current = latest.current.state;
      const updated = applySnapshot(current);
      if (!review && (action === 'connect' || action === 'sync' || result.reviewRequired || possibleZenDuplicates(current, result.operations).length > 0)) {
        waitingForReview.current = true;
        setChanges(zenChanges(current, updated));
        setPreview(result);
        return;
      }
      if (review) {
        await request<ZenSnapshot>('/review', 'POST', { from: review.from, previewId: review.previewId });
        if (controller.signal.aborted) return;
      }
      if (updated !== current || latest.current.state !== current)
        latest.current.onChange(applySnapshot);
      waitingForReview.current = false;
      setPreview(null);
      last.current = Date.now();
      setHistory({ attemptAt, successAt: new Date().toISOString() });
      setSuccess({ syncedAt: result.syncedAt, count: result.operations.length, excluded: result.excluded });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof ZenRequestError ? error.code : undefined;
      if (code === 'stale-preview' || code === 'not-connected') {
        waitingForReview.current = false;
        setPreview(null);
      }
      if (code === 'not-connected') setConnected(false);
      setProblem({ message: error instanceof TypeError
        ? 'Связь прервалась. Проверьте интернет и повторите обмен.'
        : error instanceof Error ? error.message : 'Не удалось связаться с Дзен-мани.', code });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, [available, setHistory]);

  useEffect(() => {
    if (!available || !bridge) return;
    const outcome = location.hash;
    if (outcome.startsWith('#zenmoney=')) window.history.replaceState(null, '', location.pathname + location.search);
    const refresh = () => {
      if (!document.hidden && Date.now() - last.current >= fiveMinutes) void run('refresh');
    };
    const network = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) { last.current = 0; refresh(); }
    };
    const start = window.setTimeout(() => {
      if (outcome === '#zenmoney=closed' || outcome === '#zenmoney=failed')
        setMessage(outcome.endsWith('closed') ? 'Подключение отменено.' : 'Дзен-мани не подтвердил подключение. Попробуйте снова.');
      else refresh();
    }, 0);
    const interval = window.setInterval(refresh, fiveMinutes);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      document.removeEventListener('visibilitychange', refresh);
      pending.current?.abort();
      pending.current = null;
    };
  }, [available, run]);

  const duplicates = preview ? possibleZenDuplicates(state, preview.operations) : [];
  const excluded = preview?.excludedBy;
  const skipReasons = excluded && [
    [excluded.transfers, 'переводы'], [excluded.currencies, 'другая валюта'],
    [excluded.pending, 'ожидают подтверждения'], [excluded.amounts, 'сумма вне диапазона'],
  ].filter(([count]) => count).map(([count, label]) => `${label} — ${count}`).join(', ');
  const expanded = disclosure ?? connected;
  const amount = (value: number) => hideAmounts ? '••• ₽' : formatRubles(value);

  return <section className="panel fin-zenmoney" aria-label="Дзен-мани">
    <button type="button" className="fin-zenmoney-toggle" aria-label="Настройки Дзен-мани" aria-expanded={expanded} aria-controls="fin-zenmoney-settings" onClick={() => { if (expanded && personalToken.current) personalToken.current.value = ''; setDisclosure(!expanded); }}>
      <strong>Дзен-мани</strong>
      <span className="count-chip">{!online ? 'Офлайн' : busy ? 'Обновляем…' : problem?.code === 'zen-auth' ? 'Проверьте токен' : connected ? 'Подключён' : 'Не подключён'}</span>
      <span className="fin-zenmoney-chevron" aria-hidden="true">⌄</span>
    </button>
    <div id="fin-zenmoney-settings" className="fin-zenmoney-settings" hidden={!expanded}>
    {!available ? <p>Войдите в аккаунт Play Your Life, чтобы подключить свои операции.</p>
      : !bridge ? <p>Подключение Дзен-мани для Play Your Life ещё настраивается.</p>
      : <>
        <p>Загружаем доходы и расходы в рублях. Пока раздел открыт, операции обновляются автоматически и после восстановления сети.</p>
        <p className="score-note">Последняя успешная синхронизация · {syncHistoryDate(history.successAt)}<br />
          Последняя попытка · {syncHistoryDate(history.attemptAt)}</p>
        <div className="fin-zenmoney-controls">
          <label>Дата начала <input type="date" value={from} disabled={busy || !!preview} onChange={event => {
            waitingForReview.current = true;
            setFrom(event.target.value);
          }} /></label>
          {connected && !replaceToken && <>
              <button className="secondary-button" disabled={!online || busy || !!preview || !zenDate(from)} onClick={() => void run('sync', from)}>Синхронизировать сейчас</button>
              <button className="text-button" disabled={!online || busy || !!preview || !zenDate(from)} onClick={() => {
                setReplaceToken(true);
              }}>Переподключить</button>
              <button className="text-button" disabled={!online || busy} onClick={() => {
                if (window.confirm('Отключить Дзен-мани? Загруженные операции останутся в Финансах.')) void run('disconnect');
              }}>Отключить</button>
            </>}
        </div>
        {(!connected || replaceToken) && <form className="fin-zenmoney-controls" onSubmit={event => {
          event.preventDefault();
          void run('connect', from);
        }}>
          <label>Личный токен Дзен-мани <input ref={personalToken} type="password" autoComplete="off"
            autoCapitalize="none" spellCheck={false} required maxLength={2048} disabled={busy} /></label>
          <button type="submit" className="primary-button" disabled={!online || busy || !zenDate(from)}>Подключить Дзен-мани</button>
          {replaceToken && <button type="button" className="text-button" disabled={busy} onClick={() => setReplaceToken(false)}>Отмена</button>}
          <p className="score-note">Токен хранится на сервере подключения для твоего аккаунта. Приложение только читает Дзен-мани. Перед первым импортом ты увидишь, какие записи изменятся.</p>
        </form>}
      </>}
    </div>
    {preview && <section className="fin-zenmoney-preview" aria-label="Предпросмотр импорта">
      <h3>Предпросмотр импорта</h3>
      <p>Период с {preview.from.split('-').reverse().join('.')} · операций к синхронизации {preview.operations.length}</p>
      {preview.excluded > 0 && <p>Пропущено {preview.excluded}{skipReasons ? ` · ${skipReasons}` : ''}</p>}
      {changes && ([
        ['Новые операции', changes.added], ['Изменённые операции', changes.changed],
        ['Отсутствуют в выгрузке и будут удалены', changes.missing],
      ] as const).map(([label, rows]) => <details key={label}>
        <summary>{label} · {rows.length}</summary>
        {rows.length ? <ul>{rows.slice(0, 10).map(row => <li key={row.id}>
          {row.date.split('-').reverse().join('.')} · {amount(row.amount)} · {row.note || 'Дзен-мани'}
        </li>)}</ul> : <p>Операций нет.</p>}
        {rows.length > 10 && <p>И ещё {rows.length - 10}.</p>}
      </details>)}
      {duplicates.length > 0 && <>
        <p>Возможные дубли в ручных записях · {duplicates.length}. Сверьте операции перед подтверждением.</p>
        <ul>{duplicates.slice(0, 5).map(({ incoming, manual }) => <li key={incoming.id}>
          {incoming.date.split('-').reverse().join('.')} · {amount(incoming.amount)} · {incoming.note || 'Дзен-мани'} ↔ {manual.note || 'Ручная запись'}
        </li>)}</ul>
        {duplicates.length > 5 && <p>И ещё {duplicates.length - 5} возможных совпадений.</p>}
      </>}
      <div className="fin-zenmoney-controls">
        <button className="primary-button" disabled={!online || busy} onClick={() => void run('review', preview.from, preview)}>
          {duplicates.length ? 'Импортировать вместе с возможными дублями' : 'Подтвердить импорт'}
        </button>
        <button className="secondary-button" disabled={busy} onClick={() => setPreview(null)}>Отложить</button>
      </div>
    </section>}
    {success && <p role="status">Обновлено {new Date(success.syncedAt).toLocaleString('ru-RU')}. Операций в периоде — {success.count}. {success.excluded > 0 && `Пропущено — ${success.excluded} (переводы, операции в другой валюте или операции вне учёта).`}</p>}
    {message && <p role="status">{message}</p>}
    {problem && <div className="fin-zenmoney-controls">
      <p role="alert">{problem.message}</p>
      {problem.code === 'app-auth' ? <a href="#profile">Открыть профиль</a>
        : problem.code === 'zen-auth' || problem.code === 'not-connected' ? <button className="secondary-button" disabled={busy} onClick={() => {
          setDisclosure(true);
          if (connected) setReplaceToken(true);
        }}>Ввести токен заново</button>
        : problem.code !== 'not-configured' && <button className="secondary-button" disabled={!online || busy || !zenDate(from)} onClick={() => void (preview ? run('review', preview.from, preview) : connected ? run('sync', from) : run('refresh'))}>Повторить</button>}
    </div>}
  </section>;
}
