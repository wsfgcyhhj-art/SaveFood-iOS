const { test, expect } = require('@playwright/test');
const path = require('node:path');
const jsQR = require('jsqr');

for (const viewport of [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  test.describe(`Admin Command Center & Mobile App UX (${viewport.name} ${viewport.width}x${viewport.height})`, () => {
    test('home screen opens Install App modal with Android APK, QR and web notice without iOS/IPA mentions or console errors', async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('console', msg => {
        if (msg.type() === 'error') errors.push('console.error: ' + msg.text());
      });

      try {
        await page.goto('/');
        await expect(page.getByTestId('home-install-btn')).toBeVisible();
        await expect(page.getByTestId('header-install-btn')).toBeVisible();
        // Wait for 350ms splash screen fade-out & removal
        await expect(page.locator('#app-splash')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // Open Install App modal
        await page.getByTestId('home-install-btn').click();
        const modal = page.getByTestId('install-modal');
        await expect(modal).toBeVisible();
        await expect(modal.getByRole('heading', { name: 'Скачать приложение SaveFood' })).toBeVisible();
        await expect(modal.getByTestId('install-pwa-btn')).toBeVisible();

        // Ensure zero iOS / IPA / Safari / SideStore / AltStore mentions
        const modalText = await modal.innerText();
        expect(modalText).not.toMatch(/iOS|iPhone|iPad|Safari|SaveFood\.ipa|SideStore|AltStore|App Store/i);
        expect(modalText).toContain('мобильном браузере');

        // Verify Android APK button and HTTP 200 download; IPA must be 404
        const apkBtn = modal.getByTestId('download-apk-btn');
        await expect(apkBtn).toBeVisible();
        await expect(apkBtn).toHaveAttribute('href', '/downloads/SaveFood.apk');
        const apkResp = await page.request.head('/downloads/SaveFood.apk');
        expect(apkResp.status()).toBe(200);
        expect(Number(apkResp.headers()['content-length'] || 0)).toBeGreaterThan(100000);
        const ipaResp = await page.request.head('/downloads/SaveFood.ipa');
        expect(ipaResp.status()).toBe(404);

        // Verify QR canvas renders a decodable QR pointing to origin
        const qrCanvas = modal.locator('#install-app-qr');
        await expect(qrCanvas).toBeVisible();
        await expect.poll(async () => {
          return qrCanvas.evaluate(canvas => {
            if (!canvas.width || !canvas.height) return 0;
            const ctx = canvas.getContext('2d');
            return ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(v => v !== 0) ? 1 : 0;
          });
        }).toBe(1);
        const pixels = await qrCanvas.evaluate(canvas => {
          const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          return { data: Array.from(img.data), width: img.width, height: img.height };
        });
        const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
        expect(decoded?.data).toContain('http');

        // Tap PWA install button (should display helpful hint without console errors)
        await modal.getByTestId('install-pwa-btn').click();
        await expect(modal.getByTestId('pwa-install-hint')).toBeVisible();

        // Close modal
        await modal.getByRole('button', { name: 'Закрыть', exact: true }).first().click();
        await expect(modal).toHaveCount(0);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });

    test('admin login opens Command Center with all 5 tabs, moderation, map dropoff creation, and reward creation', async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('console', msg => {
        if (msg.type() === 'error') errors.push('console.error: ' + msg.text());
      });

      const tabTestId = tab => (viewport.width < 1024 ? `admin-mobile-tab-${tab}` : `admin-tab-${tab}`);

      try {
        // Seed a disposable request via donor API for moderation test
        const donorLogin = await page.request.post('/api/v1/auth/demo/', { data: { role: 'donor' } });
        expect(donorLogin.status()).toBe(200);
        const donorToken = (await donorLogin.json()).access;
        const modTitle = `E2E Модерация ${viewport.name} ${Date.now()}`;
        const createdReq = await page.request.post('/api/v1/requests/', {
          headers: { Authorization: 'Bearer ' + donorToken },
          data: {
            title: modTitle,
            description: 'Свежий домашний суп для проверки модерации',
            weight_kg: '2.50',
            contact_phone: '+996 555 909 808',
            address: 'Бишкек, ул. Токтогула 90',
            pickup_time_window: 'Сегодня 18:00',
            latitude: '42.874600',
            longitude: '74.569800',
          },
        });
        expect(createdReq.status()).toBe(201);
        const reqObj = await createdReq.json();

        // Login as Admin via demo button -> redirects to /#admin Command Center
        await page.goto('/#auth');
        await page.getByRole('button', { name: 'Администратор', exact: true }).click();
        await expect(page.locator('[data-screen="admin"]')).toBeVisible();
        expect(page.url()).toContain('#admin');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // Tab 1: Overview & Analytics
        await expect(page.getByTestId('kpi-saved-kg')).toBeVisible();
        await expect(page.getByTestId('kpi-recycled-kg')).toBeVisible();
        await expect(page.getByTestId('kpi-co2-kg')).toBeVisible();
        await expect(page.getByTestId('kpi-users-total')).toBeVisible();
        await expect(page.getByTestId('kpi-requests')).toBeVisible();
        await expect(page.getByTestId('kpi-coupons')).toBeVisible();
        await expect(page.locator('.dist-donut svg circle').first()).toBeVisible();
        await expect(page.getByTestId('admin-tg-feed')).toBeVisible();

        // Tab 2: Request Moderation
        await page.getByTestId(tabTestId('requests')).click();
        const reqCard = page.locator(`[data-admin-request-id="${reqObj.id}"]`);
        await expect(reqCard).toBeVisible();
        await expect(reqCard.locator('a[href="tel:+996555909808"]')).toBeVisible();
        await reqCard.getByRole('button', { name: 'Перевести в переработку' }).click();
        await expect(reqCard).toContainText('На переработку');
        await reqCard.getByRole('button', { name: 'Подтвердить съедобность' }).click();
        await expect(reqCard).toContainText('Съедобно');
        await reqCard.getByRole('button', { name: 'Отменить заявку' }).click();
        await expect(reqCard).toContainText('Отменена');
        await reqCard.getByRole('button', { name: 'Удалить' }).click();
        await expect(page.locator(`[data-admin-request-id="${reqObj.id}"]`)).toHaveCount(0);

        // Tab 3: Dropoff Points (Map)
        await page.getByTestId(tabTestId('dropoff')).click();
        const mapEl = page.locator('#admin-dropoff-map');
        await expect(mapEl).toBeVisible();
        const latInput = page.locator('#admin-dropoff-form [name="latitude"]');
        const lngInput = page.locator('#admin-dropoff-form [name="longitude"]');
        const prevLat = await latInput.inputValue();
        const box = await mapEl.boundingBox();
        await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
        await expect.poll(() => latInput.inputValue()).not.toBe(prevLat);
        expect(await lngInput.inputValue()).toMatch(/^74\./);

        const pointName = `E2E Приют ${viewport.name} ${Date.now()}`;
        await page.locator('#admin-dropoff-form [name="name"]').fill(pointName);
        await page.locator('#admin-dropoff-form [name="facility_kind"]').selectOption('shelter');
        await page.locator('#admin-dropoff-form [name="address"]').fill('Бишкек, ул. Ибраимова 22');
        await page.locator('#admin-dropoff-form [name="daily_limit_kg"]').fill('90');
        await page.locator('#admin-dropoff-form button[type="submit"]').click();
        const pointCard = page.locator('[data-admin-point-id]').filter({ hasText: pointName });
        await expect(pointCard).toBeVisible();
        await pointCard.getByRole('button', { name: 'Удалить' }).click();
        await expect(pointCard).toHaveCount(0);

        // Tab 4: Team & Organizations
        await page.getByTestId(tabTestId('team')).click();
        await expect(page.getByTestId('admin-orgs-list')).toBeVisible();
        await expect(page.getByTestId('admin-users-list')).toBeVisible();
        await page.locator('#admin-user-search').fill('donor@demo.savefood.test');
        await expect(page.locator('[data-admin-user-id]')).toHaveCount(1);
        await page.locator('[data-admin-user-id]').first().getByRole('button', { name: 'Баллы ±' }).click();
        await expect(page.locator('[data-admin-points-form]')).toBeVisible();

        // Tab 5: Rewards Catalog
        await page.getByTestId(tabTestId('rewards')).click();
        const rewardTitle = `E2E Награда ${viewport.name} ${Date.now()}`;
        await page.locator('#admin-reward-form [name="sponsor_name"]').fill('EcoPartner');
        await page.locator('#admin-reward-form [name="title"]').fill(rewardTitle);
        await page.locator('#admin-reward-form [name="description"]').fill('Тестовая награда из Command Center');
        await page.locator('#admin-reward-form [name="points_cost"]').fill('180');
        await page.locator('#admin-reward-form [name="stock_quantity"]').fill('12');
        await page.locator('#admin-reward-form button[type="submit"]').click();
        const rewardCard = page.locator('[data-admin-reward-id]').filter({ hasText: rewardTitle });
        await expect(rewardCard).toBeVisible();

        // Verify immediately visible in donor rewards API
        const pubRewards = await (await page.request.get('/api/v1/rewards/')).json();
        const list = Array.isArray(pubRewards) ? pubRewards : pubRewards.results;
        expect(list.some(item => item.title === rewardTitle)).toBe(true);

        // Cleanup test reward
        await rewardCard.getByRole('button', { name: 'Удалить' }).click();
        await expect(rewardCard).toHaveCount(0);

        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });

    test('B2B 1-tap quick-box, Winnow som savings, Stories 1080x1920 PNG, OLIO patronage, AI safety and photo+GPS delivery', async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        permissions: ['geolocation'],
        geolocation: { latitude: 42.8762, longitude: 74.5903 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('console', msg => {
        if (msg.type() === 'error') errors.push('console.error: ' + msg.text());
      });

      const createdIds = [];
      try {
        // 1. B2B 1-tap Quick Box (TGTG) + Winnow som savings + Instagram Stories 1080x1920
        await page.goto('/#auth');
        await page.getByRole('button', { name: 'B2B · Рестораны и Тойканы', exact: true }).click();
        await expect(page.getByTestId('b2b-quick-box')).toBeVisible();
        await expect(page.getByTestId('winnow-savings-card')).toBeVisible();
        await expect(page.getByTestId('winnow-total-kgs')).toContainText('сом');

        const quickRespPromise = page.waitForResponse(
          r => r.url().endsWith('/api/v1/business/quick-box/') && r.request().method() === 'POST',
        );
        await page.getByTestId('quick-box-bakery').click();
        const quickResp = await quickRespPromise;
        expect(quickResp.status()).toBe(201);
        const quickFood = await quickResp.json();
        createdIds.push(quickFood.id);
        expect(Number(quickFood.weight_kg)).toBe(4);
        expect(quickFood.storage_requirement).toBe('ROOM_TEMP');

        // Generate Instagram Stories 1080x1920 PNG card
        await page.getByTestId('open-story-btn').click();
        const storyModal = page.getByTestId('story-modal');
        await expect(storyModal).toBeVisible();
        const storyImg = storyModal.getByTestId('story-preview-img');
        await expect(storyImg).toBeVisible();
        const dims = await storyImg.evaluate(img => ({ w: img.naturalWidth, h: img.naturalHeight }));
        expect(dims).toEqual({ w: 1080, h: 1920 });
        await expect(storyModal.getByTestId('story-download-btn')).toHaveAttribute('href', /^data:image\/png;base64,/);
        await storyModal.getByTestId('story-share-btn').click();
        await storyModal.getByRole('button', { name: 'Закрыть', exact: true }).first().click();
        await expect(storyModal).toHaveCount(0);

        // 2. Volunteer: AI safety badges on #request/<id>, OLIO patronage, and Photo + GPS delivery proof
        await page.goto('/#auth');
        await page.getByRole('button', { name: 'Волонтёр', exact: true }).click();
        await expect(page.locator('[data-screen="map"]')).toBeVisible();

        // Check OLIO patronage card on volunteer deliveries screen
        await page.goto('/#delivery');
        const patCard = page.getByTestId('volunteer-patronage-card');
        await expect(patCard).toBeVisible();
        const firstDistBtn = patCard.locator('.patronage-chip').first();
        await firstDistBtn.click();
        await expect(firstDistBtn).toBeVisible();

        // Open request detail -> check AI safety audit strip (storage, window, portions)
        await page.goto(`/#request/${quickFood.id}`);
        await expect(page.getByTestId('ai-safety-strip')).toBeVisible();
        await expect(page.getByTestId('ai-safety-strip')).toContainText('Комнатная температура');
        await expect(page.getByTestId('ai-safety-strip')).toContainText('До 24 ч');

        // Accept -> Pickup -> Delivery with compressed photo + GPS verification
        await page.getByRole('button', { name: 'Взять заявку' }).click();
        await expect(page.getByRole('heading', { name: 'Проверка при заборе' })).toBeVisible();
        await page.getByRole('button', { name: 'Подтвердить забор' }).click();
        await expect(page.getByTestId('delivery-antifraud-card')).toBeVisible();

        // Select the demo point at 42.8762, 74.5903 matching our spoofed geolocation
        const pointOption = page.locator('#dropoff-point option').filter({ hasText: 'Демо-столовая · Чуй' }).first();
        const pointVal = await pointOption.getAttribute('value');
        if (pointVal) await page.locator('#dropoff-point').selectOption(pointVal);

        await page.locator('#delivery-photo').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
        await expect(page.getByTestId('delivery-photo-preview')).toBeVisible();

        await page.getByTestId('delivery-gps-btn').click();
        await expect(page.getByTestId('gps-status-badge')).toContainText('GPS подтверждён рядом с точкой приёма');

        const deliverPromise = page.waitForResponse(
          r => r.url().endsWith(`/api/v1/requests/${quickFood.id}/deliver/`) && r.request().method() === 'PATCH',
        );
        await page.getByRole('button', { name: 'Завершить доставку', exact: true }).click();
        const deliverResp = await deliverPromise;
        expect(deliverResp.status()).toBe(200);
        const delivered = await deliverResp.json();
        expect(delivered.gps_verified).toBe(true);
        expect(delivered.delivery_distance_m).toBeLessThanOrEqual(500);
        expect(delivered.delivery_photo).toContain('/media/requests/deliveries/');

        // Verify no overflow and zero console errors
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        // Cleanup disposable E2E request via admin API
        if (createdIds.length) {
          const adminLogin = await page.request.post('/api/v1/auth/demo/', { data: { role: 'admin' } });
          if (adminLogin.ok()) {
            const tok = (await adminLogin.json()).access;
            for (const id of createdIds) {
              await page.request.delete(`/api/v1/admin-console/requests/${id}/`, {
                headers: { Authorization: 'Bearer ' + tok },
              });
            }
          }
        }
        await context.close();
      }
    });
  });
}
