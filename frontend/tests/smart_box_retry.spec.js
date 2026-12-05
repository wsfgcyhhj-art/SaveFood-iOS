const { test, expect } = require('@playwright/test');
const path = require('node:path');

function buildConfigPayload() {
  return {
    app_name: 'SaveFood',
    city: 'Бишкек',
    city_prepositional: 'Бишкеке',
    frontend_url: 'http://localhost:4173',
    telegram_bot_username: '',
    demo_enabled: true,
    apk_download_url: '/downloads/SaveFood.apk',
    map_default_center: { lat: 42.8746, lng: 74.5698, zoom: 13 },
    gps_verified_radius_m: 500,
    impact_rates: {
      co2_per_kg: 2.5,
      portion_weight_kg: 0.4,
      story_portion_weight_kg: 0.375,
      points_per_kg_estimate: 10,
      food_value_kgs_per_kg: 380,
      waste_disposal_kgs_per_kg: 18,
      weeks_per_year: 52,
      avg_speed_kmh: 15,
    },
    demo_roles: [
      { role: 'donor', label: 'Отправитель', icon: 'gift' },
    ],
    dictionaries: {
      roles: { donor: 'Отправитель', volunteer: 'Волонтёр' },
      statuses: { CREATED: 'Создана', READY_FOR_PICKUP: 'Готова к забору' },
      status_steps: ['CREATED', 'ACCEPTED', 'PICKED_UP', 'DELIVERED'],
      categories: { EDIBLE: 'Съедобно', RECYCLING: 'На переработку', NOT_FOOD: 'Не является едой' },
      storage_requirements: { ROOM_TEMP: 'Комнатная температура' },
      facility_kinds: { smart_box: 'Умный эко-бокс' },
      food_kinds: [],
      fractions: {},
      quick_box_presets: [],
      donor_sample_presets: [],
    },
  };
}

async function generateLargeJpegBuffer(page, width = 1800, height = 1350) {
  const base64 = await page.evaluate(
    ({ w, h }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const imgData = ctx.createImageData(w, h);
      const data = imgData.data;
      let seed = 1337;
      for (let i = 0; i < data.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = seed & 0xff;
        data[i + 1] = (seed >>> 8) & 0xff;
        data[i + 2] = (seed >>> 16) & 0xff;
        data[i + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    },
    { w: width, h: height },
  );
  return Buffer.from(base64, 'base64');
}

test('smart box loads dynamic metadata, compresses 2400x1800 photo <300KB, handles Retry UI, and resets without reload', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('ERR_TIMED_OUT')) consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/boxes/station_01/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        name: 'Динамическая станция Бишкек-Центр',
        address: 'пр. Чуй, 155',
        is_active: true,
        is_full: false,
        fill_percent: 15,
      }),
    }),
  );

  let scanAttempt = 0;
  let uploadedBytes = 0;
  await page.route('**/api/v1/boxes/station_01/scan/', async route => {
    scanAttempt += 1;
    const postBody = route.request().postDataBuffer();
    uploadedBytes = postBody ? postBody.length : 0;
    expect(postBody.toString()).toMatch(/name="sender_liability_accepted"\r\n\r\ntrue/);
    if (scanAttempt === 1) {
      await route.abort('timedout');
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        is_edible: true,
        ai_category: 'edible',
        box_number: 1,
        box_label: 'Бокс №1 — Для людей',
        command: '1',
        points_earned: 60,
        ai_comment: 'Свежие продукты, пригодны для передачи волонтёрам.',
      }),
    });
  });

  await page.goto('/#box/station_01');
  await expect(page.getByTestId('smart-box-station-card')).toContainText('Динамическая станция Бишкек-Центр');
  await expect(page.getByTestId('smart-box-station-card')).toContainText('пр. Чуй, 155');

  const bigPhoto = await generateLargeJpegBuffer(page);
  expect(bigPhoto.length).toBeGreaterThan(300 * 1024);

  await page.locator('input[type="file"]').setInputFiles({
    name: 'camera-48mp.jpg',
    mimeType: 'image/jpeg',
    buffer: bigPhoto,
  });

  await expect(page.getByTestId('compressed-photo-size')).toBeVisible();
  const sizeText = await page.getByTestId('compressed-photo-size').innerText();
  const sizeKb = parseInt(sizeText, 10);
  expect(sizeKb).toBeGreaterThan(0);
  expect(sizeKb).toBeLessThan(300);

  await page.getByTestId('smart-box-submit').click();
  await expect(page.getByTestId('sender-liability-modal')).toBeVisible();
  expect(scanAttempt).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
  expect(scanAttempt).toBe(0);
  await page.getByTestId('smart-box-submit').click();
  await page.getByRole('button', { name: 'Подтверждаю ответственность за продукты' }).click();
  expect(await page.evaluate(() => localStorage.getItem('savefood_liability_accepted'))).toBe('1');

  await expect(page.getByTestId('retry-banner')).toBeVisible();
  await expect(page.getByTestId('retry-button')).toBeVisible();
  await expect(page.getByTestId('compressed-photo-size')).toBeVisible();

  await page.getByTestId('retry-button').click();

  await expect(page.getByTestId('smart-box-verdict')).toContainText('Открыт Бокс №1 — Для людей');
  await expect(page.getByTestId('smart-box-verdict')).not.toContainText('+60 баллов');
  expect(scanAttempt).toBe(2);
  expect(uploadedBytes).toBeLessThan(310 * 1024);

  await page.evaluate(() => {
    window.__noReloadFlag = true;
  });
  await page.getByTestId('smart-box-scan-again').click();
  await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
  await expect(page.getByTestId('smart-box-upload')).toBeVisible();
  const survived = await page.evaluate(() => Boolean(window.__noReloadFlag));
  expect(survived).toBe(true);

  await page.reload();
  await page.locator('input[type="file"]').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await page.getByTestId('smart-box-submit').click();
  await expect(page.getByTestId('smart-box-verdict')).toContainText('Открыт Бокс №1 — Для людей');
  await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
  expect(scanAttempt).toBe(3);

  expect(consoleErrors.filter(msg => !msg.includes('net::ERR_TIMED_OUT'))).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('smart box shows 404 screen for missing station and full warning when is_full=true', async ({ page }) => {
  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/boxes/missing_box/', route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Станция не найдена.' }) }),
  );
  await page.route('**/api/v1/boxes/full_box/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'full_box',
        name: 'Станция №2 — Юг',
        address: 'ул. Ахунбаева, 10',
        is_active: true,
        is_full: true,
        fill_percent: 90,
      }),
    }),
  );

  await page.goto('/#box/missing_box');
  await expect(page.getByTestId('smart-box-not-found')).toBeVisible();

  await page.goto('/#box/full_box');
  await expect(page.getByTestId('smart-box-full-warning')).toContainText('90%');
});

test('DonorCreatePage keeps photo on network failure and succeeds on Retry', async ({ page }) => {
  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/auth/demo/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access: 'demo-access',
        refresh: 'demo-refresh',
        user: { id: 1, email: 'donor@demo.savefood.test', full_name: 'Демо', role: 'donor', phone: '+996 555 000 101', points_balance: 500 },
      }),
    }),
  );
  await page.route('**/api/v1/users/me/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 1, email: 'donor@demo.savefood.test', full_name: 'Демо', role: 'donor', phone: '+996 555 000 101', points_balance: 500 }),
    }),
  );

  let analyzeAttempt = 0;
  await page.route('**/api/v1/ai/analyze-food/', async route => {
    analyzeAttempt += 1;
    if (analyzeAttempt === 1) {
      await route.abort('failed');
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        is_food: true,
        photo_matches_description: true,
        food_type: 'Плов',
        ai_category: 'EDIBLE',
        ai_comment: 'Свежий плов.',
        storage_requirement: 'FRIDGE',
        safe_window_hours: 3,
        estimated_portions: 4,
        co2_saved_kg: 2.5,
        points_reward: 60,
        source: 'gemini',
      }),
    });
  });

  await page.route('**/api/v1/requests/my/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }),
  );
  await page.goto('/?demo=1#auth');
  await page.getByRole('button', { name: 'Отправитель', exact: true }).click();
  await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
  await page.goto('/#create');

  await page.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await page.getByLabel('Название еды', { exact: true }).fill('Плов');
  await page.getByLabel('Описание и состав').fill('Свежий плов');
  await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
  await page.getByLabel('Условия хранения').fill('Холодильник');
  await page.getByLabel('Контактный телефон').fill('+996 555 123 456');
  await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Чуй 155');
  await page.getByLabel('Время забора').fill('Сегодня до 20:00');
  await page.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();

  await expect(page.getByTestId('retry-banner')).toBeVisible();
  await page.getByTestId('retry-button').click();

  await expect(page.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible();
  expect(analyzeAttempt).toBe(2);
  let publishes = 0;
  await page.route('**/api/v1/requests/', route => {
    publishes += 1;
    expect(route.request().postDataBuffer().toString()).toMatch(/name="sender_liability_accepted"\r\n\r\ntrue/);
    return route.fulfill({ status: 201, json: { id: 100, status: 'CREATED' } });
  });
  await page.getByRole('button', { name: 'Опубликовать заявку', exact: true }).click();
  await expect(page.getByTestId('sender-liability-modal')).toBeVisible();
  expect(publishes).toBe(0);
  await page.getByRole('button', { name: 'Подтверждаю ответственность за продукты' }).click();
  await expect(page).toHaveURL(/#tracker$/);
  expect(publishes).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('savefood_liability_accepted:1'))).toBe('1');
});

test('QrScannerModal opens from header, decodes the station QR photo, and exposes station QR download', async ({ page }) => {
  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/requests/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }),
  );
  await page.route('**/api/v1/stats/summary/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        total_requests: 0, created_requests: 0, accepted_requests: 0, picked_up_requests: 0,
        delivered_requests: 0, saved_edible_weight_kg: 0, recycled_weight_kg: 0,
        total_processed_weight_kg: 0, active_volunteers_count: 0, organizations_count: 0, dropoff_points_count: 0,
      }),
    }),
  );
  await page.route('**/api/v1/boxes/station_01/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        name: 'Умный эко-бокс SaveFood №1 — Бишкек',
        address: 'Бишкек, проспект Чуй, 155',
        is_active: true,
        is_full: false,
        fill_percent: 0,
      }),
    }),
  );

  await page.goto('/#home');
  await page.getByTestId('header-qr-scan-btn').click();
  await expect(page.getByTestId('qr-scanner-modal')).toBeVisible();
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Сфотографировать QR', { exact: true }).click(),
  ]);
  await fileChooser.setFiles(path.resolve(__dirname, '../public/downloads/station_01-qr.png'));

  await expect(page).toHaveURL(/#box\/station_01/);
  await expect(page.getByTestId('smart-box-station-card')).toContainText('Умный эко-бокс SaveFood №1 — Бишкек');
  await expect(page.getByTestId('download-station-qr')).toHaveAttribute('href', '/downloads/station_01-qr.png');
  const dlRes = await page.request.get('/downloads/station_01-qr.png');
  expect(dlRes.status()).toBe(200);
});

test('QrScannerModal works in Capacitor/standalone mode at 390x844 and decodes station_01 QR photo', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.Capacitor = { isNativePlatform: () => true };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
      },
      configurable: true,
    });
  });

  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/requests/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }),
  );
  await page.route('**/api/v1/stats/summary/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        total_requests: 0, created_requests: 0, accepted_requests: 0, picked_up_requests: 0,
        delivered_requests: 0, saved_edible_weight_kg: 0, recycled_weight_kg: 0,
        total_processed_weight_kg: 0, active_volunteers_count: 0, organizations_count: 0, dropoff_points_count: 0,
      }),
    }),
  );
  await page.route('**/api/v1/boxes/station_01/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        name: 'Умный эко-бокс SaveFood №1 — Бишкек',
        address: 'Бишкек, проспект Чуй, 155',
        is_active: true,
        is_full: false,
        fill_percent: 0,
      }),
    }),
  );

  await page.goto('/#home');
  await expect(page.getByTestId('header-qr-scan-btn')).toBeVisible();
  await expect(page.getByTestId('home-qr-scan-btn')).toBeVisible();

  await page.getByTestId('home-qr-scan-btn').click();
  await expect(page.getByTestId('qr-scanner-modal')).toBeVisible();
  await expect(page.getByTestId('qr-scanner-viewport')).toHaveCount(0);
  await expect(page.getByTestId('qr-camera-fallback-hint')).toBeVisible();
  await expect(page.getByTestId('qr-photo-btn')).toHaveClass(/\bprimary\b/);
  await expect(page.getByTestId('qr-photo-input')).toHaveAttribute('capture', 'environment');

  await page.getByTestId('qr-photo-input').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await expect(page.getByTestId('qr-scanner-modal').getByRole('alert')).toContainText('QR-код станции на фото не найден');

  await page.getByTestId('qr-photo-input').setInputFiles(path.resolve(__dirname, '../public/downloads/station_01-qr.png'));

  await expect(page).toHaveURL(/#box\/station_01/);
  await expect(page.getByTestId('smart-box-station-card')).toContainText('Умный эко-бокс SaveFood №1 — Бишкек');
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('Volunteer logs in from /#box/station_01 via returnHash, opens both boxes, and resets station at 390x844', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.setViewportSize({ width: 390, height: 844 });

  const volunteerUser = {
    id: 42,
    email: 'volunteer@savefood.test',
    full_name: 'Улар Волонтёр',
    phone: '+996 555 111 222',
    role: 'volunteer',
    organization: 1,
    points_balance: 120,
    is_verified: true,
    is_email_verified: true,
    created_at: '2026-12-01T10:00:00Z',
  };

  let stationState = {
    box_id: 'station_01',
    name: 'Умный эко-бокс SaveFood №1 — Бишкек',
    address: 'Бишкек, проспект Чуй, 155',
    is_active: true,
    is_full: true,
    fill_percent: 85,
    pending_pickups_count: 2,
  };
  const actionsSent = [];

  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/auth/login/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ access: 'vol-access', refresh: 'vol-refresh' }),
    }),
  );
  await page.route('**/api/v1/users/me/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(volunteerUser) }),
  );
  await page.route('**/api/v1/boxes/station_01/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stationState) }),
  );
  await page.route('**/api/v1/boxes/station_01/control/', async route => {
    const payload = route.request().postDataJSON();
    actionsSent.push(payload.action);
    if (payload.action === 'open_both') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          box_id: 'station_01',
          action: 'open_both',
          command: 'O',
          picked_up_count: 0,
          station_is_full: true,
          fill_percent: 85,
        }),
      });
      return;
    }
    stationState = { ...stationState, is_full: false, fill_percent: 0, pending_pickups_count: 0 };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        action: 'close_and_reset',
        command: 'C',
        picked_up_count: 2,
        station_is_full: false,
        fill_percent: 0,
      }),
    });
  });

  await page.goto('/#box/station_01');
  await expect(page.getByTestId('smart-box-volunteer-login')).toBeVisible();
  await page.getByTestId('smart-box-volunteer-login').click();

  await expect(page.locator('[data-screen="auth"]')).toBeVisible();
  await page.locator('input[name="email"]').fill('volunteer@savefood.test');
  await page.locator('input[name="password"]').fill('SecretPass123');
  await page.locator('#auth-form button[type="submit"]').click();

  await expect(page).toHaveURL(/#box\/station_01/);
  await expect(page.getByTestId('volunteer-box-panel')).toBeVisible();
  await expect(page.getByTestId('volunteer-box-status')).toContainText('85%');
  await expect(page.getByTestId('volunteer-box-status')).toContainText('Заполнен');

  await page.getByTestId('box-ctrl-open-both').click();
  await expect(page.getByTestId('volunteer-box-feedback')).toContainText('Команда #O');

  await page.getByTestId('box-ctrl-close-reset').click();
  await expect(page.getByTestId('volunteer-box-feedback')).toContainText('Забрано заявок: 2');
  await expect(page.getByTestId('volunteer-box-status')).toContainText('Свободен');
  await expect(page.getByTestId('volunteer-box-status')).toContainText('0%');

  await page.getByTestId('smart-box-tab-donor').click();
  await expect(page.getByTestId('smart-box-upload')).toBeVisible();

  expect(actionsSent).toEqual(['open_both', 'close_and_reset']);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('smart box compresses photo <=140KB and ignores late response after timeout RetryBanner at 390x844', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const origSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, delay, ...args) => {
      const nextDelay = delay === 22000 ? 350 : delay;
      return origSetTimeout(fn, nextDelay, ...args);
    };
  });

  await page.route('**/api/v1/config/', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildConfigPayload()) }),
  );
  await page.route('**/api/v1/boxes/station_01/', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        name: 'Умный эко-бокс SaveFood №1 — Бишкек',
        address: 'пр. Чуй, 155',
        is_active: true,
        is_full: false,
        fill_percent: 0,
        pending_pickups_count: 0,
      }),
    }),
  );

  let scanAttempt = 0;
  let abortedFirst = false;
  page.on('requestfailed', req => {
    if (req.url().includes('/api/v1/boxes/station_01/scan/') && scanAttempt === 1) {
      abortedFirst = true;
    }
  });

  await page.route('**/api/v1/boxes/station_01/scan/', async route => {
    scanAttempt += 1;
    if (scanAttempt === 1) {
      await new Promise(resolve => setTimeout(resolve, 1100));
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            box_id: 'station_01',
            is_edible: true,
            ai_category: 'edible',
            box_number: 1,
            box_label: 'Бокс №1 — Для людей',
            command: '1',
            points_earned: 60,
            ai_comment: 'Поздний ответ первого запроса.',
          }),
        });
      } catch {
        // Request already aborted by AbortController
      }
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        box_id: 'station_01',
        is_edible: true,
        ai_category: 'edible',
        box_number: 1,
        box_label: 'Бокс №1 — Для людей',
        command: '1',
        points_earned: 60,
        ai_comment: 'Свежий плов, можно передать людям.',
      }),
    });
  });

  await page.goto('/#box/station_01');
  await page.locator('input[type="file"]').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await expect(page.getByTestId('compressed-photo-size')).toBeVisible();
  const sizeKb = parseInt(await page.getByTestId('compressed-photo-size').innerText(), 10);
  expect(sizeKb).toBeGreaterThan(0);
  expect(sizeKb).toBeLessThanOrEqual(140);

  await page.getByTestId('smart-box-submit').click();
  await page.getByRole('button', { name: 'Подтверждаю ответственность за продукты' }).click();

  await expect(page.getByTestId('retry-banner')).toBeVisible();
  await expect(page.getByTestId('retry-banner')).toHaveAttribute('data-error-kind', 'TIMEOUT');

  // Wait past the 1100ms delayed first response and confirm verdict never auto-opens.
  await page.waitForTimeout(1300);
  await expect(page.getByTestId('smart-box-verdict')).toHaveCount(0);
  await expect(page.getByTestId('retry-banner')).toBeVisible();
  expect(abortedFirst).toBe(true);

  await page.getByTestId('retry-button').click();
  await expect(page.getByTestId('smart-box-verdict')).toContainText('Открыт Бокс №1 — Для людей');
  expect(scanAttempt).toBe(2);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('smart box accepts registration consent and recovers legacy validation without a yellow banner', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('savefood.access', 'demo-access'));
  await page.route('**/api/v1/config/', route => route.fulfill({ json: buildConfigPayload() }));
  await page.route('**/api/v1/users/me/', route => route.fulfill({ json: {
    id: 1, email: 'donor@example.test', full_name: 'Демо', role: 'donor',
    terms_accepted_at: '2026-12-05T12:00:00Z', liability_accepted_at: null,
  } }));
  await page.route('**/api/v1/boxes/station_01/', route => route.fulfill({ json: {
    box_id: 'station_01', name: 'Умный эко-бокс', address: 'Бишкек', is_active: true, is_full: false,
    fill_percent: 0, pending_pickups_count: 0,
  } }));
  let attempts = 0;
  await page.route('**/api/v1/boxes/station_01/scan/', route => {
    attempts += 1;
    expect(route.request().postDataBuffer().toString()).toMatch(/name="sender_liability_accepted"\r\n\r\ntrue/);
    expect(route.request().headers().authorization).toBe('Bearer demo-access');
    if (attempts === 2) return route.fulfill({ status: 400, json: {
      sender_liability_accepted: ['Необходимо подтвердить ответственность отправителя'],
    } });
    return route.fulfill({ json: {
      box_id: 'station_01', is_edible: false, ai_category: 'not_food', box_number: null,
      command: null, points_earned: 0, ai_comment: 'На фото нет еды.',
    } });
  });

  await page.goto('/#box/station_01');
  const selectPhoto = () => page.locator('input[type="file"]').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await selectPhoto();
  await page.getByTestId('smart-box-submit').click();
  await expect(page.getByTestId('smart-box-verdict')).toBeVisible();
  await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
  expect(attempts).toBe(1);

  await page.getByTestId('smart-box-scan-again').click();
  await selectPhoto();
  await page.getByTestId('smart-box-submit').click();
  await expect(page.getByTestId('sender-liability-modal')).toBeVisible();
  await expect(page.getByTestId('retry-banner')).toHaveCount(0);
  await expect(page.getByText('sender_liability_accepted:', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Подтверждаю ответственность за продукты' }).click();
  await expect(page.getByTestId('smart-box-verdict')).toBeVisible();
  expect(attempts).toBe(3);
});
