const { test, expect } = require('@playwright/test');
const path = require('node:path');

const viewports = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const roles = {
  donor: [['create','create'], ['tracker','tracker'], ['rewards','rewards']],
  volunteer: [['map','map'], ['delivery','delivery']],
  manager: [['manager','manager']],
  business: [['business','business'], ['certificate','certificate']],
  farmer: [['farmer','farmer']],
  admin: [['admin','admin'], ['admin/requests','admin'], ['admin/dropoff','admin'], ['admin/team','admin'], ['admin/rewards','admin']],
};

async function scan(page, hash, screen) {
  // Avoid full reloads and cancelled assets when auditing successive sections.
  await page.evaluate(value => { window.location.hash = value; }, hash);
  const target = page.locator(`[data-screen="${screen}"]`);
  await expect(target).toBeVisible();
  await expect(target).not.toHaveAttribute('aria-busy', 'true');
  const measured = await target.evaluate(el => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    horizontal: Array.from(el.querySelectorAll('.scroll, .request-list, .catalog, .map-controls, .map-results'))
      .filter(scroller => scroller.clientWidth && scroller.scrollWidth > scroller.clientWidth + 2)
      .map(scroller => ({ cls:scroller.className, width:scroller.scrollWidth, visible:scroller.clientWidth })),
  }));
  expect(measured.width, hash).toBeLessThanOrEqual(measured.viewport);
  expect(measured.horizontal, hash).toEqual([]);
}

for (const viewport of viewports) {
  test.describe(`Адаптивность ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, serviceWorkers: 'block' });

    test('публичные маршруты, все кабинеты, сетки и навигация', async ({ page, request }) => {
      const errors = [];
      const failed = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('response', response => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`); });
      page.on('requestfailed', request => {
        if (request.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(`${request.failure()?.errorText} ${request.url()}`);
      });

      // Use a fixture only for third-party map tiles. SaveFood requests use the QA backend.
      await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
        contentType: 'image/png',
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP0sAAAAASUVORK5CYII=', 'base64'),
      }));
      const cfgResponse = await request.get('/api/v1/config/');
      expect(cfgResponse.ok()).toBeTruthy();
      const cfg = await cfgResponse.json();

      await page.goto('/');
      await scan(page, 'home', 'home');
      await scan(page, 'auth', 'auth');
      await expect(page.getByText('Быстрый вход (Тест-роли)')).toHaveCount(0);
      await scan(page, 'box/station_01', 'smart-box');
      for (const [role, screens] of Object.entries(roles)) {
        const item = cfg.demo_roles.find(entry => entry.role === role);
        expect(item, role).toBeTruthy();
        await scan(page, 'auth?demo=1', 'auth');
        await page.getByRole('button', { name: item.label, exact:true }).click();
        await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
        for (const [hash, screen] of screens) {
          await scan(page, hash, screen);
          if (role === 'donor' && hash === 'create') {
            await expect(page.getByRole('button', { name:'Проверить через ИИ' })).toBeVisible();
            expect(await page.locator('#food-form').evaluate(el => getComputedStyle(el).display)).toBe(viewport.width === 390 ? 'flex' : 'grid');
            const mobile = page.locator('.tabbar');
            const wide = page.locator('.top-nav');
            await expect(viewport.width === 390 ? mobile : wide).toBeVisible();
            await expect(viewport.width === 390 ? wide : mobile).toBeHidden();
            if (viewport.width > 390) {
              await expect(wide.getByRole('button',{name:'Отдать',exact:true})).toHaveAttribute('aria-current','page');
              await wide.getByRole('button',{name:'Мои заявки',exact:true}).focus();
              await expect(wide.getByRole('button',{name:'Мои заявки',exact:true})).toBeFocused();
            }
          }
          if (hash === 'map') {
            await expect(page.locator('#requests-map')).toBeVisible();
            const controls = await page.locator('.map-controls').boundingBox();
            const map = await page.locator('#requests-map').boundingBox();
            if (viewport.width === 1440) {
              expect(Math.round(controls.width)).toBe(420);
              expect(map.x).toBeGreaterThanOrEqual(controls.x + controls.width);
              expect(map.height).toBeGreaterThan(500);
            } else {
              expect(map.y).toBeGreaterThanOrEqual(controls.y + controls.height);
            }
          }
          if (hash === 'tracker' || hash === 'rewards') {
            const grid = page.locator(hash === 'tracker' ? '.request-list' : '.catalog').first();
            if (hash === 'tracker' || await grid.count()) {
              const cols = await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
              expect(cols).toBe(viewport.width === 390 ? 1 : viewport.width === 768 ? 2 : 3);
            }
          }
        }
      }
      expect(errors).toEqual([]);
      expect(failed).toEqual([]);
    });

    test('завершённые заявки не содержат удалённый генератор Stories', async ({ page }) => {
      await page.route('**/api/v1/requests/my/**', async route => {
        const response = await route.fetch();
        const body = await response.json();
        const items = Array.isArray(body) ? body : body.results;
        expect(items.length).toBeGreaterThan(0);
        const completed = { ...items[0], status: 'DELIVERED' };
        await route.fulfill({ response, json: Array.isArray(body) ? [completed] : { ...body, results: [completed] } });
      });
      await page.goto('/?demo=1#auth');
      await page.getByRole('button', { name:'Отправитель', exact:true }).click();
      await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
      await scan(page, 'tracker', 'tracker');
      await expect(page.getByRole('button', { name:/Stories/i })).toHaveCount(0);
    });
  });
}

test.describe('Liquid Glass TabBar и мобильные сценарии iPhone 13 (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });

  test('капсула Liquid Glass, создание заявки с ИИ и BottomSheet без перекрытий', async ({ page }) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

    await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP0sAAAAASUVORK5CYII=', 'base64'),
    }));

    // 1. Вход под отправителем и проверка стилей Liquid Glass TabBar
    await page.goto('/?demo=1#auth');
    await page.getByRole('button', { name: 'Отправитель', exact: true }).click();
    await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
    await scan(page, 'home', 'home');

    const tabbar = page.locator('.screen .tabbar');
    await expect(tabbar).toBeVisible();
    const tabbarBox = await tabbar.boundingBox();
    expect(tabbarBox).toBeTruthy();
    expect(tabbarBox.x).toBeGreaterThanOrEqual(12);
    expect(tabbarBox.x + tabbarBox.width).toBeLessThanOrEqual(390 - 12);

    const glassStyle = await tabbar.evaluate(el => {
      const s = getComputedStyle(el);
      return {
        position: s.position,
        borderRadius: s.borderRadius,
        zIndex: s.zIndex,
        backdropFilter: s.backdropFilter || s.webkitBackdropFilter || '',
      };
    });
    expect(glassStyle.position).toBe('fixed');
    expect(glassStyle.borderRadius).toBe('28px');
    expect(glassStyle.zIndex).toBe('1000');
    expect(glassStyle.backdropFilter).toContain('blur(');

    const activePill = await tabbar.locator('.nav-item.active').evaluate(el => {
      const s = getComputedStyle(el);
      return { borderRadius: s.borderRadius, backgroundColor: s.backgroundColor, color: s.color };
    });
    expect(activePill.borderRadius).toBe('20px');
    expect(activePill.backgroundColor).toContain('rgba(22, 163, 74');
    expect(activePill.color).toBe('rgb(22, 163, 74)');

    // 2. Создание заявки с ИИ: кнопка отправки не перекрыта TabBar + мок AI-оценки
    await scan(page, 'create', 'create');
    const createScroll = page.locator('[data-screen="create"] .scroll');
    await createScroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const submitBtn = page.getByRole('button', { name: 'Проверить через ИИ', exact: true });
    await expect(submitBtn).toBeVisible();
    const submitBox = await submitBtn.boundingBox();
    const createTabBox = await page.locator('[data-screen="create"] .tabbar').boundingBox();
    expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(createTabBox.y);

    await page.route('**/api/v1/ai/analyze-food/', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        is_food: true,
        photo_matches_description: true,
        food_type: 'Горячее блюдо',
        ai_category: 'EDIBLE',
        ai_comment: 'Свежий плов, пригоден для передачи.',
        points_reward: 120,
        source: 'gemini',
      }),
    }));
    await page.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
    await page.getByLabel('Название еды', { exact: true }).fill('Плов домашний');
    await page.getByLabel('Описание и состав').fill('Свежий плов с говядиной');
    await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
    await page.getByLabel('Условия хранения').fill('Холодильник');
    await page.getByLabel('Контактный телефон').fill('+996 555 111 222');
    await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Чуй 120');
    await page.getByLabel('Время забора').fill('Сегодня до 21:00');
    await submitBtn.click();
    await expect(page.locator('[data-screen="verdict"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Опубликовать заявку' })).toBeEnabled();

    // 3. Карта волонтёра с BottomSheet: не перекрывается Liquid Glass TabBar
    await scan(page, 'auth?demo=1', 'auth');
    await page.getByRole('button', { name: 'Волонтёр', exact: true }).click();
    await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
    await scan(page, 'map', 'map');

    const routeBtn = page.getByRole('button', { name: 'Показать маршрут' }).first();
    if (await routeBtn.count()) {
      await routeBtn.click();
      const sheet = page.locator('.route-summary .bottom-sheet');
      await expect(sheet).toBeVisible();
      const sheetBox = await sheet.boundingBox();
      const mapTabBox = await page.locator('[data-screen="map"] .tabbar').boundingBox();
      expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(mapTabBox.y);
      await expect(sheet.getByRole('link', { name: /2GIS/i })).toBeVisible();
      await sheet.getByRole('button', { name: 'Закрыть маршрут' }).click();
      await expect(sheet).toHaveCount(0);
    }

    expect(errors).toEqual([]);
  });
});
