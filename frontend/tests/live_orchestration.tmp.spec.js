const { test, expect } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const jsQR = require('jsqr');
const esbuild = require('esbuild');

const NON_FOOD_PNG = '/home/imanchi/.gemini/antigravity/brain/971d5c6d-7d9a-467c-88c5-be1d003ebcc9/scratch/non_food_doc.png';
const PLOV_JPG = path.resolve(__dirname, '../assets/plov.jpg');
const SCRAPS_JPG = path.resolve(__dirname, '../assets/scraps.jpg');
const ADMIN_PASS = 'Hu23BG5tjZU053SXuAGTG8Ov';

function attachErrorCollectors(page) {
  const errors = [];
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('response', res => {
    const url = res.url();
    if (res.status() >= 400 && !url.includes('tile.openstreetmap.org')) {
      errors.push(`http ${res.status()}: ${res.request().method()} ${url}`);
    }
  });
  return errors;
}

async function assertLayoutHealth(page, label = '') {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const broken = [];
          for (const img of document.querySelectorAll('img')) {
            if (img.classList.contains('leaflet-tile')) continue;
            const rect = img.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (!img.complete || img.naturalWidth === 0) {
              broken.push(img.getAttribute('src') || img.alt || 'img');
            }
          }
          return broken;
        }),
      { message: `[${label}] waiting for visible images to finish loading`, timeout: 8000 },
    )
    .toEqual([]);

  const health = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const noHorizontalOverflow = document.documentElement.scrollWidth <= vw;

    const tabbar = document.querySelector('.tabbar');
    const footer = document.querySelector('.screen-footer');
    let tabbarOverlapsFooter = false;
    if (tabbar && footer) {
      const tb = tabbar.getBoundingClientRect();
      const ft = footer.getBoundingClientRect();
      if (tb.height > 0 && ft.height > 0 && ft.bottom > tb.top + 2) {
        tabbarOverlapsFooter = true;
      }
    }

    const modalPanel = document.querySelector('.modal-panel');
    let modalClipped = false;
    if (modalPanel) {
      const m = modalPanel.getBoundingClientRect();
      if (m.left < -1 || m.right > vw + 2 || m.top < -1 || m.bottom > vh + 2) {
        modalClipped = `${Math.round(m.left)},${Math.round(m.top)},${Math.round(m.right)},${Math.round(m.bottom)} vs ${vw}x${vh}`;
      }
    }

    const brandMark = document.querySelector('.brand-logo img, .brand-logo svg');
    const brandVisible = !document.querySelector('.brand-logo') || Boolean(brandMark && brandMark.getBoundingClientRect().width > 0);

    return {
      noHorizontalOverflow,
      tabbarOverlapsFooter,
      modalClipped,
      brandVisible,
    };
  });

  expect(health.noHorizontalOverflow, `[${label}] horizontal overflow`).toBe(true);
  expect(health.tabbarOverlapsFooter, `[${label}] tabbar overlaps footer`).toBe(false);
  expect(health.modalClipped, `[${label}] modal clipped`).toBe(false);
  expect(health.brandVisible, `[${label}] BrandLogo missing`).toBe(true);
}

async function loginDemo(page, label) {
  await page.goto('/#auth');
  await expect(page.locator('[data-screen="auth"]')).toBeVisible();
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.locator('[data-screen="auth"]')).toHaveCount(0, { timeout: 15000 });
}

test('Track 4 & Track 5: Live full 6-role E2E + responsive UI/UX audit (390x844 & 1440x900)', async ({ browser }) => {
  test.setTimeout(240000);

  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    permissions: ['geolocation'],
    geolocation: { latitude: 42.8762, longitude: 74.5903 },
  });
  const desktopCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ['geolocation'],
    geolocation: { latitude: 42.8762, longitude: 74.5903 },
  });

  const mPage = await mobileCtx.newPage();
  const dPage = await desktopCtx.newPage();
  const volPage = await mobileCtx.newPage();
  const mErrors = attachErrorCollectors(mPage);
  const dErrors = attachErrorCollectors(dPage);
  const vErrors = attachErrorCollectors(volPage);

  try {
    // 1. LANDING (Mobile 390x844 + Desktop 1440x900) + Install Modal + Canvas Compression
    for (const [tag, p] of [['home-mobile', mPage], ['home-desktop', dPage]]) {
      await p.goto('/');
      await expect(p.locator('#app-splash')).toHaveCount(0);
      await expect(p.locator('[data-screen="home"]')).toBeVisible();
      await assertLayoutHealth(p, tag);

      const beforeImpact = await p.locator('#impact-result').innerText();
      await p.locator('#impact-slider').fill('25');
      await p.locator('#impact-slider').dispatchEvent('change');
      await expect(p.locator('#weekly-value')).toContainText('25 кг');
      const afterImpact = await p.locator('#impact-result').innerText();
      expect(afterImpact).not.toBe(beforeImpact);

      await p.getByTestId('home-install-btn').click();
      await expect(p.getByTestId('install-modal')).toBeVisible();
      await assertLayoutHealth(p, `${tag}-install-modal`);
      const modalText = await p.getByTestId('install-modal').innerText();
      expect(modalText).not.toMatch(/iPhone|iPad|iOS|App Store|\.ipa/i);
      await p.locator('[data-testid="install-modal"] button[aria-label="Закрыть"]').first().click();
      await expect(p.getByTestId('install-modal')).toHaveCount(0);
    }

    // Verify client canvas compression
    const bundle = esbuild.buildSync({
      entryPoints: [path.resolve(__dirname, '../src/utils/media.ts')],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'MediaUtil',
    });
    await mPage.addScriptTag({ content: bundle.outputFiles[0].text });
    const compressed = await mPage.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 3000;
      c.height = 2000;
      const b = await new Promise(res => c.toBlob(res, 'image/png'));
      const f = await MediaUtil.compressPhoto(new File([b], 'big.png', { type: 'image/png' }));
      const bmp = await createImageBitmap(f);
      const out = { width: bmp.width, height: bmp.height, type: f.type };
      bmp.close();
      return out;
    });
    expect(compressed).toEqual({ width: 1280, height: 853, type: 'image/jpeg' });

    // 2. DONOR <-> VOLUNTEER CYCLE + LIVE GEMINI + NOT_FOOD + RESET + REQUEST DETAIL + PATRONAGE + STORIES + WALLET QR
    await loginDemo(mPage, 'Отправитель');
    await expect(mPage.locator('[data-screen="create"]')).toBeVisible();
    await assertLayoutHealth(mPage, 'donor-create-mobile');

    // Non-food blocked by live Gemini
    expect(fs.existsSync(NON_FOOD_PNG)).toBe(true);
    await mPage.getByLabel('Фото еды', { exact: true }).setInputFiles(NON_FOOD_PNG);
    await mPage.getByLabel('Название еды', { exact: true }).fill(`Документ ${Date.now()}`);
    await mPage.getByLabel('Описание и состав').fill('Лист бумаги');
    await mPage.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
    await mPage.getByLabel('Условия хранения').fill('Нет');
    await mPage.getByLabel('Контактный телефон').fill('+996 555 700 800');
    await mPage.getByLabel('Адрес в Бишкеке').fill('Бишкек, ул. Чуй 150');
    await mPage.getByLabel('Время забора').fill('Сегодня до 21:00');
    await mPage.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();
    await expect(mPage.getByRole('heading', { name: 'Проверьте результат', exact: true })).toBeVisible({ timeout: 30000 });
    await expect(mPage.getByTestId('not-food-banner')).toBeVisible();
    await expect(mPage.getByRole('button', { name: 'Опубликовать заявку' })).toBeDisabled();
    await assertLayoutHealth(mPage, 'donor-verdict-notfood');

    // Switch to real plov photo -> Gemini food verdict -> publish
    await mPage.getByRole('button', { name: 'Загрузить другое фото', exact: true }).click();
    await expect(mPage.locator('[data-screen="create"]')).toBeVisible();
    const foodTitle = `Live E2E Плов ${Date.now()}`;
    await mPage.getByLabel('Фото еды', { exact: true }).setInputFiles(PLOV_JPG);
    await mPage.getByLabel('Название еды', { exact: true }).fill(foodTitle);
    await mPage.getByLabel('Описание и состав').fill('Свежий домашний плов, приготовлен сегодня');
    await mPage.getByLabel('Вес, кг').fill('2.5');
    await mPage.getByLabel('Контактный телефон').fill('+996 555 700 800');
    await mPage.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();
    await expect(mPage.locator('.vision-scanner')).toBeVisible();
    await expect(mPage.getByRole('heading', { name: 'Проверьте результат', exact: true })).toBeVisible({ timeout: 30000 });
    await expect(mPage.getByText('Gemini Vision: фото и описание')).toBeVisible();
    await expect(mPage.getByRole('button', { name: 'Опубликовать заявку' })).toBeEnabled();
    await assertLayoutHealth(mPage, 'donor-verdict-food');

    const createReqPromise = mPage.waitForResponse(r => r.url().endsWith('/api/v1/requests/') && r.request().method() === 'POST');
    await mPage.getByRole('button', { name: 'Опубликовать заявку' }).click();
    const createResp = await createReqPromise;
    expect(createResp.status()).toBe(201);
    const createdFood = await createResp.json();

    // Auto-reset check
    await mPage.goto('/#create');
    await expect(mPage.locator('img[alt="Выбранное фото еды"]')).toHaveCount(0);
    await expect(mPage.getByLabel('Название еды', { exact: true })).toHaveValue('');
    await expect(mPage.getByLabel('Вес, кг')).toHaveValue('1');

    // Direct request detail route + phone/2GIS/OSM check
    await mPage.goto(`/#request/${createdFood.id}`);
    await expect(mPage.locator('[data-screen="request"]')).toBeVisible();
    await expect(mPage.getByRole('heading', { name: foodTitle })).toBeVisible();
    await expect(mPage.locator('a[href="tel:+996555700800"]')).toBeVisible();
    await expect(mPage.locator('a[href*="2gis.kg"]')).toBeVisible();
    await expect(mPage.getByRole('link', { name: 'Открыть в OpenStreetMap ↗' })).toBeVisible();
    await assertLayoutHealth(mPage, 'request-detail');

    // Donor initial balance before pickup
    await mPage.goto('/#tracker');
    await expect(mPage.locator('[data-screen="tracker"]')).toBeVisible();
    const balBefore = Number((await mPage.getByTestId('balance').innerText()).match(/\d+/)[0]);
    await assertLayoutHealth(mPage, 'donor-tracker-mobile');

    // Volunteer flow
    await loginDemo(volPage, 'Волонтёр');
    await expect(volPage.locator('[data-screen="map"]')).toBeVisible();
    await expect.poll(() =>
      volPage.locator('#requests-map img.leaflet-tile').evaluateAll(t => t.some(i => i.complete && i.naturalWidth > 0)),
    ).toBe(true);
    await assertLayoutHealth(volPage, 'volunteer-map-mobile');

    // Filter + route check
    await volPage.getByRole('button', { name: 'Съедобно', exact: true }).click();
    const volCard = volPage.locator(`[data-request-id="${createdFood.id}"]`);
    await expect(volCard).toBeVisible();
    await volCard.getByRole('button', { name: 'Показать маршрут' }).click();
    await expect(volPage.locator('.route-summary a[href*="2gis.kg"]')).toBeVisible();

    // Patronage toggle on #delivery
    await volPage.goto('/#delivery');
    await expect(volPage.getByTestId('volunteer-patronage-card')).toBeVisible();
    await volPage.locator('.patronage-chip').first().click();

    // Accept -> Pickup -> Deliver with photo proof + GPS
    await volPage.goto('/#map');
    await volPage.locator(`[data-request-id="${createdFood.id}"]`).getByRole('button', { name: 'Взять заявку' }).click();
    await expect(volPage.getByRole('heading', { name: 'Проверка при заборе' })).toBeVisible();
    await assertLayoutHealth(volPage, 'volunteer-inspection');
    await volPage.getByLabel('Категория после осмотра').selectOption('EDIBLE');
    await volPage.getByRole('button', { name: 'Подтвердить забор' }).click();
    await expect(volPage.getByTestId('delivery-antifraud-card')).toBeVisible();
    const ptOpt = volPage.locator('#dropoff-point option').filter({ hasText: 'Демо-столовая · Чуй' }).first();
    const ptVal = await ptOpt.getAttribute('value');
    if (ptVal) await volPage.locator('#dropoff-point').selectOption(ptVal);
    await volPage.locator('#delivery-photo').setInputFiles(PLOV_JPG);
    await expect(volPage.getByTestId('delivery-photo-preview')).toBeVisible();
    await volPage.getByTestId('delivery-gps-btn').click();
    await expect(volPage.getByTestId('gps-status-badge')).toContainText('GPS подтверждён рядом с точкой приёма');
    await assertLayoutHealth(volPage, 'volunteer-delivery');
    const delivPromise = volPage.waitForResponse(r => r.url().endsWith(`/requests/${createdFood.id}/deliver/`) && r.request().method() === 'PATCH');
    await volPage.getByRole('button', { name: 'Завершить доставку', exact: true }).click();
    expect((await delivPromise).status()).toBe(200);

    // Donor verifies increased points, 6 badges, leaderboard, 1080x1920 Stories, Wallet QR + jsQR decode
    await mPage.reload();
    await expect(mPage.locator('[data-screen="tracker"]')).toBeVisible();
    const balAfter = Number((await mPage.getByTestId('balance').innerText()).match(/\d+/)[0]);
    expect(balAfter).toBeGreaterThan(balBefore);
    await expect(mPage.getByRole('heading', { name: 'Мои достижения (Бейджи)', exact: true })).toBeVisible();
    expect(await mPage.locator('.achievement').count()).toBe(6);

    await mPage.getByTestId('open-story-btn').click();
    const storyModal = mPage.getByTestId('story-modal');
    await expect(storyModal).toBeVisible();
    await assertLayoutHealth(mPage, 'story-modal-mobile');
    const storyDims = await storyModal.getByTestId('story-preview-img').evaluate(i => ({ w: i.naturalWidth, h: i.naturalHeight }));
    expect(storyDims).toEqual({ w: 1080, h: 1920 });
    await storyModal.getByRole('button', { name: 'Закрыть', exact: true }).first().click();

    await mPage.getByRole('button', { name: 'Бонусы', exact: true }).click();
    await expect(mPage.locator('[data-screen="rewards"]')).toBeVisible();
    await assertLayoutHealth(mPage, 'rewards-mobile');
    const redeemPromise = mPage.waitForResponse(r => /\/rewards\/\d+\/redeem\/$/.test(r.url()) && r.request().method() === 'POST');
    await mPage.locator('[data-reward-id]').filter({ has: mPage.getByRole('heading', { name: 'Демо: кофе и круассан', exact: true }) }).getByRole('button', { name: 'Обменять' }).click();
    const coupon = await (await redeemPromise).json();
    await expect(mPage.getByRole('dialog', { name: 'QR-код награды' })).toBeVisible();
    await assertLayoutHealth(mPage, 'wallet-qr-modal-mobile');
    await mPage.getByRole('button', { name: 'Скопировать код', exact: true }).click();
    const qrPixels = await mPage.locator('#coupon-qr').evaluate(c => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      return { data: Array.from(d.data), width: d.width, height: d.height };
    });
    expect(jsQR(new Uint8ClampedArray(qrPixels.data), qrPixels.width, qrPixels.height)?.data).toBe(coupon.qr_code_token);
    await mPage.getByRole('button', { name: 'Готово', exact: true }).click();

    // Desktop layout spot check on Donor screens
    await loginDemo(dPage, 'Отправитель');
    await assertLayoutHealth(dPage, 'donor-create-desktop');
    await dPage.goto('/#tracker');
    await assertLayoutHealth(dPage, 'donor-tracker-desktop');
    await dPage.goto('/#rewards');
    await assertLayoutHealth(dPage, 'rewards-desktop');

    // 3. MANAGER
    await loginDemo(mPage, 'Менеджер');
    await expect(mPage.locator('[data-screen="manager"]')).toBeVisible();
    await assertLayoutHealth(mPage, 'manager-mobile');
    await mPage.getByRole('button', { name: 'Добавить волонтёра' }).click();
    await expect(mPage.locator('#invite-form')).toBeVisible();
    await assertLayoutHealth(mPage, 'manager-invite-modal');
    const mgrVolEmail = `e2e-mgr-${Date.now()}@example.test`;
    await mPage.getByLabel('Имя и фамилия').fill('Live Волонтер');
    await mPage.getByLabel('Email', { exact: true }).fill(mgrVolEmail);
    await mPage.getByLabel('Телефон').fill('+996555010101');
    await mPage.getByLabel('Временный пароль').fill('Live-vol-pass-123');
    await mPage.getByRole('button', { name: 'Выдать доступ' }).click();
    const mgrCard = mPage.locator('.volunteer').filter({ hasText: mgrVolEmail });
    await expect(mgrCard.getByText('Верифицирован', { exact: true })).toBeVisible();
    await mgrCard.getByRole('button', { name: 'Отозвать доступ' }).click();
    await expect(mgrCard.getByText('Доступ отозван', { exact: true })).toBeVisible();
    await mgrCard.getByRole('button', { name: 'Вернуть доступ' }).click();
    await expect(mgrCard.getByText('Верифицирован', { exact: true })).toBeVisible();

    await loginDemo(dPage, 'Менеджер');
    await assertLayoutHealth(dPage, 'manager-desktop');

    // 4. B2B + QUICK BOX + SCHEDULE + WINNOW + ESG + POS -> MAP
    await loginDemo(mPage, 'B2B · Рестораны и Тойканы');
    await expect(mPage.getByTestId('b2b-quick-box')).toBeVisible();
    await assertLayoutHealth(mPage, 'b2b-mobile');

    await mPage.getByTestId('quick-box-bakery').click();
    await mPage.getByLabel('Название партии', { exact: true }).fill(`Live B2B Банкет ${Date.now()}`);
    await mPage.getByLabel('Описание и состав партии').fill('Свежие горячие блюда');
    await mPage.getByLabel('Приготовлено / годен до').fill('Сегодня');
    await mPage.getByLabel('Хранение партии').fill('В холодильнике');
    await mPage.getByRole('button', { name: 'Опубликовать партию', exact: true }).click();
    await expect(mPage.getByRole('status')).toContainText('Партия');

    await mPage.getByLabel('Окно забора ежедневно (Бишкек)').fill('22:15');
    await mPage.getByLabel('Включить ежедневное напоминание').check();
    await mPage.getByRole('button', { name: 'Сохранить расписание', exact: true }).click();
    await expect(mPage.getByRole('status')).toContainText('Расписание сохранено');

    await expect(mPage.getByTestId('winnow-total-kgs')).toContainText('сом');
    await mPage.getByRole('button', { name: 'Сгенерировать POS API Key', exact: true }).click();
    await expect(mPage.getByTestId('pos-key')).toContainText('sf_pos_');
    const posPromise = mPage.waitForResponse(r => r.url().endsWith('/api/v1/pos/sync-leftovers/') && r.request().method() === 'POST');
    await mPage.getByRole('button', { name: 'Симулировать выгрузку с кассы (iiko / Poster)', exact: true }).click();
    const posResp = await posPromise;
    expect(posResp.status()).toBe(201);
    const posJson = await posResp.json();
    const posReqId = posJson.request_ids[0];

    await mPage.getByRole('button', { name: 'ESG-сертификат · Печать / PDF', exact: true }).click();
    await expect(mPage.getByRole('button', { name: 'Печать / Сохранить PDF', exact: true })).toBeVisible();
    await assertLayoutHealth(mPage, 'b2b-certificate-mobile');

    // Verify POS item visible on Volunteer Map
    await volPage.goto('/#map');
    await expect(volPage.locator(`[data-request-id="${posReqId}"]`)).toBeVisible();

    await loginDemo(dPage, 'B2B · Рестораны и Тойканы');
    await assertLayoutHealth(dPage, 'b2b-desktop');

    // 5. FARMER (Map + Daily Limit + Fractions + Confirm Organic Batch Receipt)
    // Seed a PICKED_UP RECYCLING batch via API so Farmer UI can confirm receipt
    const dTok = await mPage.evaluate(() => sessionStorage.getItem('savefood.access')); // currently B2B
    const farmBatchResp = await mPage.request.post('/api/v1/business/batches/', {
      headers: { Authorization: `Bearer ${dTok}` },
      data: {
        title: `Live ФЕРМА ${Date.now()}`,
        description: 'Овощные очистки на переработку',
        weight_kg: 5,
        food_kind: 'recycling',
        expiry_info: 'Сегодня',
        storage_conditions: 'Комнатная температура',
      },
    });
    expect(farmBatchResp.status()).toBe(201);
    const farmBatch = await farmBatchResp.json();
    const vTok = await volPage.evaluate(() => sessionStorage.getItem('savefood.access'));
    expect((await volPage.request.patch(`/api/v1/requests/${farmBatch.id}/accept/`, { headers: { Authorization: `Bearer ${vTok}` } })).status()).toBe(200);
    expect((await volPage.request.patch(`/api/v1/requests/${farmBatch.id}/pickup/`, { headers: { Authorization: `Bearer ${vTok}` }, data: {} })).status()).toBe(200);

    await loginDemo(mPage, 'Фермер / Переработчик');
    await expect(mPage.locator('[data-screen="farmer"]')).toBeVisible();
    await expect.poll(() =>
      mPage.locator('#farmer-map img.leaflet-tile').evaluateAll(t => t.some(i => i.complete && i.naturalWidth > 0)),
    ).toBe(true);
    await mPage.getByLabel('Лимит приёма на сегодня, кг').fill('150');
    await mPage.getByLabel('Компост', { exact: true }).check();
    await mPage.getByRole('button', { name: 'Сохранить точку', exact: true }).click();
    await expect(mPage.getByRole('status')).toContainText('Настройки точки сохранены');
    const fCard = mPage.locator(`[data-farmer-request="${farmBatch.id}"]`);
    await expect(fCard).toBeVisible();
    await fCard.getByLabel('Фракция приёмки').selectOption('compost');
    await fCard.getByRole('button', { name: 'Подтвердить приёмку партии', exact: true }).click();
    await expect(fCard).toContainText('Доставлена');
    await assertLayoutHealth(mPage, 'farmer-mobile');

    await loginDemo(dPage, 'Фермер / Переработчик');
    await assertLayoutHealth(dPage, 'farmer-desktop');

    // 6. CUSTOM ADMIN /#admin (ALL 5 TABS on 390x844 & 1440x900) + RESERVE /admin/
    for (const [tag, p, width] of [['admin-mobile', mPage, 390], ['admin-desktop', dPage, 1440]]) {
      const tabId = tab => (width < 1024 ? `admin-mobile-tab-${tab}` : `admin-tab-${tab}`);
      await loginDemo(p, 'Администратор');
      await expect(p.locator('[data-screen="admin"]')).toBeVisible();
      await expect(p.getByTestId('admin-tg-feed')).toBeVisible();
      await assertLayoutHealth(p, `${tag}-overview`);

      await p.getByTestId(tabId('requests')).click();
      await expect(p.locator('[data-admin-request-id]').first()).toBeVisible();
      await assertLayoutHealth(p, `${tag}-requests`);

      await p.getByTestId(tabId('dropoff')).click();
      const admMap = p.locator('#admin-dropoff-map');
      await expect(admMap).toBeVisible();
      await assertLayoutHealth(p, `${tag}-dropoff`);
      const ptName = `Audit Pt ${width} ${Date.now()}`;
      const latIn = p.locator('#admin-dropoff-form [name="latitude"]');
      const prevLat = await latIn.inputValue();
      const box = await admMap.boundingBox();
      await p.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
      await expect.poll(() => latIn.inputValue()).not.toBe(prevLat);
      await p.locator('#admin-dropoff-form [name="name"]').fill(ptName);
      await p.locator('#admin-dropoff-form [name="facility_kind"]').selectOption('shelter');
      await p.locator('#admin-dropoff-form [name="address"]').fill('Бишкек, тест');
      await p.locator('#admin-dropoff-form button[type="submit"]').click();
      const newPtCard = p.locator('[data-admin-point-id]').filter({ hasText: ptName });
      await expect(newPtCard).toBeVisible();
      await newPtCard.getByRole('button', { name: 'Удалить' }).click();
      await expect(newPtCard).toHaveCount(0);

      await p.getByTestId(tabId('team')).click();
      await expect(p.getByTestId('admin-orgs-list')).toBeVisible();
      await expect(p.getByTestId('admin-users-list')).toBeVisible();
      await assertLayoutHealth(p, `${tag}-team`);

      await p.getByTestId(tabId('rewards')).click();
      const rewTitle = `Audit Reward ${width} ${Date.now()}`;
      await p.locator('#admin-reward-form [name="sponsor_name"]').fill('AuditBrand');
      await p.locator('#admin-reward-form [name="title"]').fill(rewTitle);
      await p.locator('#admin-reward-form [name="description"]').fill('Audit');
      await p.locator('#admin-reward-form [name="points_cost"]').fill('111');
      await p.locator('#admin-reward-form button[type="submit"]').click();
      const rewCard = p.locator('[data-admin-reward-id]').filter({ hasText: rewTitle });
      await expect(rewCard).toBeVisible();
      await assertLayoutHealth(p, `${tag}-rewards`);
      await rewCard.getByRole('button', { name: 'Удалить' }).click();
      await expect(rewCard).toHaveCount(0);
    }

    // Reserve Django Admin login via Playwright
    await dPage.goto('/admin/login/');
    await dPage.locator('input[name="username"]').fill('pitch-admin@savefood.test');
    await dPage.locator('input[name="password"]').fill(ADMIN_PASS);
    await dPage.locator('input[type="submit"]').click();
    await expect(dPage).toHaveURL(/\/admin\/$/);
    await expect(dPage.locator('#site-name')).toBeVisible();

    expect(mErrors, 'Mobile console/network errors').toEqual([]);
    expect(dErrors, 'Desktop console/network errors').toEqual([]);
    expect(vErrors, 'Volunteer console/network errors').toEqual([]);
  } finally {
    await mobileCtx.close();
    await desktopCtx.close();
  }
});
