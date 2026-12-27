import { DriveError, noAccess, scope, signedOut, type Session } from './drive.ts';

// В памяти вкладки. Не читаем кэш Microsoft другой программы, не сохраняем код или токен.
const client = import.meta.env.VITE_ONEDRIVE_CLIENT_ID as string | undefined;
export const configured = !!client && /^[0-9a-f-]{36}$/i.test(client);
const base = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

export async function connect(uid: string, signal: AbortSignal): Promise<Session> {
  if (!configured || !client || uid === 'local') throw new DriveError(403, noAccess);
  const redirect = new URL(import.meta.env.BASE_URL + 'onedrive-return.html', location.origin);
  const popup = window.open('about:blank', '_blank', 'popup,width=540,height=720');
  if (!popup) throw new Error('Разрешите окно входа Microsoft.');
  const state = random(), verifier = random();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const common = { client_id: client, redirect_uri: redirect.href, scope: 'https://graph.microsoft.com/' + scope };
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
  const result = await fetch(base + 'token', { method: 'POST', signal, credentials: 'omit', cache: 'no-store',
    body: new URLSearchParams({ ...common, grant_type: 'authorization_code', code, code_verifier: verifier }) });
  if (!result.ok) throw new DriveError(401, signedOut);
  const data = await result.json();
  const scopes = String(data.scope || '').split(/\s+/).map(value => value.replace(/^https:\/\/graph\.microsoft\.com\//i, ''));
  const expires = Date.now() + (Number(data.expires_in) - 30) * 1000;
  return { uid, async token(refresh) {
    if (signal.aborted || refresh || !(Date.now() < expires)) throw new DriveError(401, signedOut);
    return { accessToken: data.access_token, scopes };
  } };
}
