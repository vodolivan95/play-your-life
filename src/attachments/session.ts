import { androidOneDrive, inAndroidApp, type DriveToken } from '../androidBridge.ts';
import { checkScope, DriveError, noAccess, scope, signedOut, type Session } from './drive.ts';

// В памяти вкладки. Не читаем кэш Microsoft другой программы, не сохраняем код или токен.
const client = import.meta.env.VITE_ONEDRIVE_CLIENT_ID as string | undefined;
export const configured = !!client && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(client) &&
  client.toLowerCase() !== '74658136-14ec-4630-ad9b-26e160ff0fc6';
const base = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

async function browserLogin(client: string, signal: AbortSignal): Promise<DriveToken> {
  const path = location.origin === 'https://playyourlife.ru' ? '/' : import.meta.env.BASE_URL;
  const redirect = new URL(path + 'onedrive-return.html', location.origin);
  const popup = window.open('about:blank', '_blank', 'popup,width=540,height=720');
  if (!popup) throw new Error('Разрешите окно входа Microsoft.');
  const state = random(), verifier = random();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const common = { client_id: client, redirect_uri: redirect.href, scope: 'https://graph.microsoft.com/' + scope + ' offline_access' };
  const code = await new Promise<string>((resolve, reject) => {
    const stop = () => {
      clearInterval(timer);
      signal.removeEventListener('abort', cancel);
      window.removeEventListener('message', receive);
      popup.close();
    };
    const cancel = () => { stop(); reject(new DriveError(401, signedOut)); };
    function receive(event: MessageEvent) {
      if (event.origin !== redirect.origin || event.source !== popup || event.data?.state !== state) return;
      if (typeof event.data.code !== 'string' || !event.data.code) return cancel();
      stop();
      resolve(event.data.code);
    }
    const until = Date.now() + 180000;
    const timer = setInterval(() => { if (popup.closed || Date.now() > until) cancel(); }, 500);
    signal.addEventListener('abort', cancel);
    window.addEventListener('message', receive);
    if (signal.aborted) return cancel();
    popup.location.replace(base + 'authorize?' + new URLSearchParams({ ...common, response_type: 'code',
      response_mode: 'fragment', state, code_challenge_method: 'S256', code_challenge: challenge, prompt: 'select_account' }));
  });
  const result = await fetch(base + 'token', { method: 'POST', signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
    body: new URLSearchParams({ ...common, grant_type: 'authorization_code', code, code_verifier: verifier }) });
  if (!result.ok) throw new DriveError(401, signedOut);
  return result.json();
}

export async function connect(uid: string, signal: AbortSignal): Promise<Session> {
  if (!configured || !client || !uid || uid === 'local') throw new DriveError(403, noAccess);
  signal.throwIfAborted();
  let data = await (inAndroidApp ? androidOneDrive(signal) : browserLogin(client, signal));
  signal.throwIfAborted();
  if (!data?.access_token || typeof data.access_token !== 'string') throw new DriveError(401, signedOut);
  const scopes = String(data.scope || '').split(/\s+/).map(value => value.replace(/^https:\/\/graph\.microsoft\.com\//i, ''));
  checkScope(scopes);
  let expires = Date.now() + (Number(data.expires_in) - 30) * 1000;
  return { uid, async token(refresh) {
    if (signal.aborted) throw new DriveError(401, signedOut);
    if (!refresh && Date.now() < expires) return { accessToken: data.access_token, scopes };
    if (!data.refresh_token) throw new DriveError(401, signedOut);
    const result = await fetch(base + 'token', { method: 'POST', signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      body: new URLSearchParams({ client_id: client, grant_type: 'refresh_token', refresh_token: data.refresh_token, scope: 'https://graph.microsoft.com/' + scope }) });
    if (!result.ok) throw new DriveError(401, signedOut);
    const next = await result.json() as DriveToken;
    if (!next?.access_token) throw new DriveError(401, signedOut);
    data = { ...data, ...next, refresh_token: next.refresh_token ?? data.refresh_token };
    expires = Date.now() + (Number(data.expires_in) - 30) * 1000;
    return { accessToken: data.access_token, scopes };
  } };
}
