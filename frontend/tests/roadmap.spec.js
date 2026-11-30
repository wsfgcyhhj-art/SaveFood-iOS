const { test, expect } = require('@playwright/test');

async function login(page, role) {
  await page.goto('/#auth');
  await page.getByRole('button', { name: role, exact: true }).click();
  await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
}

test('B2B batch, daily schedule, POS sync, certificate, badges and notification log', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await login(page, 'B2B · Рестораны и Тойканы');
  await expect(page.getByRole('heading', { name: 'B2B-кабинет (Рестораны и Тойканы)', exact: true })).toBeVisible();
  await page.getByLabel('Название партии', { exact: true }).fill('E2E банкет ' + Date.now());
  await page.getByLabel('Описание и состав партии').fill('Свежие блюда после банкета');
  await page.getByLabel('Приготовлено / годен до').fill('Сегодня');
  await page.getByLabel('Хранение партии').fill('В холодильнике');
  const created = page.waitForResponse(r => r.url().endsWith('/business/batches/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Опубликовать партию', exact: true }).click();
  expect((await created).status()).toBe(201);
  await page.getByLabel('Окно забора ежедневно (Бишкек)').fill('22:30');
  await page.getByLabel('Включить ежедневное напоминание').check();
  await page.getByRole('button', { name: 'Сохранить расписание', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Расписание сохранено');
  await page.getByRole('button', { name: 'Сгенерировать POS API Key', exact: true }).click();
  await expect(page.getByTestId('pos-key')).toContainText('sf_pos_');
  const synced = page.waitForResponse(r => r.url().endsWith('/pos/sync-leftovers/'));
  await page.getByRole('button', { name: 'Симулировать выгрузку с кассы (iiko / Poster)', exact: true }).click();
  const response = await synced;
  expect(response.status()).toBe(201);
  const result = await response.json();
  expect(result.request_ids).toHaveLength(2);
  await expect(page.getByRole('heading', { name: 'Мои достижения (Бейджи)', exact: true })).toBeVisible();
  await expect(page.locator('.achievement')).toHaveCount(6);
  await page.getByRole('button', { name: 'Подключить Telegram-уведомления', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Telegram-уведомления', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Журнал уведомлений', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.getByRole('button', { name: 'ESG-сертификат · Печать / PDF', exact: true }).click();
  await expect(page.locator('.esg-certificate')).toContainText('Ала-Тоо');
  await expect(page.getByRole('button', { name: 'Печать / Сохранить PDF', exact: true })).toBeVisible();
  const pdf = await page.pdf({ format: 'A4', printBackground: true });
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length).toBe(1);
  await page.goto('/#map');
  for (const id of result.request_ids) await expect(page.locator(`[data-request-id="${id}"]`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('farmer feed, map, fractions and daily capacity settings', async ({ page }) => {
  await login(page, 'Фермер / Переработчик');
  await expect(page.getByRole('heading', { name: 'Кабинет фермера', exact: true })).toBeVisible();
  await expect(page.locator('#farmer-map')).toBeVisible();
  await expect(page.locator('[data-farmer-request] a').first()).toHaveAttribute('href', /2gis.kg\/bishkek\/directions\/points\//);
  await expect(page.getByRole('heading', { name: 'Входящие партии · На переработку', exact: true })).toBeVisible();
  const access=await page.evaluate(()=>sessionStorage.getItem('savefood.access'));
  const profile=await (await page.request.get('/api/v1/farmer/profile/',{headers:{Authorization:'Bearer '+access}})).json();
  const testLimit=Number(profile.received_today_kg)+100;
  await page.getByLabel('Лимит приёма на сегодня, кг').fill(String(testLimit));
  await page.getByLabel('Компост', { exact: true }).check();
  await page.getByRole('button', { name: 'Сохранить точку', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Настройки точки сохранены');
  await page.reload();
  await expect.poll(async () => Number(await page.getByLabel('Лимит приёма на сегодня, кг').inputValue())).toBe(testLimit);
  const demo = async role => (await (await page.request.post('/api/v1/auth/demo/', { data: { role } })).json()).access;
  const b2b = await demo('business');
  const batch = await page.request.post('/api/v1/business/batches/', { headers: { Authorization: 'Bearer ' + b2b }, data: { title: 'E2E приёмка ' + Date.now(), description: 'Овощные очистки', weight_kg: 10, food_kind: 'recycling', expiry_info: 'Сегодня', storage_conditions: 'Отдельная тара' } });
  expect(batch.status()).toBe(201);
  const food = await batch.json();
  const volunteer = await demo('volunteer');
  const headers = { Authorization: 'Bearer ' + volunteer };
  expect((await page.request.patch(`/api/v1/requests/${food.id}/accept/`, { headers })).status()).toBe(200);
  expect((await page.request.patch(`/api/v1/requests/${food.id}/pickup/`, { headers })).status()).toBe(200);
  await page.reload();
  const card = page.locator(`[data-farmer-request="${food.id}"]`);
  await card.getByLabel('Фракция приёмки').selectOption('compost');
  const received = page.waitForResponse(r => r.url().endsWith(`/farmer/${food.id}/receive/`));
  await card.getByRole('button', { name: 'Подтвердить приёмку партии', exact: true }).click();
  expect((await received).status()).toBe(200);
  await expect(card).toContainText('Доставлена');
});

test('PWA manifest, service worker, icons and safe offline screen', async ({ page, context }) => {
  await page.goto('/');
  const r = await page.request.get('/manifest.webmanifest');
  expect(r.ok()).toBe(true);
  const manifest = await r.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.theme_color).toBe('#16A34A');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.goto('/#auth');
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname)))).flat());
  expect(cached.some(path => path.startsWith('/api/'))).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Сейчас нет соединения' })).toBeVisible();
  await context.setOffline(false);
});
