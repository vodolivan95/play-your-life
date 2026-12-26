import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { newAccountGame } from '../src/accountGame.ts';
import { saveGoal } from '../src/planning.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';

const url = 'http://127.0.0.1:5182/';
const native = process.argv.includes('--android');
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5182', '--strictPort'],
  { stdio: 'ignore', env: { ...process.env, VITE_ANDROID_APP: String(native) } });
let browser;
try {
  let ready = false;
  for (const deadline = Date.now() + 30000; Date.now() < deadline && server.exitCode === null;) {
    try { ready = (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* wait for dev server */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready);
  await mkdir('work/task-alerts', { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  await testRemoteCompletion(browser);
  for (const width of [384, 320, 412, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: width === 320 ? 620 : width === 412 ? 883 : 824 }, isMobile: width < 500, hasTouch: width < 500, timezoneId: 'Europe/Moscow' });
    await context.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    const early = width === 412;
    const now = new Date(early ? '2026-12-22T10:15:01+03:00' : '2026-12-22T10:30:01+03:00');
    let seed = newAccountGame('Проверка');
    seed.profile.onboardingComplete = true;
    seed = saveGoal(seed, { name: 'Презентация для клиента', sphere: 'career', target: 100, reward: 100 });
    seed.goals.at(-1).stages = [{ id: 'step', name: 'Подготовка слайдов', status: 'active' }];
    const [priority, label, color] = {
      320: ['low', 'Низкий', '#20d887'], 384: ['high', 'Высокий', '#ff9d49'],
      412: ['high', 'Критичный', '#ff5b78'], 1280: ['normal', 'Средний', '#ffdb44']
    }[width];
    seed = saveCustomQuest(seed, { name: 'Подготовить презентацию', sphere: 'career', difficulty: 'Micro',
      priority, planning: { urgent: early }, stageId: 'step', goalId: seed.goals.at(-1).id, notes: 'Собрать цифры за квартал и добавить график продаж'
        + (early ? '.\nПроверить динамику по регионам, сверить отчёт с аналитиком и согласовать выводы с командой.'.repeat(12) + ' Финальная проверка.' : ''),
      startsAt: '2026-12-22T07:30:00Z', dueAt: '2026-12-22T09:00:00Z', details: early ? { reminders: [15] } : width === 320 ? { reminders: [0] } : undefined }, 'local');
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    if (width === 412) {
      const session = await context.newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 28, bottom: 32 } });
    }
    await page.clock.install({ time: now });
    await page.addInitScript(({ state, native }) => {
      if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1', state);
      window.pulses = [];
      navigator.vibrate = pattern => { window.pulses.push(pattern); return true; };
      if (native) window.addEventListener('load', () => {
        const channel = new MessageChannel();
        window.commands = [];
        channel.port1.onmessage = event => {
          const message = JSON.parse(event.data);
          window.commands.push(message);
          if (message.type === 'alarm-sync') window.alarm = message.items[0];
          if (message.type === 'alarm-resolve') window.sendAlarms('local', []);
        };
        window.sendAlarms = (owner, active) => channel.port1.postMessage(JSON.stringify({ type: 'alarms', owner, active }));
        window.dispatchEvent(new MessageEvent('message', { data: 'pyl-native-v1', ports: [channel.port2] }));
      });
    }, { state: JSON.stringify(seed), native });
    await page.goto(url + '?local-preview=1');
    const card = page.locator('dialog.pyl-alarm[open]');
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('play-your-life-v1')));
    if (native) {
      await page.waitForFunction(() => window.alarm);
      const synced = await page.evaluate(() => window.commands.filter(c => c.type === 'alarm-sync').at(-1).items);
      assert.equal(synced.length, 1);
      assert.equal(synced[0].at, now.getTime() - 1000);
      await page.evaluate(() => {
        const item = { key: window.alarm.key, token: 'abc' };
        window.sendAlarms('other', [{ ...item, command: 'finish' }]);
        window.sendAlarms('local', [item]);
      });
    }
    await card.waitFor();
    assert.match(await card.textContent(), /Сегодня, 10:30 – 12:00/);
    await card.getByText('Презентация для клиента', { exact: true }).waitFor();
    await card.getByText('Подготовка слайдов', { exact: true }).waitFor();
    await card.getByText(label, { exact: true }).waitFor();
    const priorityTag = card.locator('.pyl-alarm-priority');
    assert.ok(await priorityTag.evaluate((tag, hex) => {
      const expected = 'rgb(' + hex.slice(1).match(/../g).map(n => parseInt(n, 16)).join(', ') + ')';
      return getComputedStyle(tag).borderTopColor === expected && getComputedStyle(tag.querySelector('svg')).fill === expected;
    }, color));
    await card.getByText(/Карьера и бизнес/).waitFor();
    await card.getByText(/Собрать цифры за квартал/).waitFor();
    if (native) {
      assert.equal(await page.evaluate(() => window.alarm.priority), label);
      assert.equal(await page.evaluate(() => window.alarm.priorityColor), color);
      assert.equal(await page.evaluate(() => window.alarm.stage), 'Подготовка слайдов');
      assert.match(await page.evaluate(() => window.alarm.description), /график продаж/);
    }
    await page.screenshot({ animations: 'disabled', path: 'work/task-alerts/' + width + '.png' });
    assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().bottom <= innerHeight));
    if (width === 412) assert.ok(await card.evaluate(node => node.getBoundingClientRect().bottom <= innerHeight - 32));
    if (early) {
      await card.getByText('Развернуть', { exact: true }).click();
      const notes = card.locator('.pyl-alarm-notes');
      assert.ok((await notes.textContent()).endsWith('Финальная проверка.'));
      assert.ok(await notes.evaluate(el => el.clientHeight > 500));
      assert.ok(await card.locator('.pyl-alarm-actions').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight - 32));
      await page.screenshot({ animations: 'disabled', path: 'work/task-alerts/412-expanded.png' });
      await card.getByText('Свернуть', { exact: true }).click();
      await card.getByRole('button', { name: 'Завершить' }).click();
      await card.getByRole('alert').waitFor();
      assert.ok(!(await saved()).quests[0].done);
    }
    if (native) {
      await page.evaluate(() => {
        const stale = { key: window.alarm.key + 'moved', token: 'old', command: 'finish' };
        window.sendAlarms('local', [stale]);
      });
      await page.waitForFunction(() => window.commands.some(c => c.token === 'old'));
      assert.ok(!(await saved()).quests[0].done);
      await page.evaluate(action => {
        const cmd = [{ key: window.alarm.key, token: 'new', command: action }];
        window.sendAlarms('local', cmd);
        window.sendAlarms('local', cmd);
      }, width === 320 ? 'finish' : 'focus');
    } else {
      assert.deepEqual(await page.evaluate(() => window.pulses), [[220, 100, 300]]);
      await card.getByText('Отсрочка').click();
      await card.getByText('5 мин', { exact: true }).click();
      await card.waitFor({ state: 'hidden' });
      await page.reload();
      await page.locator('.mobile-nav, main').first().waitFor({ state: 'attached' });
      await page.clock.fastForward(301000);
      await card.waitFor();
      await card.getByRole('button', { name: width === 320 ? 'Завершить' : 'Фокус' }).click();
    }
    const stopwatch = width === 1280;
    if (width !== 320) {
      const focus = page.locator('dialog.rf-dialog[open]');
      await focus.waitFor();
      assert.ok(!(await saved()).focusSession, 'Таймер ждёт нажатия «Начать»');
      assert.equal(await focus.getByLabel('Минуты помо', { exact: true }).inputValue(), '25');
      const capture = async view => {
        assert.ok(await focus.evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.screenshot({ animations: 'disabled', path: 'work/task-alerts/' + width + '-' + view + '.png' });
      };
      await capture('pomo');
      await focus.getByText('Секундомер', { exact: true }).click();
      await focus.getByText('00:00', { exact: true }).waitFor();
      await capture('stopwatch');
      const estimate = focus.getByRole('button', { name: 'Оценка', exact: true });
      await estimate.click();
      await focus.getByLabel('Количество помидоров', { exact: true }).fill('2');
      await focus.getByText('2 × 25 мин = 50 мин').waitFor();
      await capture('count');
      await focus.getByText('ОК', { exact: true }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('play-your-life-v1')).quests[0].estimateMinutes === 50);
      await estimate.click();
      await focus.getByText('Предполагаемая длительность').click();
      await focus.getByLabel('Часы', { exact: true }).fill('1');
      await focus.getByLabel('Минуты оценки', { exact: true }).fill('30');
      await capture('duration');
      await focus.getByText(stopwatch ? 'Отмена' : 'ОК', { exact: true }).click();
      if (!stopwatch) {
        await focus.getByText('Помо', { exact: true }).click();
        await focus.getByLabel('Увеличить — Минуты помо').click();
      }
      assert.ok(!(await saved()).focusSession);
      await focus.getByRole('button', { name: 'Начать', exact: true }).click();
    }
    if (native) {
      await page.waitForFunction(() => window.commands.some(c => c.token === 'new'));
      assert.equal(await page.evaluate(() => window.commands.filter(c => c.token === 'new').length), 1);
    }
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      return state.quests[0].done || !!state.focusSession;
    });
    const result = await saved();
    if (width === 320) assert.ok(result.quests[0].done);
    else {
      assert.equal(result.focusSession.taskId, seed.quests[0].id);
      assert.equal(result.quests[0].estimateMinutes, stopwatch ? 50 : 90);
      if (stopwatch) assert.equal(result.focusSession.mode, 'stopwatch');
      else assert.equal(result.focusSession.plannedSeconds, 26 * 60);
      assert.ok(!result.quests[0].done);
    }
    assert.equal(result.quests[0].startsAt, seed.quests[0].startsAt);
    if (native && width === 384) {
      await page.evaluate(() => window.sendAlarms('local', [{ key: window.alarm.key, token: 'time', command: 'plan' }]));
      const start = page.getByLabel('Время начала', { exact: true });
      await start.waitFor();
      await page.waitForFunction(() => {
        const bounds = document.querySelector('.twin-dates')?.getBoundingClientRect();
        return bounds && bounds.top >= 0 && bounds.top < innerHeight;
      });
      const signal = page.getByRole('button', { name: 'В момент начала', exact: true });
      assert.equal(await signal.getAttribute('aria-pressed'), 'true');
      await page.getByText(/Сигнал в 10:30 включён автоматически/).waitFor();
      await page.getByRole('button', { name: 'Разрешить уведомления' }).waitFor();
      await start.fill('10:45');
      await page.waitForFunction(() => window.alarm?.at === Date.parse('2026-12-22T10:45:00+03:00'));
      await signal.click();
      await page.waitForFunction(() => window.commands.filter(c => c.type === 'alarm-sync').at(-1).items.length === 0);
      assert.deepEqual((await saved()).quests[0].details.reminders, []);
      await start.fill('10:50');
      assert.equal(await signal.getAttribute('aria-pressed'), 'false');
      await signal.click();
      await page.waitForFunction(() => window.alarm?.at === Date.parse('2026-12-22T10:50:00+03:00'));
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(width, native ? 'Android bridge' : 'web', 'OK');
  }
} finally {
  await browser?.close();
  server.kill();
}

async function testRemoteCompletion(browser) {
  const owner = 'notification-test';
  const now = new Date('2026-12-22T10:30:01+03:00');
  const draft = newAccountGame('Проверка');
  const start = '2026-12-22T07:30:00Z';
  let seeded = saveCustomQuest(draft, { name: 'Уже выполнена на сайте', sphere: 'career', difficulty: 'Micro', startsAt: start }, owner, 'remote-complete');
  seeded = saveCustomQuest(seeded, { name: 'Оставить активной', sphere: 'career', difficulty: 'Micro', startsAt: start }, owner, 'still-active');
  const completed = { ...seeded, quests: seeded.quests.map(task => task.id === 'remote-complete' ? { ...task, done: true } : task) };
  const makeTag = id => owner + JSON.stringify([id, start, null, 0]);
  const tag = makeTag('remote-complete');
  const keep = makeTag('still-active');
  const obsoleteFromEarlierSession = makeTag('archived-earlier');
  const unrelated = owner + 'marketing';
  const otherOwner = 'other-' + tag;
  for (const serviceWorker of native ? [false] : [true, false]) {
    const context = await browser.newContext({ timezoneId: 'Europe/Moscow' });
    await context.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    try {
      const page = await context.newPage();
      await page.clock.install({ time: now });
      await page.addInitScript(({ seeded, owner, tag, obsoleteFromEarlierSession, unrelated, otherOwner, native, serviceWorker }) => {
        window.notificationSeed = seeded;
        window.notificationOwner = owner;
        window.notificationConfirmed = !serviceWorker;
        window.closedTags = [];
        window.shownTags = [];
        const delivered = new Map();
        const note = t => ({ tag: t, close() { window.closedTags.push(t); delivered.delete(t); } });
        for (const t of [obsoleteFromEarlierSession, unrelated, otherOwner]) delivered.set(t, note(t));
        window.listTags = () => [...delivered.keys()];
        const registration = {
          async showNotification(_title, options) {
            if (options.tag === tag && !window.releaseDelayedNotification)
              await new Promise(resolve => { window.releaseDelayedNotification = resolve; });
            delivered.set(options.tag, note(options.tag));
            window.shownTags.push(options.tag);
          },
          async getNotifications() {
            // Намеренно возвращаем весь список, даже когда передан tag.
            return [...delivered.values()];
          },
        };
        Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => serviceWorker ? registration : undefined });
        window.Notification = class extends EventTarget {
          static permission = 'granted';
          constructor(_title, options) {
            super();
            this.tag = options.tag;
            delivered.set(this.tag, this);
          }
          close() {
            window.closedTags.push(this.tag);
            delivered.delete(this.tag);
            this.dispatchEvent(new Event('close'));
          }
        };
        if (native) window.addEventListener('load', () => {
          const channel = new MessageChannel();
          window.nativeSchedules = [];
          channel.port1.onmessage = event => {
            const message = JSON.parse(event.data);
            if (message.type !== 'alarm-sync') return;
            window.nativeSchedules.push(message);
            channel.port1.postMessage(JSON.stringify({ type: 'alarms', owner, active: message.items.map(item => ({ key: item.key, token: item.key })) }));
          };
          window.dispatchEvent(new MessageEvent('message', { data: 'pyl-native-v1', ports: [channel.port2] }));
        });
      }, { seeded, owner, tag, obsoleteFromEarlierSession, unrelated, otherOwner, native, serviceWorker });
      await page.goto(url + 'tests/fixtures/task-alert-state.html');
      await page.waitForFunction(() => !!window.receiveTaskAlertSnapshot);
      if (native) await page.waitForFunction(() => window.nativeSchedules?.at(-1)?.items.length === 2);
      else if (serviceWorker) {
        await page.waitForFunction(keep => window.releaseDelayedNotification && window.listTags().includes(keep), keep);
        assert.ok((await page.evaluate(() => window.listTags())).includes(obsoleteFromEarlierSession),
          'Неподтверждённое состояние не отменяет уведомление прошлой сессии');
        await page.evaluate(() => window.confirmTaskAlertSnapshot());
        await page.waitForFunction(tag => window.closedTags.includes(tag), obsoleteFromEarlierSession);
      } else await page.waitForFunction(tags => tags.every(t => window.listTags().includes(t)), [tag, keep]);

      // Имитация снимка облака после восстановления подключения на получателе.
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      if (native) assert.equal((await page.evaluate(() => window.nativeSchedules.at(-1))).items.length, 2);
      else assert.ok((await page.evaluate(() => window.listTags())).includes(keep));
      await context.setOffline(false);
      await page.waitForFunction(() => navigator.onLine);
      await page.evaluate(snapshot => window.receiveTaskAlertSnapshot(snapshot), completed);
      await page.waitForFunction(() => document.querySelector('.pyl-alarm-title')?.textContent === 'Оставить активной');
      if (native) {
        await page.waitForFunction(() => window.nativeSchedules.at(-1)?.items.length === 1);
        assert.equal((await page.evaluate(() => window.nativeSchedules.at(-1))).items[0].taskId, 'still-active');
        continue;
      }
      if (serviceWorker) {
        // Пока первый системный показ не завершился, снимок снова восстановил ту же задачу.
        await page.evaluate(snapshot => window.receiveTaskAlertSnapshot(snapshot), seeded);
        await page.waitForFunction(() => document.querySelector('.pyl-alarm-title')?.textContent === 'Уже выполнена на сайте');
        await page.evaluate(() => { window.releaseDelayedNotification(); });
        await page.waitForFunction(tag => window.shownTags.filter(value => value === tag).length >= 2, tag);
        assert.ok(!(await page.evaluate(() => window.closedTags)).includes(tag));
        await page.evaluate(snapshot => window.receiveTaskAlertSnapshot(snapshot), completed);
        await page.waitForFunction(() => document.querySelector('.pyl-alarm-title')?.textContent === 'Оставить активной');
      }
      await page.waitForFunction(tag => window.closedTags.includes(tag) && !window.listTags().includes(tag), tag);
      const left = await page.evaluate(() => window.listTags());
      assert.ok([keep, unrelated, otherOwner].every(t => left.includes(t)));
    } finally { await context.close(); }
  }
}
