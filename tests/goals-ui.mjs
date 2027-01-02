import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
await mkdir('work/goal-redesign', { recursive: true });
const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    '--host',
    '127.0.0.1',
    '--port',
    '5176',
    '--strictPort',
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
let browser;
try {
  let output = '';
  server.stdout.on('data', (d) => {
    output += String(d);
  });
  server.stderr.on('data', (d) => {
    output += String(d);
  });
  let ready = false;
  for (let i = 0; i < 100 && server.exitCode === null; i++) {
    try {
      ready = (
        await fetch('http://127.0.0.1:5176/', {
          signal: AbortSignal.timeout(1000),
        })
      ).ok;
    } catch {
      /* Starting. */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, output);
  browser = await chromium.launch({
    executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  for (const width of [1440, 768, 390, 360]) {
    const context = await browser.newContext({
      viewport: { width, height: width < 600 ? 844 : 1100 },
      isMobile: width < 600,
      hasTouch: width < 600,
      timezoneId: 'Europe/Moscow',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:5176/');
    const ids = await page.evaluate(async () => {
      const { newAccountGame } = await import('/src/accountGame.ts');
      const { saveGoal, saveStage, saveTask } = await import(
        '/src/planning.ts'
      );
      let s = newAccountGame('Тестовый игрок');
      s.profile.onboardingComplete = true;
      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 1000, 400);
      grad.addColorStop(0, '#137bcc');
      grad.addColorStop(1, '#e19a63');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1000, 400);
      s = saveGoal(s, {
        name: 'Достичь уровня B2',
        sphere: 'english',
        target: 100,
        reward: 200,
        description: 'Реальное описание тестовой цели',
        achievementTitle: 'Трофей родительской цели',
        image: canvas.toDataURL('image/jpeg'),
        progressMode: 'tasks',
      });
      const id = s.goals.at(-1).id;
      s = saveStage(s, id, {
        name: 'База A1–A2',
        description: 'Изучить основы',
        status: 'active',
        completionMode: 'tasks',
      });
      s = saveStage(s, id, {
        name: 'Разговорная практика',
        description: 'Говорить увереннее',
        status: 'planned',
        completionMode: 'manual',
        startsAt: new Date(Date.now() - 86400000 * 5).toISOString(),
        dueAt: new Date(Date.now() + 86400000 * 30).toISOString(),
        notes: 'Мои заметки',
      });
      s = saveStage(s, id, {
        name: 'Подготовка к B2',
        status: 'locked',
        completionMode: 'tasks',
      });
      const [a, b, c] = s.goals.at(-1).stages.map((x) => x.id);
      s = saveTask(s, {
        name: 'Выучить слова',
        sphere: 'english',
        difficulty: 'Micro',
        goalId: id,
        stageId: a,
        notes: 'Список новых слов',
        targetValue: 2,
        currentValue: 0,
        unit: 'слова',
      });
      s = saveTask(s, {
        name: 'Повторить слова',
        sphere: 'english',
        difficulty: 'Micro',
        goalId: id,
        stageId: a,
        required: false,
      });
      s = saveTask(s, {
        name: 'Посмотреть фильм',
        sphere: 'english',
        difficulty: 'Simple',
        goalId: id,
        stageId: b,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      });
      const { toggleMonthlyFocus } = await import('/src/monthlyFocus.ts');
      for (const name of ['Завершённый проект', 'Завершённый главный проект']) {
        s = saveGoal(s, { name, sphere: 'sport', target: 100, reward: 100, progressMode: 'manual' });
        s.goals.at(-1).current = 100;
      }
      s = toggleMonthlyFocus(s, s.goals.at(-1).id);
      s = saveGoal(s, { name: 'Мои подписки', sphere: 'sport', target: 100, reward: 100, progressMode: 'manual' });
      s = saveGoal(s, {
        name: 'Сохранённые 68 процентов',
        sphere: 'sport',
        target: 100,
        reward: 100,
        progressMode: 'manual',
      });
      s.goals.at(-1).current = 68;
      localStorage.setItem('play-your-life-v1', JSON.stringify(s));
      const stageDates = s.goals
        .find((g) => g.id === id)
        .stages.find((x) => x.id === b);
      return {
        id,
        a,
        b,
        c,
        manual: s.goals.at(-1).id,
        startsAt: stageDates.startsAt,
        dueAt: stageDates.dueAt,
      };
    });
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await page.evaluate(() => { location.hash = '#goals'; });
    const projectTab = async name => {
      if (width < 600) await page.getByRole('combobox', { name: 'Статус проекта', exact: true }).selectOption({ label: name });
      else await page.locator('.goal-tabs').getByRole('button', { name, exact: true }).click();
    };
    const cards = page.locator('.gl-card .goal-title-link');
    await projectTab('Все');
    assert.deepEqual((await cards.allTextContents()).sort(), ['Достичь уровня B2', 'Сохранённые 68 процентов']);
    await projectTab('Завершённые');
    assert.deepEqual((await cards.allTextContents()).sort(), ['Завершённый главный проект', 'Завершённый проект']);
    const activeTile = page.getByRole('button', { name: /Активные проекты/ });
    assert.equal(await activeTile.locator('b').textContent(), '2');
    await activeTile.click();
    assert.deepEqual((await cards.allTextContents()).sort(), ['Достичь уровня B2', 'Сохранённые 68 процентов']);
    assert.equal(await cards.filter({ hasText: 'Завершённый' }).count(), 0);
    await page.getByRole('button', { name: 'Быстрая задача', exact: true }).click();
    const quickTask = page.getByRole('dialog', { name: 'Быстрая задача' });
    await quickTask.getByRole('button', { name: 'Закрыть' }).click();
    await page.getByRole('button', { name: 'Новый проект', exact: true }).click();
    const createProject = page.getByRole('dialog', { name: 'Создание проекта' });
    await createProject.getByRole('button', { name: 'Закрыть' }).click();
    const firstProject = page.locator('.gl-card').filter({ hasText: 'Достичь уровня B2' });
    await firstProject.getByRole('button', { name: 'Разговорная практика', exact: true }).click();
    await page.waitForURL(url => url.hash.endsWith('/stages/' + ids.b));
    await page.evaluate(() => { location.hash = '#goals'; });
    if (width < 600) await page.getByRole('button', { name: 'Показать поиск проектов' }).click();
    const search = page.getByRole('searchbox', { name: 'Поиск проектов' });
    await search.fill('68 процентов');
    assert.deepEqual(await cards.allTextContents(), ['Сохранённые 68 процентов']);
    await search.fill('');
    if (width < 600) await page.getByRole('button', { name: 'Показать поиск проектов' }).click();
    await page.getByLabel('Сортировка проектов').selectOption('progress');
    const view = page.getByLabel('Вид проектов');
    await view.selectOption('list');
    await page.locator('.gl-view-list').waitFor();
    await view.selectOption('board');
    assert.equal(await page.locator('.gl-board-lane').count(), 3);
    assert.equal(await cards.filter({ hasText: 'Мои подписки' }).count(), 0);
    await projectTab('Постоянные');
    assert.deepEqual(await cards.allTextContents(), ['Мои подписки']);
    await view.selectOption('cards');
    await projectTab('Активные');
    const monthly = page.getByRole('button', { name: /Главные проекты месяца/ });
    await monthly.click();
    assert.equal(await monthly.getAttribute('aria-expanded'), 'true');
    await monthly.click();
    assert.equal(await monthly.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: /Открытые задачи/ }).click();
    await page.getByRole('heading', { name: /Проекты с открытыми задачами/ }).waitFor();
    await projectTab('Активные');
    const topbar = page.locator('.gl-topbar');
    const heading = await topbar.getByRole('heading', { name: 'Проекты' }).boundingBox();
    const create = await topbar.getByRole('button', { name: 'Новый проект' }).boundingBox();
    assert.ok(heading && create && heading.y < create.y + create.height && create.y < heading.y + heading.height);
    if (width === 1440 || width === 390) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `work/goal-redesign/projects-overview-${width}.png`, fullPage: true });
    }
    if (width < 600) {
      const stats = page.locator('.gl-overview-summary');
      assert.equal(await stats.locator(':scope > .gl-summary .gl-tile').count(), 4);
      const statsToggle = stats.getByRole('button', { name: 'Статистика проектов' });
      await statsToggle.click();
      assert.equal(await stats.locator('#gl-stats-extra .gl-tile:visible').count(), 3);
      await statsToggle.click();
      const sphere = page.getByLabel('Сфера проекта', { exact: true });
      assert.equal(await sphere.locator('option').count(), 13);
      await sphere.selectOption({ label: 'Спорт' });
      assert.deepEqual(await cards.allTextContents(), ['Сохранённые 68 процентов']);
      await sphere.selectOption({ label: 'Все сферы' });
      for (const testWidth of [320, 412, width]) {
        await page.setViewportSize({ width: testWidth, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'Мобильные фильтры не должны расширять страницу');
        assert.ok(await page.getByRole('combobox', { name: 'Статус проекта', exact: true }).isVisible());
      }
      const englishCard = page.locator('.gl-card').filter({ hasText: 'Достичь уровня B2' });
      const open = englishCard.getByRole('button', { name: 'Открыть проект', exact: true });
      await open.click();
      await page.waitForURL(url => url.hash.includes(ids.id));
    } else {
      await page.evaluate((id) => {
        location.hash = `/goals/${id}`;
      }, ids.id);
    }
    const workspace = page.locator('.gw-workspace');
    await workspace.waitFor();
    const tabs = workspace.locator('.gw-tabs');
    await workspace
      .getByRole('button', { name: 'Изменить обложку проекта' })
      .click();
    const coverEditor = page.locator('dialog[open]').filter({
      has: page.getByRole('heading', { name: 'Настроить проект', exact: true }),
    });
    const photo = await page.evaluate(
      (id) =>
        JSON.parse(localStorage.getItem('play-your-life-v1'))
          .goals.find((g) => g.id === id)
          .image.split(',')[1],
      ids.id,
    );
    await coverEditor.getByLabel('Изображение проекта').setInputFiles({
      name: 'cover.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(photo, 'base64'),
    });
    await coverEditor
      .getByRole('button', { name: 'Заменить картинку' })
      .waitFor();
    await coverEditor.getByRole('button', { name: 'Сохранить проект' }).click();
    assert.ok(
      await workspace.locator('.gw-banner-image').evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth / img.naturalHeight === 2.5;
      }),
    );
    const coverState = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('play-your-life-v1')),
    );
    assert.equal(
      coverState.goals.find((g) => g.id === ids.id).startsAt,
      undefined,
    );
    assert.equal(
      coverState.goals.find((g) => g.id === ids.id).dueAt,
      undefined,
    );

    assert.equal(await tabs.getByRole('button').count(), 6);
    await tabs.getByRole('button', { name: 'Материалы проекта', exact: true }).click();
    await workspace.getByLabel('Прикрепить файл проекта', { exact: true }).setInputFiles({ name: 'project.txt', mimeType: 'text/plain', buffer: Buffer.from('Project file') });
    await workspace.locator('.pw-material').getByText('project.txt', { exact: true }).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await workspace.locator('.pw-material').getByText('project.txt', { exact: true }).click();
    assert.equal((await downloadPromise).suggestedFilename(), 'project.txt');
    await workspace.getByRole('button', { name: 'Избранное: project.txt', exact: true }).click();
    await workspace.locator('.pw-favorites').getByText('project.txt', { exact: true }).waitFor();
    await tabs.getByRole('button', { name: 'Обзор', exact: true }).click();
    assert.equal(await workspace.locator('.pw-countdown').count(), 0, 'таймер скрыт до запуска');
    await workspace.locator('.pw-next').getByRole('button', { name: /Начать/ }).click();
    await workspace.locator('.pw-countdown').waitFor();
    await workspace.locator('.pw-next').getByRole('button', { name: 'Пауза', exact: true }).click();
    await workspace.locator('.pw-next').getByRole('button', { name: 'Продолжить', exact: true }).click();
    await workspace.locator('.pw-next').getByRole('button', { name: 'Завершить сессию', exact: true }).click();
    assert.equal(await workspace.locator('.pw-countdown').count(), 0);

    assert.equal(await workspace.locator('.gw-roadmap-stage').count(), 3);
    assert.deepEqual(await workspace.locator('.gw-roadmap-stage').evaluateAll((els) => els.map((el) => el.getAttribute('data-stage'))), [ids.a, ids.b, ids.c], 'маршрут проекта идёт от первого этапа к последнему (0.89.12)');
    assert.equal(await workspace.locator('.gw-stage-tasks').count(), 1);
    await workspace.locator('.gw-reward-content').click();
    await workspace
      .locator('dialog[open]')
      .getByRole('heading', { name: '🏆 Награды проекта', exact: true })
      .waitFor();
    await workspace
      .locator('dialog[open]')
      .getByText('Трофей родительской цели', { exact: true })
      .waitFor();
    await workspace
      .locator('dialog[open]')
      .getByRole('button', { name: 'Закрыть', exact: true })
      .click();
    await workspace
      .getByRole('button', { name: 'Все события →', exact: true })
      .click();
    assert.equal(
      await tabs
        .getByRole('button', { name: 'История', exact: true })
        .getAttribute('aria-current'),
      'page',
    );
    await tabs.getByRole('button', { name: 'Обзор', exact: true }).click();
    await page.evaluate((id) => {
      location.hash = `/goals/${id}`;
    }, ids.id);
    await workspace.waitFor();
    await workspace
      .getByRole('button', { name: 'Открыть задачу →', exact: true })
      .click();
    await workspace
      .getByRole('dialog')
      .getByRole('heading', { name: 'Посмотреть фильм', exact: true })
      .waitFor();
    await workspace
      .getByRole('dialog')
      .getByRole('button', { name: 'Закрыть', exact: true })
      .click();
    await tabs.getByRole('button', { name: 'Задачи', exact: true }).click();
    const projectTaskRows = workspace.locator('ul.task-reorder-list > li[data-task-order-id]');
    assert.equal(await projectTaskRows.count(), 3, 'в рабочем пространстве проекта показаны все карточки задач');
    const projectGrip = projectTaskRows.first().locator('.task-reorder-grip');
    assert.equal((await projectGrip.textContent()).trim(), '⋮', 'у карточек задач проекта есть явная ручка');
    const projectGripBox = await projectGrip.boundingBox();
    assert.ok(projectGripBox.width >= 44 && projectGripBox.height >= 44, 'ручка проекта видна и удобна для касания на каждом breakpoint');
    const projectRowBox = await projectTaskRows.first().boundingBox();
    const projectCheckBox = await projectTaskRows.first().locator('.gw-task-check').boundingBox();
    assert.ok(projectGripBox.x >= projectRowBox.x && projectGripBox.x + projectGripBox.width <= projectRowBox.x + projectRowBox.width, 'ручка находится внутри карточки проекта');
    assert.ok(projectCheckBox.x > projectGripBox.x + projectGripBox.width && projectCheckBox.x - projectGripBox.x - projectGripBox.width < 36, 'три точки стоят рядом с чекбоксом');

    assert.notEqual(await projectGrip.evaluate((el) => getComputedStyle(el).backgroundImage), 'none', 'ручка проекта имеет контрастную голубую подложку');
    await workspace.getByLabel('Фильтр по этапу').selectOption(ids.c);
    await workspace
      .getByText('В выбранном этапе задач пока нет.', { exact: true })
      .waitFor();
    await tabs.getByRole('button', { name: 'Обзор', exact: true }).click();
    const stageA = workspace.locator(`[data-stage="${ids.a}"]`),
      stageB = workspace.locator(`[data-stage="${ids.b}"]`);
    await stageA
      .getByRole('button', { name: 'Свернуть этап: База A1–A2' })
      .click();
    assert.equal(await stageA.locator('.gw-stage-tasks').count(), 0);
    await stageA
      .getByRole('button', { name: 'Раскрыть этап: База A1–A2' })
      .click();
    const overviewTasks = stageA.locator('.gw-stage-tasks .task-reorder-list > li[data-task-order-id]');
    assert.equal(await overviewTasks.count(), 2, 'в раскрытом этапе обзорной вкладки показаны сортируемые карточки');
    for (const row of await overviewTasks.all()) {
      const grip = row.locator('.task-reorder-grip');
      assert.equal((await grip.textContent()).trim(), '⋮', 'в обзорной карточке задачи проекта есть ручка перетаскивания');
      const box = await grip.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, 'ручка обзорной карточки заметна и удобна');
    }
    const overviewSource = overviewTasks.filter({ hasText: 'Повторить слова' }).locator('.task-reorder-grip');
    const overviewTarget = overviewTasks.filter({ hasText: 'Выучить слова' });
    await overviewSource.evaluate((el) => el.scrollIntoView({ block: 'center' }), width < 600);
    await page.waitForTimeout(160);
    const overviewSourceBox = await overviewSource.boundingBox();
    const overviewTargetBox = await overviewTarget.boundingBox();
    const overviewSourcePoint = { x: overviewSourceBox.x + overviewSourceBox.width / 2, y: overviewSourceBox.y + overviewSourceBox.height / 2 };
    const overviewTargetPoint = { x: overviewTargetBox.x + overviewTargetBox.width / 2, y: overviewTargetBox.y + overviewTargetBox.height / 4 };
    if (width < 600) {
      const touch = await context.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...overviewSourcePoint }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, ...overviewTargetPoint }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    } else {
      await page.mouse.move(overviewSourcePoint.x, overviewSourcePoint.y);
      await page.mouse.down();
      await page.mouse.move(overviewTargetPoint.x, overviewTargetPoint.y, { steps: 5 });
      await page.mouse.up();
    }
    assert.deepEqual(await overviewTasks.locator('.gw-task-name strong').allTextContents(), ['Повторить слова', 'Выучить слова'], 'перетаскивание работает прямо в обзоре проекта');
    await page.waitForFunction(({ goalId, stageId }) => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      const order = state.quests
        .filter((task) => task.goalId === goalId && task.stageId === stageId)
        .map((task) => task.name);
      return JSON.stringify(order) === JSON.stringify(['Повторить слова', 'Выучить слова']);
    }, { goalId: ids.id, stageId: ids.a });
    await stageB
      .getByRole('button', { name: 'Раскрыть этап: Разговорная практика' })
      .click();
    assert.equal(
      await stageA
        .getByRole('link', { name: 'Продолжить →' })
        .getAttribute('href'),
      `#/goals/${ids.id}/stages/${ids.a}`,
    );
    assert.equal(
      await stageB
        .getByRole('link', { name: 'Продолжить →' })
        .getAttribute('href'),
      `#/goals/${ids.id}/stages/${ids.b}`,
    );
    await workspace.getByRole('button', { name: 'Свернуть все этапы' }).click();
    assert.equal(await workspace.locator('.gw-stage-tasks').count(), 0);
    await stageA
      .getByRole('button', { name: 'Раскрыть этап: База A1–A2' })
      .click();
    await workspace.screenshot({
      path: `work/goal-redesign/goals-${width}.png`,
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      'Страница цели шире экрана',
    );
    // На телефоне ссылка может оказаться под нижним меню — сначала в центр экрана.
    await stageA
      .getByRole('link', { name: 'Продолжить →' })
      .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await stageA.getByRole('link', { name: 'Продолжить →' }).click({ force: true });
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.a}`);
    await workspace.getByRole('link', { name: 'Перейти к проекту →' }).click();
    await stageB
      .getByRole('button', { name: 'Раскрыть этап: Разговорная практика' })
      .click();
    // На телефоне ссылка может оказаться под нижним меню — сначала в центр экрана.
    await stageB
      .getByRole('link', { name: 'Продолжить →' })
      .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await stageB.getByRole('link', { name: 'Продолжить →' }).click({ force: true });
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.b}`);
    await page.goBack();
    await page.waitForURL(`**/#/goals/${ids.id}`);
    await page.goBack();
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.a}`);
    await page.goForward();
    await page.waitForURL(`**/#/goals/${ids.id}`);
    await stageB
      .getByRole('link', {
        name: 'Открыть этап: Разговорная практика',
        exact: true,
      })
      .click();
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.b}`);
    await workspace.getByRole('link', { name: 'Перейти к проекту →' }).click();
    await stageA
      .getByRole('link', { name: 'Открыть этап: База A1–A2', exact: true })
      .click();
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.a}`);
    assert.equal(await tabs.getByRole('button').count(), 5);
    const taskRows = workspace.locator('.ss-task-list .ss-task');
    assert.deepEqual(await taskRows.locator('.ss-task-main strong').allTextContents(), ['Повторить слова', 'Выучить слова']);
    const sourceHandle = taskRows.filter({ hasText: 'Выучить слова' }).locator('.ss-drag-handle');
    const stageGripBox = await sourceHandle.boundingBox();
    assert.equal((await sourceHandle.textContent()).trim(), '⋮', 'у карточек этапа показаны три точки перетаскивания');
    assert.ok(stageGripBox.width >= 44 && stageGripBox.height >= 44, 'ручка этапа удобна для касания на каждом breakpoint');
    assert.notEqual(await sourceHandle.evaluate((el) => getComputedStyle(el).backgroundImage), 'none', 'ручка этапа заметна на тёмной карточке');
    const targetRow = taskRows.filter({ hasText: 'Повторить слова' });
    await sourceHandle.evaluate((el) => el.scrollIntoView({ block: 'center' }), width < 600);
    await page.waitForTimeout(160); // Wait until native/inertial scrolling is idle.
    const sourceBox = await sourceHandle.boundingBox();
    const targetBox = await targetRow.boundingBox();
    const sourcePoint = { x: sourceBox.x + sourceBox.width / 2, y: sourceBox.y + sourceBox.height / 2 };
    const targetPoint = { x: targetBox.x + targetBox.width / 2, y: targetBox.y + targetBox.height / 4 };
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
      window.__flipPlayCount = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        window.__flipPlayCount += 1;
        return animate.apply(this, args);
      };
    });
    if (width < 600) {
      const touch = await context.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...sourcePoint }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, ...targetPoint }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    } else {
      await page.mouse.move(sourcePoint.x, sourcePoint.y);
      await page.mouse.down();
      await page.mouse.move(targetPoint.x, targetPoint.y, { steps: 5 });
      await page.mouse.up();
    }
    await page.screenshot({ path: `work/goal-redesign/drag-${width}.png` });
    await page.waitForFunction(() => window.__flipPlayCount > 0);
    assert.ok(await page.evaluate(() => window.__flipPlayCount > 0), 'stage reorder must invoke Web Animations API');
    assert.deepEqual(await taskRows.locator('.ss-task-main strong').allTextContents(), ['Выучить слова', 'Повторить слова']);
    await page.waitForFunction(({ goalId, stageId }) => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      const order = state.quests
        .filter((task) => task.goalId === goalId && task.stageId === stageId)
        .map((task) => task.name);
      return JSON.stringify(order) === JSON.stringify(['Выучить слова', 'Повторить слова']);
    }, { goalId: ids.id, stageId: ids.a });
    await page.reload();
    await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
    await workspace.waitFor();
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.a}`);
    // StageScreen is lazy-loaded: the workspace shell can precede its task list.
    await workspace.locator('.ss-task-list .ss-task-main strong').first().waitFor();
    assert.deepEqual(
      await workspace.locator('.ss-task-list .ss-task-main strong').allTextContents(),
      ['Выучить слова', 'Повторить слова'],
      'Порядок этапа должен восстановиться из LocalStorage после перезагрузки',
    );
    await workspace.locator('.ss-reward').click();
    await workspace
      .locator('dialog[open]')
      .getByRole('heading', { name: '🏆 Награды этапа', exact: true })
      .waitFor();
    assert.equal(
      await workspace
        .locator('dialog[open]')
        .getByText('Трофей родительской цели', { exact: true })
        .count(),
      0,
    );
    await workspace
      .locator('dialog[open]')
      .getByRole('button', { name: 'Закрыть', exact: true })
      .click();
    await workspace.getByRole('button', { name: /Приостановить этап/ }).click();
    await workspace.getByRole('button', { name: /^Выучить слова/ }).click();
    await workspace.getByRole('dialog').getByRole('button', { name: 'Продолжить', exact: true }).click();
    const pausedDialog = workspace.getByRole('dialog');
    await pausedDialog.getByLabel('Выполнено (слова)').fill('1');
    await pausedDialog
      .getByRole('button', { name: 'Сохранить прогресс' })
      .click();
    assert.ok(
      await pausedDialog.isVisible(),
      'Ошибка сохранения не должна закрывать окно',
    );
    assert.equal(
      await pausedDialog.getByLabel('Выполнено (слова)').inputValue(),
      '1',
    );
    await pausedDialog
      .getByRole('button', { name: 'Отмена', exact: true })
      .click();
    await workspace.getByRole('button', { name: /Возобновить этап/ }).click();
    await workspace.getByRole('button', { name: /^Выучить слова/ }).click();
    const taskWindow = workspace.getByRole('dialog');
    await taskWindow.getByLabel('Дата окончания').fill('2020-01-03');
    await taskWindow.getByLabel('Время окончания').fill('10:30');
    await taskWindow.getByLabel('Дата начала').fill('2020-01-02');
    await taskWindow.getByLabel('Время начала').fill('09:00');
    if (width < 600) await workspace.getByRole('dialog').getByRole('button', { name: 'Дополнительное меню' }).click();
    await workspace
      .getByRole('dialog')
      .getByRole('button', { name: 'Расширенные настройки', exact: true })
      .click();
    const unchangedTask = page.locator('dialog[open]').filter({
      has: page.getByRole('heading', {
        name: 'Изменить задачу',
        exact: true,
      }),
    });
    await unchangedTask
      .getByRole('button', { name: 'Сохранить задачу' })
      .click();
    const dateRange = await page.evaluate(
      (id) =>
        (() => {
          const q = JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(
            (item) => item.goalId === id && item.name === 'Выучить слова',
          );
          const clock = (value) => {
            const date = new Date(value);
            return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
          };
          return { startsAt: q.startsAt, dueAt: q.dueAt, startTime: clock(q.startsAt), endTime: clock(q.dueAt) };
        })(),
      ids.id,
    );
    assert.ok(dateRange.startsAt);
    assert.ok(dateRange.dueAt);
    assert.equal(dateRange.startTime, '09:00');
    assert.equal(dateRange.endTime, '10:30');
    await workspace.getByRole('button', { name: /^Выучить слова/ }).click();
    await workspace.getByRole('dialog').getByRole('button', { name: 'Продолжить', exact: true }).click();
    const partialDialog = workspace.getByRole('dialog');
    await partialDialog.getByLabel('Выполнено (слова)').fill('1');
    await partialDialog
      .getByRole('button', { name: 'Сохранить прогресс' })
      .click();
    // Общий прогресс — среднее по трём этапам: 50/0/0 округляется до 17%.
    await workspace
      .getByRole('img', { name: 'Общий прогресс проекта: 17%' })
      .waitFor();
    await workspace.getByRole('img', { name: 'Прогресс этапа: 50%' }).waitFor();
    await workspace
      .getByRole('button', { name: 'Выполнить: Выучить слова', exact: true })
      .click();
    await workspace
      .getByRole('img', { name: 'Общий прогресс проекта: 33%' })
      .waitFor();
    await workspace
      .getByRole('img', { name: 'Прогресс этапа: 100%' })
      .waitFor();
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await workspace.waitFor();
    assert.equal(
      await workspace
        .getByRole('button', { name: 'Отменить выполнение: Выучить слова', exact: true })
        .isDisabled(),
      false,
      'после загрузки выполненную задачу можно снова открыть',
    );
    await workspace.getByRole('link', { name: 'Перейти к проекту →' }).click();
    await stageB.locator('.gw-stage-tasks').waitFor();
    assert.ok(
      await stageB.evaluate((el) => el.classList.contains('gw-stage-active')),
    );
    await workspace
      .locator('.gw-project-hero')
      .getByRole('img', { name: 'Общий прогресс проекта: 33%' })
      .waitFor();
    await tabs.getByRole('button', { name: 'Этапы', exact: true }).click();
    await workspace
      .getByRole('link', { name: 'Этап 2. Разговорная практика', exact: true })
      .click();
    await page.waitForURL(`**/#/goals/${ids.id}/stages/${ids.b}`);
    await workspace
      .getByRole('heading', {
        name: 'Этап 2. Разговорная практика',
        exact: true,
      })
      .waitFor();
    await workspace
      .getByRole('button', { name: 'Редактировать этап', exact: true })
      .click();
    const exactStage = page.locator('dialog[open]').filter({
      has: page.getByRole('heading', { name: 'Изменить этап', exact: true }),
    });
    await exactStage.getByRole('button', { name: 'Сохранить этап' }).click();
    const unchangedDates = await page.evaluate(
      (ids) =>
        JSON.parse(localStorage.getItem('play-your-life-v1'))
          .goals.find((g) => g.id === ids.id)
          .stages.find((s) => s.id === ids.b),
      ids,
    );
    assert.equal(unchangedDates.startsAt, ids.startsAt);
    assert.equal(unchangedDates.dueAt, ids.dueAt);
    const month = await workspace.locator('.gw-calendar-heading b').innerText();
    await workspace.getByRole('button', { name: 'Следующий месяц' }).click();
    assert.notEqual(
      await workspace.locator('.gw-calendar-heading b').innerText(),
      month,
    );
    await workspace.getByRole('button', { name: 'Предыдущий месяц' }).click();
    await workspace
      .getByRole('button', { name: 'Редактировать заметки →' })
      .click();
    let d = workspace.locator('dialog[open]');
    await d.getByLabel('Текст').fill('Сохранённые заметки');
    await d.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await workspace.getByText('Сохранённые заметки', { exact: true }).waitFor();
    await workspace.screenshot({
      path: `work/goal-redesign/stage-${width}.png`,
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      'Страница этапа шире экрана',
    );
    for (const name of [
      'Фокус дня',
      'Психология',
      'Прогресс',
      'Настройки',
      'Задачи',
    ])
      await tabs.getByRole('button', { name, exact: true }).click();
    // Пустой ручной этап входит в среднее, поэтому проект завершён только
    // после явного завершения этапа и выполнения оставшейся задачи.
    await workspace.getByRole('link', { name: 'Перейти к проекту →' }).click();
    // Две другие стадии для проверки завершения проекта подготавливаются
    // доменными функциями; ниже UI-сценарий проверяет последнюю задачу и награду.
    await page.evaluate(async ({ id, b, c }) => {
      const { saveStage, finishStage } = await import('/src/planning.ts');
      let state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      state = finishStage(state, id, b);
      const stageC = state.goals.find((item) => item.id === id).stages.find((item) => item.id === c);
      state = saveStage(state, id, { ...stageC, status: 'active', completionMode: 'manual' });
      state = finishStage(state, id, c);
      localStorage.setItem('play-your-life-v1', JSON.stringify(state));
    }, ids);
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await workspace.waitFor();
    await tabs.getByRole('button', { name: 'Задачи', exact: true }).click();
    await workspace
      .getByRole('button', { name: 'Выполнить: Посмотреть фильм', exact: true })
      .click();
    await workspace
      .getByRole('img', { name: 'Общий прогресс проекта: 100%' })
      .waitFor();
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('play-your-life-v1')),
    );
    assert.equal(saved.goals.find((g) => g.id === ids.id).rewarded, true);
    assert.equal(
      saved.events.filter((e) => e.kind === 'goal' && e.goalId === ids.id)
        .length,
      1,
    );
    await workspace.locator('.gw-motivation').click();
    d = workspace.locator('dialog[open]');
    await d.getByLabel('Текст').fill('Моя настоящая мотивация');
    await d.getByRole('button', { name: 'Сохранить', exact: true }).click();
    for (const name of ['Задачи', 'Статистика', 'История', 'Обзор'])
      await tabs.getByRole('button', { name, exact: true }).click();
    await workspace
      .getByRole('button', { name: '+ Этап', exact: true })
      .click();
    const editor = page.locator('dialog[open]').filter({
      has: page.getByRole('heading', { name: 'Новый этап', exact: true }),
    });
    await editor
      .getByLabel('Название этапа', { exact: true })
      .fill('Созданный этап');
    await editor
      .getByLabel('Описание этапа', { exact: true })
      .fill('Новые реальные шаги');
    await editor.getByRole('button', { name: 'Сохранить этап' }).click();
    await workspace
      .getByRole('link', { name: 'Этап 4. Созданный этап', exact: true })
      .click();
    await workspace
      .getByRole('button', { name: 'Редактировать этап', exact: true })
      .click();
    const stageEditor = page.locator('dialog[open]').filter({
      has: page.getByRole('heading', { name: 'Изменить этап', exact: true }),
    });
    await stageEditor
      .getByLabel('Название этапа', { exact: true })
      .fill('Изменённый этап');
    await stageEditor.getByRole('button', { name: 'Сохранить этап' }).click();
    await workspace
      .getByRole('heading', { name: 'Этап 4. Изменённый этап', exact: true })
      .waitFor();
    await workspace
      .getByRole('button', { name: '＋ Добавить задачу', exact: true })
      .click();
    const taskEditor = page.locator('.task-editor-draft section.twin');
    await taskEditor
      .getByLabel('Название задачи', { exact: true })
      .fill('Созданная задача');
    await taskEditor.getByRole('button', { name: /Создать задачу/ }).click();
    await workspace.getByRole('button', { name: /^Созданная задача/ }).click();
    if (width < 600) await workspace.getByRole('dialog').getByRole('button', { name: 'Дополнительное меню' }).click();
    await workspace
      .getByRole('dialog')
      .getByRole('button', { name: 'Расширенные настройки', exact: true })
      .click();
    const editTask = page.locator('.task-editor-draft section.twin');
    await editTask
      .getByLabel('Название задачи', { exact: true })
      .fill('Изменённая задача');
    await editTask.getByRole('tab', { name: 'Ещё', exact: true }).click();
    await editTask.getByRole('menuitem', { name: 'Награда', exact: true }).click();
    page.once('dialog', dialog => dialog.accept('Проверка проекта'));
    await editTask.getByRole('button', { name: '＋ Создать метку' }).click();
    await editTask.getByLabel('Обязательная задача проекта').uncheck();
    await editTask.getByRole('button', { name: 'Сохранить задачу' }).click();
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('play-your-life-v1'));
      const task = s.quests.find(q => q.name === 'Изменённая задача');
      return task?.required === false && s.taskLabels?.some(label => label.id === task.labelId && label.name === 'Проверка проекта');
    });
    await workspace
      .getByRole('button', { name: /^Изменённая задача/ })
      .waitFor();
    await workspace
      .getByRole('button', {
        name: 'Дублировать этап с задачами',
        exact: false,
      })
      .click();
    page.once('dialog', (dialog) => dialog.accept());
    await workspace
      .getByRole('button', { name: 'Удалить этап', exact: false })
      .click();
    await workspace.locator('.gw-roadmap').waitFor();
    assert.equal(await workspace.locator('.gw-roadmap-stage').count(), 4);
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await workspace
      .locator('.gw-motivation')
      .getByText('Моя настоящая мотивация', { exact: false })
      .waitFor();
    const final = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('play-your-life-v1')),
    );
    assert.equal(
      final.events.filter((e) => e.kind === 'goal' && e.goalId === ids.id)
        .length,
      1,
    );
    await page.evaluate(async ({ id, c }) => {
      const { saveStage } = await import('/src/planning.ts');
      let state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      const goal = state.goals.find((item) => item.id === id);
      const stage = goal.stages.find((item) => item.id === c);
      state = saveStage(state, id, { ...stage, status: 'locked', completionMode: 'tasks', completedAt: undefined });
      localStorage.setItem('play-your-life-v1', JSON.stringify(state));
    }, ids);
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await workspace.waitFor();
    await page.evaluate((ids) => {
      location.hash = `/goals/${ids.id}/stages/${ids.c}`;
    }, ids);
    await workspace
      .getByRole('heading', { name: 'Этап заблокирован' })
      .waitFor();
    await page.evaluate((id) => {
      location.hash = `/goals/${id}`;
    }, ids.manual);
    await workspace
      .getByRole('img', { name: 'Общий прогресс проекта: 68%' })
      .waitFor();
    await workspace
      .getByRole('button', { name: 'Ⅱ Поставить на паузу', exact: true })
      .click();
    await workspace
      .getByText('Проект на паузе — срок и серия активности не учитываются', { exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        (id) =>
          JSON.parse(localStorage.getItem('play-your-life-v1')).goals.find(
            (g) => g.id === id,
          ).paused,
        ids.manual,
      ),
      true,
    );
    await workspace
      .getByRole('button', { name: '▶ Возобновить проект', exact: true })
      .click();
    assert.equal(
      await workspace
        .getByText('Проект на паузе — срок и серия активности не учитываются', { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.evaluate(
        (id) =>
          JSON.parse(localStorage.getItem('play-your-life-v1')).goals.find(
            (g) => g.id === id,
          ).paused,
        ids.manual,
      ),
      false,
    );
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      state.xp = 1000000;
      for (const sphere of Object.values(state.spheres)) sphere.xp = 1000000;
      localStorage.setItem('play-your-life-v1', JSON.stringify(state));
      location.hash = '';
    });
    await page.reload();
    await page
      .getByRole('button', { name: 'Начать без аккаунта' })
      .click();
    await page.locator('.home-dashboard').waitFor();
    assert.equal(await page.locator('.home-player, .home-spheres').count(), 0);
    assert.equal(
      await page
        .locator('.dashboard-metric')
        .filter({ hasText: 'Уровень' })
        .locator('strong')
        .innerText(),
      '100',
    );
    await page.evaluate(() => { location.hash = '#profile'; });
    await page.locator('.profile-hero').waitFor();
    assert.equal(
      await page.getByRole('progressbar', { name: 'Максимальный уровень 100' }).getAttribute('aria-valuenow'),
      '100',
    );
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('play-your-life-v1')).xp,
      ),
      1000000,
    );
    if (width < 600) {
      await page.locator('.pyl-tabbar').getByRole('button', { name: /^Мои задачи/ }).click();
    } else {
      await page.locator('.sidebar').getByRole('button', { name: /^Мои задачи/ }).click();
    }
    await page.locator('.pyl-quest-modes').getByRole('button', { name: 'План жизни', exact: true }).click();
    await page.getByRole('button', { name: 'Запланировать задачу' }).click();
    const plannedTask = page.locator('.task-editor-draft section.twin');
    await plannedTask.getByLabel('Название задачи', { exact: true }).waitFor();
    page.once('dialog', dialog => dialog.accept());
    await plannedTask.getByRole('button', { name: 'Отмена' }).click();
    assert.equal(errors.length, 0, errors.join('\n'));
    const pairPage = await context.newPage();
    pairPage.on('pageerror', error => errors.push(error.message));
    // Replace only the transport modules. Both members render the production panels.
    await pairPage.route(/\/src\/shared(Tasks|Projects|ProjectCopies)\.ts(\?.*)?$/, route => route.fulfill({
      contentType: 'application/javascript',
      body: `
        const emit = value => (_, id, next) => {
          if (id !== 'pair') throw new Error('Wrong space');
          next(value);
          return () => {};
        };
        const unexpected = () => { throw new Error('Unexpected operation'); };
        export const acceptSharedInvite = unexpected, addSharedComment = unexpected,
          createSharedInvite = unexpected, createSharedSpace = unexpected, createSharedTask = unexpected,
          readSharedSpaceId = unexpected, rememberSharedSpaceId = unexpected, updateSharedTask = unexpected,
          subscribeSharedHistory = unexpected, previewAllSharedProjectCopies = unexpected,
          activateSharedProjects = unexpected, shareProjectsForEditing = unexpected, withdrawSharedProjectCopy = unexpected,
          createSharedProjectNode = unexpected, placeSharedTask = unexpected, renameSharedProjectNode = unexpected;
        export const subscribeSharedSpace = emit({id:'pair', ownerId:'owner', memberIds:['owner','partner'], members:{}});
        export const subscribeSharedTasks = emit([{id:'t',name:'Купить кабель',done:false,subtasks:[]}]);
        export const subscribeSharedProjects = emit([{id:'p',name:'Общий проект пары',revision:1}]);
        export const subscribeSharedPlacements = emit([{projectId:'p',stageId:'s',taskId:'t'}]);
        export const subscribeSharedStages = (_, id, project, next) => {
          next([{id:'s',name:'Монтаж',revision:1}]);
          return () => {};
        };
        export const subscribeSharedProjectCopies = emit([{id:'copy',createdBy:'owner',name:'Общий ремонт',
          stages:['Электрика','Отделка'], tasks:[{name:'Выбрать розетки',stage:0,done:false},
            {name:'Сверить смету',stage:null,done:true}]}]);
      `,
    }));
    await pairPage.goto('http://127.0.0.1:5176/');
    await pairPage.evaluate(async () => { await import('/tests/shared-project-fixture.jsx'); });
    for (const member of ['owner', 'partner']) {
      const shared = pairPage.locator(`#shared-fixture [data-member="${member}"]`);
      await shared.getByRole('button', { name: 'Общий ремонт' }).waitFor();
      assert.equal(await shared.getByRole('button', { name: /Включить совместную работу/ }).count(), member === 'owner' ? 1 : 0);
      await shared.getByRole('button', { name: 'Общий ремонт' }).evaluate(button => button.click());
      const modal = shared.locator('dialog.shared-full-screen');
      const projectTabs = modal.locator('nav[aria-label="Разделы проекта"]');
      const stageTabs = modal.locator('nav[aria-label="Разделы этапа"]');
      async function openStage(name) {
        await projectTabs.waitFor();
        assert.equal(await projectTabs.locator('button').count(), 6);
        await modal.locator('a.gw-stage-title').filter({ hasText: name }).first().click();
        await stageTabs.waitFor();
        assert.equal(await stageTabs.locator('button').count(), 5);
        for (const label of ['Фокус дня', 'Психология', 'Прогресс', 'Настройки', 'Задачи']) {
          await stageTabs.getByRole('button', { name: label, exact: true }).click();
        }
      }
      async function openTask(name) {
        await modal.locator('.ss-task-main').filter({ hasText: name }).first().click();
        const editor = modal.locator('section.twin');
        await editor.waitFor();
        assert.equal(await editor.getByLabel('Название задачи', { exact: true }).inputValue(), name);
        assert.equal(await editor.getByRole('tab').count(), 5);
        await editor.getByRole('button', { name: 'Закрыть', exact: true }).first().click();
        await editor.waitFor({ state: 'detached' });
        await stageTabs.waitFor();
      }
      const closeProject = async () => {
        await modal.locator('.shared-screen-bar button').click();
        await modal.waitFor({ state: 'detached' });
      };
      await projectTabs.waitFor();
      assert.equal(await modal.getByRole('button', { name: 'Отозвать доступ' }).count(), member === 'owner' ? 1 : 0);
      await openStage('Электрика');
      await openTask('Выбрать розетки');
      await modal.locator('a.ss-eyebrow').first().click();
      await openStage('Отделка');
      await modal.getByText(/На этом этапе пока нет задач/).first().waitFor();
      await modal.locator('a.ss-eyebrow').first().click();
      await projectTabs.getByRole('button', { name: 'Задачи', exact: true }).click();
      await modal.locator('.gw-task-name').filter({hasText:'Сверить смету'}).first().click();
      await modal.locator('section.twin').waitFor();
      await modal.locator('section.twin').getByRole('button', {name:'Закрыть',exact:true}).first().click();
      await closeProject();
      await shared.getByRole('button', { name: 'Общий проект пары' }).evaluate(button => button.click());
      await openStage('Монтаж');
      await openTask('Купить кабель');
      await closeProject();
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    await context.close();
    console.log(
      `Цели, этапы и план ${width}px: URL, задачи, календарь, общая форма из цели/планировщика, 68%, награды, перезагрузка и предел 100 — OK`,
    );
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
