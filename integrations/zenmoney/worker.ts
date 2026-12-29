import { firebaseIdentity } from '../ticktick/firebaseIdentity.ts';
import { zenDate } from '../../src/zenMoneyProtocol.ts';
import type { ZenErrorCode, ZenSnapshot, ZenStatus } from '../../src/zenMoneyProtocol.ts';
import { zenSnapshot } from './provider.ts';

const provider = 'https://api.zenmoney.ru';
const oauthLifetime = 10 * 60000;
type Id = { toString(): string };
type Storage = {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<unknown>;
};
export type Env = {
  ZENMONEY_CLIENT_ID?: string;
  ZENMONEY_CLIENT_SECRET?: string;
  ZENMONEY_CALLBACK_URL?: string;
  APP_URL: string;
  SECONDARY_APP_URL?: string;
  FIREBASE_PROJECT_ID: string;
  ZEN_ACCOUNTS: {
    idFromName(name: string): Id;
    idFromString(id: string): Id;
    get(id: Id): { fetch(request: Request): Promise<Response> };
  };
};
type Connection = {
  access: string;
  refresh: string;
  expires: number;
  from: string;
  reviewed?: boolean;
};
type Pending = { state: string; expires: number; from: string };

class ServiceError extends Error {
  readonly status: number;
  readonly code?: ZenErrorCode;
  constructor(message: string, status: number, code?: ZenErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const noStore = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });
const failure = (error: unknown) => error instanceof ServiceError
  ? json({ error: error.message, code: error.code }, error.status)
  : json({ error: 'Дзен-мани временно недоступен. Повторите синхронизацию позже.', code: 'unavailable' }, 502);
const status = (connected: boolean, from?: string): ZenStatus => connected && from ? { connected, from } : { connected: false };

function redirect(env: Env, result: 'connected' | 'closed' | 'failed') {
  const target = new URL(env.APP_URL);
  target.hash = 'zenmoney=' + result;
  return new Response(null, { status: 303, headers: { ...noStore, Location: target.href } });
}

async function syncInput(request: Request) {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 512) throw new ServiceError('Запрос слишком большой.', 413);
  let input: { from?: unknown; previewId?: unknown };
  try {
    const encoded = await request.text();
    if (encoded.length > 512) throw new Error();
    input = JSON.parse(encoded);
    if (!input || typeof input !== 'object') throw new Error();
  } catch { throw new ServiceError('Проверьте дату начала синхронизации.', 400); }
  if (!zenDate(input.from)) throw new ServiceError('Проверьте дату начала синхронизации.', 400);
  return { from: input.from, previewId: input.previewId };
}

const oauthConfigured = (env: Env) => !!(env.ZENMONEY_CLIENT_ID && env.ZENMONEY_CLIENT_SECRET && env.ZENMONEY_CALLBACK_URL);

async function personalTokenInput(request: Request) {
  const limit = 4096;
  if (Number(request.headers.get('Content-Length') ?? 0) > limit) throw new ServiceError('Запрос слишком большой.', 413);
  if (!request.body || !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? ''))
    throw new ServiceError('Проверьте токен и дату начала.', 400);
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > limit) {
        void reader.cancel().catch(() => undefined);
        throw new ServiceError('Запрос слишком большой.', 413);
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  let input: { token?: unknown; from?: unknown };
  try { input = JSON.parse(new TextDecoder().decode(buffer.subarray(0, length))); }
  catch { throw new ServiceError('Проверьте токен и дату начала.', 400); }
  if (!input || typeof input.token !== 'string' || !zenDate(input.from))
    throw new ServiceError('Проверьте токен и дату начала.', 400);
  const token = input.token.trim();
  if (token.length > 2048 || !/^[A-Za-z0-9._~+\/-]+={0,2}$/.test(token))
    throw new ServiceError('Вставьте личный токен Дзен-мани целиком, без Bearer и пробелов.', 400);
  return { token, from: input.from };
}

const readDiff = (access: string) => fetch(provider + '/v8/diff/', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
  // Read only: never include operations, deletions or any client-supplied fields.
  body: JSON.stringify({ currentClientTimestamp: Math.floor(Date.now() / 1000), serverTimestamp: 0 }),
  redirect: 'error',
  signal: AbortSignal.timeout(25000),
});

async function parseDiff(response: Response, from: string) {
  if (response.status === 401 || response.status === 403)
    throw new ServiceError('Дзен-мани не принял токен. Проверьте его или получите новый.', 401, 'zen-auth');
  if (response.status === 429) throw new ServiceError('Дзен-мани ограничил частоту запросов. Повторите через несколько минут.', 429, 'rate-limit');
  if (!response.ok) throw new ServiceError('Сервер Дзен-мани не отдал операции. Повторите попытку позже.', 502);
  return { ...zenSnapshot(await response.json(), from), previewId: crypto.randomUUID() };
}

async function obtainToken(env: Env, input: { code: string } | { refresh: string }) {
  const form = new URLSearchParams({ client_id: env.ZENMONEY_CLIENT_ID!, client_secret: env.ZENMONEY_CLIENT_SECRET! });
  if ('code' in input) {
    form.set('grant_type', 'authorization_code');
    form.set('code', input.code);
    form.set('redirect_uri', env.ZENMONEY_CALLBACK_URL!);
  } else {
    form.set('grant_type', 'refresh_token');
    form.set('refresh_token', input.refresh);
  }
  const response = await fetch(provider + '/oauth2/token/', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
    redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (response.status === 401 || response.status === 400)
    throw new ServiceError('Доступ Дзен-мани истёк. Подключите аккаунт заново.', 401, 'zen-auth');
  if (response.status === 429) throw new ServiceError('Дзен-мани ограничил частоту запросов. Повторите через несколько минут.', 429, 'rate-limit');
  if (!response.ok) throw new ServiceError('Дзен-мани временно не может подтвердить доступ.', 502);
  const data = await response.json() as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  if (typeof data.access_token !== 'string' || !data.access_token.trim()) throw new Error();
  return {
    access: data.access_token,
    refresh: typeof data.refresh_token === 'string' ? data.refresh_token : 'refresh' in input ? input.refresh : '',
    expires: Number.isFinite(Number(data.expires_in)) && Number(data.expires_in) > 0
      ? Date.now() + Number(data.expires_in) * 1000 : 0,
  };
}

export class ZenMoneyAccount {
  private snapshot?: ZenSnapshot & { previewId: string };
  private running: Promise<unknown> = Promise.resolve();
  private readonly storage: Storage;
  private readonly env: Env;
  constructor(state: { storage: Storage }, env: Env) {
    this.storage = state.storage;
    this.env = env;
  }

  fetch(request: Request): Promise<Response> {
    const result = this.running.then(() => this.run(request)).catch(failure);
    this.running = result;
    return result;
  }

  private async run(request: Request) {
    const url = new URL(request.url);
    const method = request.method;
    if (method === 'POST' && url.pathname === '/connect-token') {
      const { token, from } = await personalTokenInput(request);
      const snapshot = await parseDiff(await readDiff(token), from);
      await this.storage.delete('pending');
      await this.storage.put<Connection>('connection', { access: token, refresh: '', expires: 0, from, reviewed: false });
      this.snapshot = snapshot;
      return json(status(true, from));
    }
    if (method === 'POST' && url.pathname === '/connect') {
      if (!oauthConfigured(this.env))
        throw new ServiceError('Используйте личный токен Дзен-мани.', 503, 'not-configured');
      const { from } = await syncInput(request);
      const state = request.headers.get('X-Account-Id') + '.' + crypto.randomUUID();
      await this.storage.put<Pending>('pending', { state, expires: Date.now() + oauthLifetime, from });
      const auth = new URL(provider + '/oauth2/authorize/');
      auth.search = new URLSearchParams({ client_id: this.env.ZENMONEY_CLIENT_ID!, redirect_uri: this.env.ZENMONEY_CALLBACK_URL!, response_type: 'code', state }).toString();
      return json({ url: auth.href });
    }
    if (method === 'GET' && url.pathname === '/callback') {
      const pending = await this.storage.get<Pending>('pending');
      if (!pending || pending.expires < Date.now() || pending.state !== url.searchParams.get('state'))
        return redirect(this.env, 'failed');
      await this.storage.delete('pending');
      const code = url.searchParams.get('code');
      if (!code && url.searchParams.get('error') === 'access_denied') return redirect(this.env, 'closed');
      if (!code || code.length > 1500) return redirect(this.env, 'failed');
      try {
        const token = await obtainToken(this.env, { code });
        await this.storage.put<Connection>('connection', { ...token, from: pending.from, reviewed: false });
        this.snapshot = undefined;
        return redirect(this.env, 'connected');
      } catch {
        return redirect(this.env, 'failed');
      }
    }
    if (method === 'DELETE' && url.pathname === '/connection') {
      await this.storage.delete('pending');
      await this.storage.delete('connection');
      this.snapshot = undefined;
      return json(status(false));
    }
    let connection = await this.storage.get<Connection>('connection');
    if (method === 'GET' && url.pathname === '/status') return json(status(!!connection, connection?.from));
    const preview = url.pathname === '/preview';
    const review = url.pathname === '/review';
    if (method !== 'POST' || (!preview && !review && url.pathname !== '/sync')) return json({ error: 'Страница не найдена.' }, 404);
    if (!connection) throw new ServiceError('Сначала подключите Дзен-мани.', 409, 'not-connected');
    const { from, previewId } = await syncInput(request);
    if (review) {
      if (!this.snapshot || this.snapshot.from !== from || this.snapshot.previewId !== previewId || Date.now() - Date.parse(this.snapshot.syncedAt) > 10 * 60000)
        throw new ServiceError('Предпросмотр устарел. Загрузите операции для проверки заново.', 409, 'stale-preview');
      await this.storage.put('connection', { ...connection, from, reviewed: true });
      return json(this.snapshot);
    }
    const respond = async (value: Connection, snapshot: NonNullable<ZenMoneyAccount['snapshot']>) => {
      if (!preview && from !== value.from) await this.storage.put('connection', { ...value, from });
      return json({ ...snapshot, reviewRequired: !value.reviewed || from !== value.from });
    };
    if (from === this.snapshot?.from && Date.now() - Date.parse(this.snapshot.syncedAt) < 30_000)
      return respond(connection, this.snapshot);

    try {
      const refresh = async (value: Connection) => {
        if (!value.refresh || !oauthConfigured(this.env)) throw new ServiceError('Доступ Дзен-мани истёк. Подключите аккаунт заново.', 401, 'zen-auth');
        const token = await obtainToken(this.env, { refresh: value.refresh });
        const updated = { ...value, ...token };
        await this.storage.put('connection', updated);
        return updated;
      };
      const refreshed = !!connection.expires && connection.expires < Date.now() + 30000;
      if (refreshed) connection = await refresh(connection);
      let response = await readDiff(connection.access);
      if (response.status === 401 && !refreshed && connection.refresh) {
        connection = await refresh(connection);
        response = await readDiff(connection.access);
      }
      const snapshot = await parseDiff(response, from);
      this.snapshot = snapshot;
      return respond(connection, snapshot);
    } catch (error) {
      if (error instanceof ServiceError && error.status === 401) {
        this.snapshot = undefined;
        throw error;
      }
      throw error;
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (url.pathname === '/callback' && request.method === 'GET') {
      if (!oauthConfigured(env)) return redirect(env, 'failed');
      const id = url.searchParams.get('state')?.split('.')[0];
      if (!id || !/^[a-f0-9]{64}$/.test(id)) return redirect(env, 'failed');
      try { return await env.ZEN_ACCOUNTS.get(env.ZEN_ACCOUNTS.idFromString(id)).fetch(request); }
      catch { return redirect(env, 'failed'); }
    }
    const allowedOrigins = [new URL(env.APP_URL).origin, ...(env.SECONDARY_APP_URL ? [new URL(env.SECONDARY_APP_URL).origin] : [])];
    if (!origin || !allowedOrigins.includes(origin)) return json({ error: 'Нет доступа с этого сайта.' }, 403);
    const cors = {
      ...noStore, 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let response: Response;
    try {
      const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
      if (!token) throw new ServiceError('Войдите в аккаунт Play Your Life.', 401, 'app-auth');
      let uid: string;
      try { uid = await firebaseIdentity(token, env.FIREBASE_PROJECT_ID); }
      catch { throw new ServiceError('Войдите в аккаунт Play Your Life заново.', 401, 'app-auth'); }
      const account = env.ZEN_ACCOUNTS.idFromName('zenmoney:' + env.FIREBASE_PROJECT_ID + ':' + uid);
      const headers = new Headers(request.headers);
      headers.set('X-Account-Id', account.toString());
      headers.delete('Authorization');
      response = await env.ZEN_ACCOUNTS.get(account).fetch(new Request(request, { headers }));
    } catch (error) { response = failure(error); }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(cors)) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  },
};
