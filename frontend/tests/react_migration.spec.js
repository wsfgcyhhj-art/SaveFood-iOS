const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'desktop-1440x900', width: 1440, height: 900 },
];

const ROLES_TO_SCREENS = [
  { role: 'donor', screen: 'create' },
  { role: 'volunteer', screen: 'map' },
  { role: 'manager', screen: 'manager' },
  { role: 'admin', screen: 'admin' },
  { role: 'business', screen: 'business' },
  { role: 'farmer', screen: 'farmer' },
];

test('GET /api/v1/config/ returns complete runtime configuration and dictionaries', async ({ request }) => {
  const res = await request.get('/api/v1/config/');
  expect(res.status()).toBe(200);
  const cfg = await res.json();

  expect(cfg.app_name).toBeTruthy();
  expect(cfg.city).toBeTruthy();
  expect(cfg.city_prepositional).toBeTruthy();
  expect(typeof cfg.telegram_bot_username).toBe('string');
  expect(cfg.apk_download_url).toContain('SaveFood.apk');
  expect(typeof cfg.map_default_center.lat).toBe('number');
  expect(typeof cfg.map_default_center.lng).toBe('number');
  expect(typeof cfg.impact_rates.co2_per_kg).toBe('number');
  expect(Array.isArray(cfg.demo_roles)).toBe(true);
  expect(cfg.dictionaries.roles.donor).toBeTruthy();
  expect(cfg.dictionaries.statuses.DELIVERED).toBeTruthy();
  expect(cfg.dictionaries.categories.NOT_FOOD).toBeTruthy();
});

for (const vp of VIEWPORTS) {
  test.describe(`React SPA @ ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('renders home, install Android modal (zero iOS), and all 6 role screens cleanly', async ({ page }) => {
      const consoleErrors = [];
      const pageErrors = [];
      const failedHttp = [];

      page.on('console', msg => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', err => {
        pageErrors.push(String(err));
      });
      page.on('response', res => {
        const url = res.url();
        if (res.status() >= 400 && !url.includes('tile.openstreetmap.org')) {
          failedHttp.push(`${res.status()} ${url}`);
        }
      });

      await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
        contentType: 'image/png',
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP0sAAAAASUVORK5CYII=', 'base64'),
      }));
      await page.goto('/');
      await expect(page.locator('#app-splash')).toHaveCount(0);
      await expect(page.locator('[data-screen="home"]')).toBeVisible();
      await expect(page.getByTestId('header-install-btn')).toHaveCount(0);
      await expect(page.getByTestId('home-install-btn')).toHaveCount(0);

      const cfgRes = await page.request.get('/api/v1/config/');
      const cfg = await cfgRes.json();

      for (const entry of ROLES_TO_SCREENS) {
        const demoItem = cfg.demo_roles.find(d => d.role === entry.role);
        expect(demoItem, `demo_roles should include ${entry.role}`).toBeTruthy();

        await page.goto('/?demo=1#auth');
        await expect(page.locator('[data-screen="auth"]')).toBeVisible();
        await expect(page.getByText('Быстрый вход (Тест-роли)')).toBeVisible();
        await page.getByRole('button', { name: demoItem.label }).click();
        await expect(page.locator(`[data-screen="${entry.screen}"]`)).toBeVisible({ timeout: 10000 });

        await page.goto('/#profile');
        await expect(page.locator('[data-screen="profile"]')).toBeVisible();
        if (vp.width < 768 && entry.role === 'donor') {
          await page.getByTestId('profile-install-btn').click();
          await expect(page.getByTestId('install-modal')).toBeVisible();
          const modalText = await page.getByTestId('install-modal').innerText();
          expect(modalText).not.toMatch(/iPhone|iPad|iOS|App Store|\.ipa/i);
          await page.locator('[data-testid="install-modal"] .modal-close, [data-testid="install-modal"] button[aria-label="Закрыть"]').first().click();
        }
        await page.locator('[data-screen="profile"]').getByRole('button', { name: 'Выйти' }).click();
        await expect(page.locator('[data-screen="auth"]')).toBeVisible();
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(failedHttp).toEqual([]);
    });
  });
}
