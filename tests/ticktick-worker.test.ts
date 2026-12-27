import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { TickTickAccount } from '../integrations/ticktick/worker.ts';
import type { Storage, Env } from '../integrations/ticktick/worker.ts';
function fixture() {
  const entries = new Map<string, unknown>();
  const storage: Storage = {
    get: async <T>(key: string) => entries.get(key) as T | undefined,
    put: async (key, value) => {
      entries.set(key, structuredClone(value));
    },
    delete: async (key) => entries.delete(key),
  };
  const env: Env = {
    APP_URL: 'https://app.example/life/',
    TICKTICK_CLIENT_ID: 'test-client',
    TICKTICK_CLIENT_SECRET: 'test-secret',
    ACCOUNTS: {
      idFromName: () => ({ toString: () => 'a'.repeat(64) }),
      idFromString: () => ({ toString: () => 'a'.repeat(64) }),
      get: () => ({ fetch: (r) => account.fetch(r) }),
    },
  };
  const account = new TickTickAccount({ storage }, env);
  return { entries, storage, env, account };
}
const request = (path: string, method = 'GET', payload?: unknown, operationId?: string) =>
  new Request(`https://bridge.example${path}`, {
    method,
    headers: {
      Origin: 'https://app.example',
      Authorization: `Bearer ${'b'.repeat(64)}`,
      'Content-Type': 'application/json',
      ...(operationId ? { 'X-Operation-Id': operationId } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
test('OAuth-сервер отклоняет чужой сайт, неполную настройку и произвольный upstream', async () => {
  const f = fixture();
  assert.equal(
    (await worker.fetch(new Request('https://bridge.example/status'), f.env))
      .status,
    403,
  );
  assert.equal(
    (
      await worker.fetch(request('/status'), {
        ...f.env,
        TICKTICK_CLIENT_SECRET: '',
      })
    ).status,
    503,
  );
  assert.equal(
    (await worker.fetch(request('/api/user/password'), f.env)).status,
    404,
  );
  const options = await worker.fetch(request('/status', 'OPTIONS'), f.env);
  assert.equal(options.status, 204);
  assert.equal(
    options.headers.get('Access-Control-Allow-Origin'),
    'https://app.example',
  );
});
test('CORS допускает два точных origin, но не отменяет проверку аккаунта', async () => {
  const f = fixture();
  f.env.APP_URL = 'https://vodolivan95.github.io/play-your-life/';
  f.env.SECONDARY_APP_URL = 'https://playyourlife.ru/';
  const call = (origin: string | null, method: string) => worker.fetch(
    new Request('https://bridge.example/status', { method, headers: origin === null ? {} : { Origin: origin } }),
    f.env,
  );
  for (const origin of ['https://vodolivan95.github.io', 'https://playyourlife.ru']) {
    const preflight = await call(origin, 'OPTIONS');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(preflight.headers.get('Vary'), 'Origin');
    const withoutAccount = await call(origin, 'GET');
    assert.equal(withoutAccount.status, 401);
    assert.equal(withoutAccount.headers.get('Access-Control-Allow-Origin'), origin);
  }
  for (const origin of [null, 'null', 'http://playyourlife.ru', 'https://www.playyourlife.ru', 'https://playyourlife.ru.attacker.example', 'https://playyourlife.ru/', 'https://play-your-life.pages.dev']) {
    const refused = await call(origin, 'OPTIONS');
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(refused.headers.get('Vary'), 'Origin');
    assert.equal(refused.headers.get('Cache-Control'), 'no-store');
  }
});
test('OAuth возвращает на исходный сайт, не меняя callback провайдера', async (t) => {
  const f = fixture();
  f.env.SECONDARY_APP_URL = 'https://playyourlife.ru/';
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let fail = false;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://ticktick.com/oauth/token');
    assert.equal(new URLSearchParams(String(init?.body)).get('redirect_uri'), 'https://bridge.example/callback');
    return fail ? new Response(null, { status: 400 }) : Response.json({ access_token: 'provider-token', expires_in: 3600 });
  };
  for (const [origin, params, result, destination] of [
    ['https://playyourlife.ru', 'code=ok', 'connected', 'https://playyourlife.ru/'],
    ['https://playyourlife.ru', 'error=access_denied', 'cancelled', 'https://playyourlife.ru/'],
    ['https://playyourlife.ru', 'code=error', 'failed', 'https://playyourlife.ru/'],
    ['https://app.example', 'error=access_denied', 'cancelled', 'https://app.example/life/'],
  ]) {
    fail = result === 'failed';
    const start = request('/authorize', 'POST');
    start.headers.set('Origin', origin);
    const response = await worker.fetch(start, f.env);
    assert.equal(response.status, 200);
    const providerUrl = new URL(((await response.json()) as { url: string }).url);
    assert.equal(providerUrl.origin, 'https://ticktick.com');
    assert.equal(providerUrl.searchParams.get('redirect_uri'), 'https://bridge.example/callback');
    const callback = await worker.fetch(new Request(
      'https://bridge.example/callback?state=' + providerUrl.searchParams.get('state')
      + '&' + params + '&returnTo=https%3A%2F%2Fattacker.example%2F',
      { headers: { Origin: 'https://attacker.example' } },
    ), f.env);
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get('location'), destination + '#ticktick=' + result);
    assert.equal(f.entries.has('pending'), false);
  }
  assert.deepEqual(await (await worker.fetch(request('/status'), f.env)).json(), { connected: true });
});
test('OAuth поддерживает старый pending и не возвращает на неизвестный origin', async () => {
  const f = fixture();
  const state = 'a'.repeat(64) + '.' + 'b'.repeat(64);
  const pending = { state, expires: Date.now() + 600000, callback: 'https://bridge.example/callback' };
  const cancel = () => worker.fetch(new Request('https://bridge.example/callback?state=' + state + '&error=access_denied'), f.env);
  await f.storage.put('pending', { ...pending, origin: 'https://attacker.example' });
  assert.equal((await cancel()).status, 403);
  await f.storage.put('pending', pending);
  const old = await cancel();
  assert.equal(old.status, 302);
  assert.equal(old.headers.get('location'), 'https://app.example/life/#ticktick=cancelled');
  assert.equal((await cancel()).status, 400);
});
test('календарная история TickTick доступна только для разрешённых списков и кэшируется read-only', async (t) => {
  const f = fixture();
  f.env.TICKTICK_MCP_URL = 'https://mcp.example/';
  await f.storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let completed: Record<string, unknown> = { id: 'done-1', projectId: 'life', title: 'Прошлая задача', status: 2, dueDate: '2026-11-17T00:00:00+0300' };
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls++;
    const payload = JSON.parse(String(init?.body)) as { id?: number; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
    if (payload.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: payload.id, result: {} }, { headers: { 'Mcp-Session-Id': 'test-session' } });
    if (payload.method === 'notifications/initialized') return new Response(null, { status: 202 });
    assert.equal(payload.params?.name, 'list_completed_tasks_by_date');
    const args = payload.params?.arguments as { search?: { projectIds?: string[]; startDate?: string }; client_timezone?: string };
    assert.deepEqual(args.search?.projectIds, ['life', 'run']);
    assert.equal(args.search?.startDate, '1970-01-01T00:00:00Z');
    assert.equal(args.client_timezone, 'Europe/Moscow');
    return Response.json({ jsonrpc: '2.0', id: payload.id, result: { structuredContent: { result: [completed, completed, { ...completed, id: 'wrong-list', projectId: 'other' }, { ...completed, id: 'active', status: 0 }] } } });
  };
  const path = '/calendar/completed?projectIds=life%2Crun&timeZone=Europe%2FMoscow';
  const first = await worker.fetch(request(path), f.env);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { items: [completed] });
  const cached = await worker.fetch(request('/calendar/completed?projectIds=run%2Clife&timeZone=Europe%2FMoscow'), f.env);
  assert.equal(cached.status, 200);
  assert.equal(calls, 3, 'повторный запрос в пределах TTL не вызывает TickTick снова');
  completed = { ...completed, title: 'Перенесено в TickTick', dueDate: '2026-11-18T00:00:00+0300' };
  const refreshed = await worker.fetch(request('/calendar/completed?projectIds=life%2Crun&timeZone=Europe%2FMoscow&fresh=1'), f.env);
  assert.equal(refreshed.status, 200);
  assert.deepEqual(await refreshed.json(), { items: [completed] });
  assert.equal(calls, 6, 'fresh=1 обращается к TickTick, несмотря на свежий серверный кэш');
  const invalid = await worker.fetch(request('/calendar/completed?projectIds=../../other'), f.env);
  assert.equal(invalid.status, 400);
});
test('календарь делит архивные диапазоны при лимите 200 записей и объединяет всю историю', async (t) => {
  const f = fixture();
  f.env.TICKTICK_MCP_URL = 'https://mcp.example/';
  await f.storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const tasks = Array.from({ length: 250 }, (_, index) => {
    const completedTime = new Date(Date.UTC(2026, 0, 1 + index, 12)).toISOString();
    return { id: `done-${index}`, projectId: 'life', title: `Завершённая задача ${index}`, status: 2, completedTime };
  });
  const ranges: { startDate: string; endDate: string }[] = [];
  globalThis.fetch = async (_input, init) => {
    const payload = JSON.parse(String(init?.body)) as { id?: number; method?: string; params?: { name?: string; arguments?: { search?: { startDate?: string; endDate?: string } } } };
    if (payload.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: payload.id, result: {} }, { headers: { 'Mcp-Session-Id': 'test-session' } });
    if (payload.method === 'notifications/initialized') return new Response(null, { status: 202 });
    assert.equal(payload.params?.name, 'list_completed_tasks_by_date');
    const search = payload.params?.arguments?.search;
    const startDate = search?.startDate ?? '';
    const endDate = search?.endDate ?? '';
    ranges.push({ startDate, endDate });
    const start = Date.parse(startDate);
    const end = Date.parse(endDate);
    const matching = tasks.filter(task => {
      const completed = Date.parse(task.completedTime);
      return completed >= start && completed <= end;
    });
    // Simulate TickTick's unpaginated response cap: newer records are silently omitted.
    return Response.json({ jsonrpc: '2.0', id: payload.id, result: { structuredContent: { result: matching.slice(0, 200) } } });
  };

  const response = await worker.fetch(request('/calendar/completed?projectIds=life&timeZone=Europe%2FMoscow'), f.env);
  assert.equal(response.status, 200);
  const body = await response.json() as { items: { id: string }[] };
  assert.equal(body.items.length, 250);
  assert.equal(new Set(body.items.map(task => task.id)).size, 250);
  assert.ok(ranges.length > 1, 'history request is split into date subranges after reaching the cap');
  assert.ok(ranges.some(range => range.startDate > '1970-01-01T00:00:00Z'));
});
test('OAuth state одноразовый, просроченный и чужой state не дают доступ', async () => {
  const f = fixture();
  const response = await worker.fetch(request('/authorize', 'POST'), f.env);
  assert.equal(response.status, 200);
  const data = (await response.json()) as { url: string };
  const state = new URL(data.url).searchParams.get('state')!;
  assert.match(state, /^[a-f0-9]{64}\.[a-f0-9]{64}$/);
  assert.equal(
    new URL(data.url).searchParams.get('scope'),
    'tasks:read tasks:write',
  );
  assert.equal(
    (
      await worker.fetch(
        new Request(
          `https://bridge.example/callback?state=${'a'.repeat(64)}.wrong&code=x`,
        ),
        f.env,
      )
    ).status,
    400,
  );
  const pending = f.entries.get('pending') as {
    state: string;
    expires: number;
    callback: string;
  };
  f.entries.set('pending', { ...pending, expires: 0 });
  assert.equal(
    (
      await worker.fetch(
        new Request(`https://bridge.example/callback?state=${state}&code=x`),
        f.env,
      )
    ).status,
    400,
  );
});
test('OAuth сохраняет токен только на сервере и возвращает статус без секрета', async (t) => {
  const f = fixture();
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://ticktick.com/oauth/token');
    assert.match(
      String((init?.headers as Record<string, string>).Authorization),
      /^Basic /,
    );
    return Response.json({
      access_token: 'provider-token',
      refresh_token: 'refresh',
      expires_in: 3600,
    });
  };
  const begin = await worker.fetch(request('/authorize', 'POST'), f.env);
  const { url } = (await begin.json()) as { url: string };
  const state = new URL(url).searchParams.get('state');
  const response = await worker.fetch(
    new Request(`https://bridge.example/callback?state=${state}&code=code`),
    f.env,
  );
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get('location'),
    'https://app.example/life/#ticktick=connected',
  );
  assert.ok(f.entries.has('token'));
  assert.equal(f.entries.has('pending'), false);
  assert.equal(
    (
      await worker.fetch(
        new Request(`https://bridge.example/callback?state=${state}&code=code`),
        f.env,
      )
    ).status,
    400,
  );
  const status = await worker.fetch(request('/status'), f.env);
  assert.deepEqual(await status.json(), { connected: true });
  await worker.fetch(request('/disconnect', 'POST'), f.env);
  assert.equal(f.entries.has('token'), false);
});
test('сервер останавливает повторное создание и восстанавливает подтверждённую задачу', async (t) => {
  const f = fixture();
  await f.storage.put('token', {
    access_token: 'provider-token',
    expiresAt: Date.now() + 3600000,
  });
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let created = 0;
  const task = {
    id: 'remote-1',
    title: 'Шаг',
    projectId: 'life',
    content: 'Заметки\n\n— PLAY YOUR LIFE —\n[PYL:local-1]',
  };
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/data'))
      return Response.json({ tasks: created ? [task] : [] });
    if (path.endsWith('/task/remote-1')) return Response.json(task);
    if (init?.method === 'POST') {
      created++;
      return Response.json(task);
    }
    throw new Error('Unexpected request');
  };
  const payload = {
    localId: 'local-1',
    title: 'Шаг',
    content: 'Заметки',
    projectId: 'life',
  };
  assert.equal(
    (await worker.fetch(request('/create', 'POST', payload), f.env)).status,
    200,
  );
  assert.equal(
    (await worker.fetch(request('/create', 'POST', payload), f.env)).status,
    200,
  );
  assert.equal(created, 1);
  await f.storage.put('task:life:local-1', { pending: true });
  assert.equal(
    (await worker.fetch(request('/create', 'POST', payload), f.env)).status,
    200,
  );
  assert.equal(created, 1);
});
test('одинаковый operation ID возвращает подтверждённый результат без повторной записи', async (t) => {
  const f = fixture();
  await f.storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let creates = 0;
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/data')) return Response.json({ tasks: [] });
    if (init?.method === 'POST') {
      creates++;
      return Response.json({ id: 'remote-idempotent', title: 'Одна запись' });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  const payload = { localId: 'local-idempotent', title: 'Одна запись', content: '', projectId: 'life' };
  const first = await worker.fetch(request('/create', 'POST', payload, 'op-test-idempotent-1'), f.env);
  const second = await worker.fetch(request('/create', 'POST', payload, 'op-test-idempotent-1'), f.env);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(await first.json(), await second.json());
  assert.equal(creates, 1);
  assert.equal((await second.headers.get('X-Idempotent-Replay')), '1');
});
test('восстановление по PYL-маркеру не привязывает изменённую или неоднозначную копию', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const originalTask = {
    id: 'remote-1',
    title: 'Шаг',
    projectId: 'life',
    content: 'Заметки\n\n— PLAY YOUR LIFE —\n[PYL:local-1]',
  };
  const candidateSets = [
    [{ ...originalTask, title: 'Шаг в понедельник' }],
    [{ ...originalTask, content: 'Другие заметки\n\n— PLAY YOUR LIFE —\n[PYL:local-1]' }],
    [{ ...originalTask, dueDate: '2026-12-27T19:00:00+0300' }],
    [originalTask, { ...originalTask, content: 'Заметки\n\n— PLAY YOUR LIFE —\n\\[PYL:local-1\\]', id: 'escaped' }],
    [originalTask, { ...originalTask, id: 'remote-2' }],
  ];
  for (const candidates of candidateSets) {
    const f = fixture();
    await f.storage.put('token', {
      access_token: 'provider-token',
      expiresAt: Date.now() + 3600000,
    });
    const pending = { pending: true, at: Date.now() };
    await f.storage.put('task:life:local-1', pending);
    let creates = 0;
    globalThis.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/data')) return Response.json({ tasks: candidates });
      if (init?.method === 'POST') {
        creates++;
        return Response.json({ id: 'remote-new' });
      }
      throw new Error(`Unexpected request: ${path}`);
    };
    const response = await worker.fetch(request('/create', 'POST', {
      localId: 'local-1',
      title: 'Шаг',
      content: 'Заметки',
      projectId: 'life',
    }), f.env);
    assert.equal(response.status, 409);
    assert.equal(creates, 0, 'не создаёт ещё одну копию и не выбирает связь автоматически');
    assert.deepEqual(f.entries.get('task:life:local-1'), pending);
  }
});
test('неподтверждённое создание не повторяется после сетевой ошибки', async (t) => {
  const f = fixture();
  await f.storage.put('token', {
    access_token: 'provider-token',
    expiresAt: Date.now() + 3600000,
  });
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let attempted = 0;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith('/data')) return Response.json({ tasks: [] });
    attempted++;
    throw new Error('Network failed');
  };
  const payload = {
    localId: 'local-1',
    title: 'Шаг',
    content: 'Заметки',
    projectId: 'life',
  };
  assert.equal(
    (await worker.fetch(request('/create', 'POST', payload), f.env)).status,
    500,
  );
  assert.equal(
    (await worker.fetch(request('/create', 'POST', payload), f.env)).status,
    409,
  );
  assert.equal(attempted, 1);
});

test('повтор запроса завершает только подтверждённое наступление серии TickTick', async t => {
  const { storage, env } = fixture();
  await storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const expected = { startDate: '2026-12-18T06:00:00+0000', dueDate: null, repeatFlag: 'RRULE:FREQ=DAILY' };
  let completionCalls = 0;
  let advanced = true;
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/complete') && init?.method === 'POST') {
      completionCalls++;
      return new Response(null, { status: 204 });
    }
    return Response.json({ ...expected, status: 0, startDate: advanced ? '2026-12-19T06:00:00+0000' : expected.startDate });
  };
  const path = '/api/project/list/task/series/complete-occurrence';
  const complete = () => worker.fetch(request(path, 'POST', expected), env);
  assert.equal((await complete()).status, 409);
  assert.equal(completionCalls, 0);
  advanced = false;
  const responses = await Promise.all([complete(), complete()]);
  assert.deepEqual(responses.map(response => response.status), [204, 204]);
  assert.equal(completionCalls, 1);
});

test('восстановление истории ограничено выбранной датой, не блокирует настройки, одинаковые запросы объединяются', { timeout: 5000 }, async (t) => {
  const f = fixture();
  f.env.TICKTICK_MCP_URL = 'https://mcp.example/';
  await f.storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  let calls = 0;
  let requestedStart = '';
  globalThis.fetch = async (_input, init) => {
    const payload = JSON.parse(String(init?.body));
    if (payload.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: 1, result: {} });
    if (payload.method === 'notifications/initialized') return new Response(null, { status: 202 });
    calls++;
    requestedStart = payload.params.arguments.search.startDate;
    entered();
    await gate;
    return Response.json({ jsonrpc: '2.0', id: 2, result: { structuredContent: { result: [{ id: 'done', projectId: 'life', title: 'История', status: 2 }] } } });
  };
  const path = '/calendar/completed?projectIds=life&timeZone=Europe%2FMoscow&startDate=2026-09-30T21%3A00%3A00Z&fresh=1';
  const first = worker.fetch(request(path), f.env);
  await started;
  const second = worker.fetch(request(path), f.env);
  try {
    const current = await worker.fetch(request('/settings'), f.env);
    const settings = await current.json() as { revision: number };
    const saved = await worker.fetch(request('/settings', 'PUT', {
      ...settings, sphereLists: { health: 'life' }, auto: true, deleteRemote: false, links: {}, dismissed: [],
    }), f.env);
    assert.equal(saved.status, 200);
    assert.equal((await saved.json() as { revision: number }).revision, settings.revision + 1);
    assert.equal(requestedStart, '2026-09-30T21:00:00.000Z');
  } finally { release(); }
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 200);
  assert.equal(calls, 1, 'долгий запрос истории общий для двух устройств');
  // Запрос второго устройства может пройти авторизацию после записи ответа первого.
  const burst = await worker.fetch(request(path), f.env);
  assert.equal(burst.status, 200);
  assert.equal(calls, 1, 'повторный свежий запрос в коротком всплеске использует тот же результат');
  const cache = await f.storage.get<{ key: string; fetchedAt: number; fresh: boolean; items: unknown[] }>('completedCalendarRecoveryHistory');
  assert.ok(cache);
  await f.storage.put('completedCalendarRecoveryHistory', { ...cache, fetchedAt: Date.now() - 3000 });
  assert.equal((await worker.fetch(request(path), f.env)).status, 200);
  assert.equal(calls, 2, 'после короткой паузы свежий запрос действительно обновляет историю');
  const invalid = await worker.fetch(request('/calendar/completed?projectIds=life&startDate=invalid'), f.env);
  assert.equal(invalid.status, 400);
});

test('выход из TickTick во время чтения архива не возвращает историю прежнего аккаунта', { timeout: 5000 }, async (t) => {
  const f = fixture();
  f.env.TICKTICK_MCP_URL = 'https://mcp.example/';
  await f.storage.put('token', { access_token: 'provider-token', expiresAt: Date.now() + 3600000 });
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  globalThis.fetch = async (_input, init) => {
    const payload = JSON.parse(String(init?.body));
    if (payload.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: 1, result: {} });
    if (payload.method === 'notifications/initialized') return new Response(null, { status: 202 });
    entered(); await gate;
    return Response.json({ jsonrpc: '2.0', id: 2, result: { structuredContent: { result: [{ id: 'private', projectId: 'life', title: 'Старая игра', status: 2 }] } } });
  };
  const history = worker.fetch(request('/calendar/completed?projectIds=life'), f.env);
  await started;
  try {
    const disconnected = await worker.fetch(request('/disconnect', 'POST'), f.env);
    assert.equal(disconnected.status, 200);
  } finally { release(); }
  const rejected = await history;
  assert.equal(rejected.status, 409);
  assert.equal(f.entries.has('completedCalendarHistory'), false);
  assert.equal(f.entries.has('completedCalendarRecoveryHistory'), false);
});
