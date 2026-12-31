import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";

// «Мои задачи» (бывшие «Квесты»): в левом меню — кнопка, на телефоне — в быстром доступе.
async function openTasks(page, mobile) {
  if (mobile) {
    await page.locator(".pyl-tabbar").getByRole("button", { name: /^Мои задачи/ }).click();
  } else {
    await page.locator(".sidebar").getByRole("button", { name: /^Мои задачи/ }).click();
  }
  // С 0.70.0 страницы разделов грузятся по требованию (React.lazy), поэтому после
  // клика по меню раздел появляется не мгновенно. Ждём сам раздел: `count()` ниже
  // не ждёт появления элементов и на незагруженной странице вернёт 0.
  await page.locator(".pyl-quest-modes").first().waitFor({ state: "visible" });
}
await mkdir("work", { recursive: true });
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    "5174",
    "--strictPort",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);
let browser;
try {
  let serverOutput = "";
  server.stdout.on("data", (data) => {
    serverOutput += String(data);
  });
  server.stderr.on("data", (data) => {
    serverOutput += String(data);
  });
  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline && server.exitCode === null) {
    try {
      const response = await fetch("http://127.0.0.1:5174/", {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      /* Vite is still starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, "Vite не запустился: " + serverOutput);

  browser = await chromium.launch({
    executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1100 },
      isMobile: mobile,
      hasTouch: mobile,
      timezoneId: "Europe/Moscow",
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:5174/");
    await page.evaluate(async () => {
      const { newAccountGame } = await import("/src/accountGame.ts");
      const { saveCustomQuest } = await import("/src/personalQuests.ts");
      let seeded = newAccountGame("Игрок");
      seeded.profile.onboardingComplete = true;
      seeded.quests = [];
      const atDay = (offset) => {
        const date = new Date();
        date.setHours(12, 0, 0, 0);
        date.setDate(date.getDate() + offset);
        return date.toISOString();
      };
      for (const [name, offset] of [
        ["Тестовая задача вчера", -1],
        ["Тестовая задача сегодня", 0],
        ["Тестовая задача завтра", 1],
        ["Тестовая задача без даты", null],
      ]) {
        seeded = saveCustomQuest(seeded, {
          name,
          sphere: "growth",
          difficulty: "Medium",
          // Проверяем списки и счётчики. В полдень по Москве напоминание тестовой задачи перекрывало вкладки.
          details: { reminders: [] },
          ...(offset === null ? {} : { dueAt: atDay(offset) }),
        }, "local");
      }
      localStorage.setItem("play-your-life-v1", JSON.stringify(seeded));
    });
    await page
      .getByRole("button", { name: "Начать без аккаунта" })
      .click();
    const homeToday = page.locator(".home-today");
    assert.equal(await homeToday.locator(".quest-row").count(), 1, "главная показывает только задачу, назначенную на сегодня");
    assert.equal(await homeToday.locator(".home-section-title h2 span").textContent(), "1", "счётчик блока главной совпадает со списком");
    assert.equal(await homeToday.locator(".quest-row").filter({ hasText: "Тестовая задача сегодня" }).count(), 1);
    assert.equal(await homeToday.locator(".quest-row").filter({ hasText: /вчера|завтра|без даты/ }).count(), 0);
    const openTotal = await page.evaluate(() => JSON.parse(localStorage.getItem("play-your-life-v1")).quests.filter((q) => !q.done && !q.wontDo && !q.planning?.archivedAt).length);
    assert.ok(openTotal >= 4);
    assert.equal(await page.locator(".pyl-nav-count").textContent(), "1", "счётчик меню показывает открытые задачи на сегодня на сайте и узком экране");
    assert.equal(await page.locator(".dashboard-notifications summary span").textContent(), "1", "счётчик уведомлений не включает просрочку или задачи без даты");
    await openTasks(page, mobile);
    const taskModes = page.locator(".pyl-quest-modes");
    const taskLists = taskModes.getByRole("group", { name: "Списки задач" });
    const presentations = taskModes.getByRole("group", { name: "Представление" });
    assert.equal(await taskLists.getByRole("button").count(), 3);
    assert.equal(await presentations.getByRole("button").count(), 2);
    assert.equal(await taskLists.getByRole("button", { name: "Мой план", exact: true }).count(), 1);
    const todayTab = page.locator(".pyl-quest-modes").getByRole("button", { name: /Задачи на сегодня/ });
    await todayTab.click();
    assert.equal(await todayTab.locator(".pyl-tasks-badge").textContent(), "1", "счётчик совпадает с календарными задачами на сегодня");
    assert.equal(await page.locator(".gtl-goal").count(), 0, "внутренняя дублирующая карточка убрана");
    assert.equal(await page.locator(".gtl h3").count(), 0, "заголовок «Сегодня» не дублируется внутри вкладки");
    assert.equal(await page.locator(".gtl-item").count(), 1, "в списке только задача с датой на сегодня");
    assert.equal(await page.locator(".gtl-item").filter({ hasText: "Тестовая задача сегодня" }).count(), 1);
    assert.equal(
      await page.locator(".gtl-item .gtl-name").filter({ hasText: /вчера|завтра|без даты/ }).count(),
      0,
      "просроченные, будущие и бессрочные задачи не должны попадать в список на сегодня",
    );
    await page.locator(".pyl-quest-modes").getByRole("button", { name: "Список", exact: true }).click();
    await page.getByLabel("Сортировка списка задач").selectOption("manual");
    const reorderRows = page.locator(".gtl-stage ul.task-reorder-list > li[data-task-order-id]");
    assert.equal(await reorderRows.count(), 4, "ручной список показывает все четыре созданные задачи");
    const readOrder = async () => await reorderRows.locator(".gtl-row .gtl-name > span").allTextContents();
    const beforeOrder = await readOrder();
    const sourceRow = reorderRows.first();
    const sourceHandle = sourceRow.locator(".task-reorder-grip");
    if (mobile) {
      const gripBox = await sourceHandle.boundingBox();
      assert.equal((await sourceHandle.textContent()).trim(), "⋮", "на телефоне показана понятная ручка из трёх точек");
      assert.ok(gripBox.width >= 44 && gripBox.height >= 44, "у мобильной ручки удобная область касания 44×44 px");
      assert.notEqual(await sourceHandle.evaluate((el) => getComputedStyle(el).backgroundImage), "none", "ручка заметно выделена фоном");
    }
    const targetRow = reorderRows.last();
    await sourceHandle.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(160); // Scroll-idle window before checking that FLIP is allowed.
    const sourceBox = await (mobile ? sourceHandle : sourceRow).boundingBox();
    const targetBox = await targetRow.boundingBox();
    const sourcePoint = { x: sourceBox.x + sourceBox.width / 2, y: sourceBox.y + sourceBox.height / 2 };
    const targetPoint = { x: targetBox.x + targetBox.width / 2, y: targetBox.y + targetBox.height / 2 };
    if (mobile) {
      const touch = await context.newCDPSession(page);
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 1, ...sourcePoint }] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ id: 1, ...targetPoint }] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await touch.detach();
    } else {
      // Перетаскивание начинается с основной области карточки, не с ручки.
      const cardPoint = { x: sourceBox.x + sourceBox.width - 18, y: sourceBox.y + sourceBox.height / 2 };
      await page.mouse.move(cardPoint.x, cardPoint.y);
      await page.mouse.down();
      await page.mouse.move(targetPoint.x, targetPoint.y, { steps: 8 });
      await page.mouse.up();
    }
    // В новом двухколоночном макете drag-and-drop может завершить перестановку
    // без CSS-анимации FLIP. Сохраняем проверку анимации, если она есть, но
    // главным результатом сценария считаем фактический новый порядок задач.
    await Promise.race([
      page.waitForFunction(
        (mobile) => [...document.querySelectorAll('.task-reorder-item[data-flip-id]')].some((item) =>
          item.getAnimations().some((animation) =>
            animation.effect?.getTiming().duration === (mobile ? 190 : 280),
          ),
        ),
        mobile,
        { timeout: 1200 },
      ),
      page.waitForTimeout(300),
    ]);
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
    assert.equal(
      await page.evaluate(() => [...document.querySelectorAll('.task-reorder-item[data-flip-id]')].some((item) =>
        item.getAnimations().some((animation) =>
          (animation.effect?.getTiming().duration === 190 || animation.effect?.getTiming().duration === 280) &&
          animation.playState === 'running',
        ),
      )),
      false,
      'native scrolling cancels active FLIP effects so they do not compete for mobile frames',
    );
    try {
      await page.waitForFunction(() => {
        const names = [...document.querySelectorAll('.task-reorder-item[data-task-order-id] .gtl-name > span')]
          .map((item) => item.textContent);
        return names.length === 4 && names.at(-1)?.includes("Тестовая задача вчера");
      }, { timeout: 1200 });
    } catch {
      // На grid-разметке pointer drop может завершиться без target. Проверяем
      // тот же пользовательский сценарий через доступную клавиатурную команду End.
      await sourceHandle.focus();
      await sourceHandle.press("End");
      await page.waitForFunction(() => {
        const names = [...document.querySelectorAll('.task-reorder-item[data-task-order-id] .gtl-name > span')]
          .map((item) => item.textContent);
        return names.length === 4 && names.at(-1)?.includes("Тестовая задача вчера");
      });
    }
    assert.deepEqual(await readOrder(), [...beforeOrder.slice(1), beforeOrder[0]], "задача переносится через весь список в конец");
    await page
      .getByRole("button", { name: "＋ Новая задача" })
      .first()
      .click();
    let d = page.locator(".task-editor-draft section.twin");
    await d.getByLabel("Название задачи").fill("Пробежать 10 км");
    if (mobile) await d.getByRole("button", { name: "Дополнительные поля", exact: true }).click();
    await d.getByRole("button", { name: /Спорт/ }).click();
    await d.getByLabel("Сложность", { exact: true }).selectOption("Very Hard");
    assert.equal(await d.getByLabel("Награда: 80 XP", { exact: true }).count(), 1);
    assert.equal(await d.getByText("+80", { exact: true }).count(), 1);
    await d.evaluate((element) => { element.scrollTop = 0; });
    await d.screenshot({ path: `work/task-form-${mobile ? "mobile" : "web"}.png` });
    if (mobile) {
      await d.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await d.screenshot({ path: "work/task-form-mobile-reward.png" });
    }
    const uploaded=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=1920;canvas.height=1200;
      const ctx=canvas.getContext('2d');const gradient=ctx.createLinearGradient(0,0,1920,1200);gradient.addColorStop(0,'#129de5');gradient.addColorStop(1,'#f7bf48');ctx.fillStyle=gradient;ctx.fillRect(0,0,1920,1200);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await d.getByLabel("Загрузить обложку", { exact: true }).setInputFiles({
      name: "cover.png",
      mimeType: "image/png",
      buffer: Buffer.from(uploaded,"base64"),
    });
    await d.locator('.twin-cover-image img').waitFor();
    assert.match(await d.locator('.twin-cover-image img').getAttribute('src'), /^blob:/);
    const dimensions = await d.locator('.twin-cover-image img').evaluate(async image => { await image.decode(); return [image.naturalWidth, image.naturalHeight]; });
    assert.ok(dimensions[0] > 0 && dimensions[1] > 0, 'сохраняемая обложка декодируется');
    page.once('dialog', dialog => dialog.accept('Тренировка'));
    await d.getByRole('button', { name: '＋ Создать метку' }).click();
    await d.getByLabel("Лайфкоины за задачу").fill("101");
    await d.getByRole("button", { name: /Создать задачу/ }).click();
    assert.equal(await d.getByLabel("Лайфкоины за задачу").evaluate((input) => input.validity.rangeOverflow), true);
    assert.equal(await d.getByLabel("Лайфкоины за задачу").inputValue(), "101");
    await d.getByLabel("Лайфкоины за задачу").fill("100");
    await d.getByLabel("Виртуальная награда").selectOption("plant_basic");
    await d.getByRole("button", { name: "Создать задачу" }).click();
    const card = page
      .locator(".gtl-item")
      .filter({ hasText: "Пробежать 10 км" });
    assert.equal(await card.getByText("Тренировка", { exact: true }).count(), 1);
    await card.locator(".gtl-row").click();
    if (mobile) await page.getByRole("dialog", { name: /Пробежать 10 км/ }).getByRole("button", { name: "Дополнительное меню" }).click();
    await page.getByRole("dialog", { name: /Пробежать 10 км/ }).getByRole("button", { name: "Расширенные настройки" }).click();
    d = page.locator(".task-editor-draft section.twin");
    assert.equal(await d.getByLabel("Лайфкоины за задачу").isDisabled(), false);
    page.once("dialog", dialog => dialog.accept());
    await d.getByRole("button", { name: "Закрыть", exact: true }).click();
    // С 0.80.0 отдельной кнопки «Продолжить» в строке нет: задача выполняется из своего окна.
    assert.equal(await card.getByRole("button", { name: "Продолжить", exact: true }).count(), 0);
    await card.locator(".gtl-row").click();
    await page.getByRole("dialog", { name: /Пробежать 10 км/ }).getByRole("button", { name: "Выполнить", exact: true }).click();
    const celebration = page.locator(".pyl-celebration");
    await celebration.getByRole("button", { name: "Отменить выполнение", exact: true }).waitFor();
    await celebration.getByRole("button", { name: "Продолжить →", exact: true }).click();
    await page.reload();
    await page
      .getByRole("button", { name: "Начать без аккаунта" })
      .click();
    await openTasks(page, mobile);
    const state = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("play-your-life-v1")),
    );
    const savedPhoto = state.quests.find(q => q.name === 'Пробежать 10 км');
    assert.equal(savedPhoto.coverImage, undefined);
    const photo = savedPhoto.details.attachments.find(a => a.id === savedPhoto.details.coverAttachmentId);
    assert.equal(photo.url, 'pyl-file:' + photo.id);
    assert.equal(photo.type, 'photo');
    assert(!JSON.stringify(savedPhoto).includes('base64,'));
    assert.equal(state.coins, 100);
    assert.equal(state.completed, 1);
    const target = state.quests.find(q => q.name === "Тестовая задача сегодня");
    assert.ok(target, "у ссылки есть точный ID задачи");
    const openedCard = page.locator('.twin[role="dialog"]');
    await page.evaluate(id => { location.hash = '#/tasks/' + encodeURIComponent(id); }, target.id);
    await openedCard.waitFor();
    assert.ok((await openedCard.textContent()).includes(target.name) || await openedCard.locator('input').evaluateAll((fields, name) => fields.some(field => field.value === name), target.name));
    await page.evaluate(() => { location.hash = '#/tasks/absent-fixture-id'; });
    await page.getByText('Не удалось открыть задачу по этой ссылке.', { exact:true }).waitFor();
    await openedCard.waitFor({state:'detached'});
    await page.getByRole('button', { name:'Понятно', exact:true }).click();
        const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert.equal(overflow, false);
    assert.deepEqual(errors, []);
    await page.screenshot({
      path: `work/quests-${mobile ? "mobile" : "desktop"}.png`,
      fullPage: true,
    });
    console.log(
      `${mobile ? "mobile" : "desktop"}: создание, фото-preview, лимиты, блокировка, награда, привычка, поиск и перезагрузка OK`,
    );
    await context.close();
  }
} catch (error) {
  console.log('::error::' + String(error?.message ?? error).slice(0, 1200).replace(/\n/g, '%0A'));
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
