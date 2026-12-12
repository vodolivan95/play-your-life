import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { splitForCloud } from '../cloudSplit';
import { assertDocumentFits } from '../firebaseSave';
import type { GameState } from '../game';
import { monthKey } from '../monthly';
import { mergeZenMoney } from '../zenMoneyFinance';
import { zenDate } from '../zenMoneyProtocol';
import type { ZenSnapshot, ZenStatus } from '../zenMoneyProtocol';

const configuredUrl = import.meta.env.VITE_ZENMONEY_BRIDGE_URL?.trim();
const bridge = configuredUrl && /^https:\/\/[a-z\d.-]+$/.test(configuredUrl) ? configuredUrl : '';
const fiveMinutes = 300_000;

export default function ZenMoneyConnection({ state, onChange, accountToken }: {
  state: GameState;
  onChange: Dispatch<SetStateAction<GameState>>;
  accountToken?: () => Promise<string>;
}) {
  const available = !!accountToken && state.profile.mode !== 'demo';
  const latest = useRef({ state, onChange, accountToken });
  useEffect(() => { latest.current = { state, onChange, accountToken }; }, [state, onChange, accountToken]);
  const pending = useRef<AbortController | null>(null);
  const last = useRef(0);
  const [from, setFrom] = useState(() => monthKey() + '-01');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState<{ syncedAt: string; count: number; excluded: number } | null>(null);

  const run = useCallback(async (action: 'refresh' | 'connect' | 'sync' | 'disconnect', date?: string) => {
    if (!bridge || !available || !navigator.onLine || pending.current || !latest.current.accountToken) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    const request = async <T,>(path: string, method: string, data?: object): Promise<T> => {
      const token = await latest.current.accountToken!();
      const response = await fetch(bridge + path, {
        method, signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, ...(data ? { 'Content-Type': 'application/json' } : {}) },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Не удалось связаться с Дзен-мани.');
      return result;
    };
    try {
      if (action === 'disconnect') {
        await request('/connection', 'DELETE');
        if (controller.signal.aborted) return;
        setConnected(false);
        setSuccess(null);
        setMessage('Дзен-мани отключён. Загруженные операции сохранены.');
        return;
      }
      if (action === 'connect') {
        const { url } = await request<{ url: string }>('/connect', 'POST', { from: date });
        if (controller.signal.aborted) return;
        const auth = new URL(url);
        if (auth.origin !== 'https://api.zenmoney.ru' || auth.pathname !== '/oauth2/authorize/') throw new Error('Ссылка Дзен-мани недоступна.');
        window.location.assign(auth.href);
        return;
      }
      if (action === 'refresh') {
        const status = await request<ZenStatus>('/status', 'GET');
        if (controller.signal.aborted) return;
        setConnected(status.connected);
        if (!status.connected) return;
        date = status.from;
        setFrom(date);
      }
      const result = await request<ZenSnapshot>('/sync', 'POST', { from: date });
      if (controller.signal.aborted) return;
      const applySnapshot = (current: GameState) => {
        const updated = mergeZenMoney(current, result);
        if (current !== updated) {
          try { assertDocumentFits({ state: splitForCloud(updated).stored }); }
          catch { throw new Error('В аккаунте не хватает места для этого периода. Выберите более позднюю дату начала.'); }
        }
        return updated;
      };
      if (applySnapshot(latest.current.state) !== latest.current.state)
        latest.current.onChange(applySnapshot);
      last.current = Date.now();
      setSuccess({ syncedAt: result.syncedAt, count: result.operations.length, excluded: result.excluded });
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Не удалось связаться с Дзен-мани.');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, [available]);

  useEffect(() => {
    if (!available || !bridge) return;
    const outcome = location.hash;
    if (outcome.startsWith('#zenmoney=')) history.replaceState(null, '', location.pathname + location.search + '#open=budget');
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

  return <section className="panel fin-zenmoney" aria-label="Дзен-мани">
    <div className="section-heading">
      <h2>Дзен-мани</h2>
      <span className="count-chip">{!online ? 'Офлайн' : busy ? 'Обновляем…' : connected ? 'Подключён' : 'Не подключён'}</span>
    </div>
    {!available ? <p>Войдите в аккаунт Play Your Life, чтобы подключить свои операции.</p>
      : !bridge ? <p>Подключение Дзен-мани для Play Your Life ещё настраивается.</p>
      : <>
        <p>Загружаем доходы и расходы в рублях. Пока раздел открыт, операции обновляются автоматически и после восстановления сети.</p>
        <div className="fin-zenmoney-controls">
          <label>Дата начала <input type="date" value={from} disabled={busy} onChange={event => setFrom(event.target.value)} /></label>
          {!connected
            ? <button className="primary-button" disabled={!online || busy || !zenDate(from)} onClick={() => void run('connect', from)}>Подключить Дзен-мани</button>
            : <>
              <button className="secondary-button" disabled={!online || busy || !zenDate(from)} onClick={() => void run('sync', from)}>Синхронизировать сейчас</button>
              <button className="text-button" disabled={!online || busy || !zenDate(from)} onClick={() => {
                if (window.confirm('При подключении другого аккаунта загруженные операции с выбранной даты будут заменены. Продолжить?')) void run('connect', from);
              }}>Переподключить</button>
              <button className="text-button" disabled={!online || busy} onClick={() => {
                if (window.confirm('Отключить Дзен-мани? Загруженные операции останутся в Финансах.')) void run('disconnect');
              }}>Отключить</button>
            </>}
        </div>
      </>}
    {success && <p role="status">Обновлено {new Date(success.syncedAt).toLocaleString('ru-RU')}. Операций в периоде — {success.count}. {success.excluded > 0 && `Пропущено — ${success.excluded} (переводы, операции в другой валюте или операции вне учёта).`}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
