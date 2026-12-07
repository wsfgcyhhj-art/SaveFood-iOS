const { test, expect } = require('@playwright/test');
const path = require('node:path');
const jsQR = require('jsqr');

test.describe('Production User Flow (Mobile 390x844)', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    permissions: ['geolocation'],
    geolocation: { latitude: 42.8762, longitude: 74.5903 },
  });

  test('gates demo buttons behind ?demo=1 and hides install UI inside standalone PWA and Capacitor APK', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await page.goto('/');
      await expect(page.getByTestId('header-install-btn')).toHaveCount(0);
      await expect(page.getByTestId('home-install-btn')).toHaveCount(0);

      await page.goto('/#auth');
      await expect(page.getByText('Быстрый вход (Тест-роли)')).toHaveCount(0);
      await page.goto('/?demo=1#auth');
      await expect(page.getByText('Быстрый вход (Тест-роли)')).toBeVisible();
      for (const label of [
        'Отправитель',
        'Волонтёр',
        'Менеджер',
        'Администратор',
        'B2B · Рестораны и Тойканы',
        'Фермер / Переработчик',
      ]) {
        await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
      }

      // Simulate standalone PWA mode and verify install button & modal are completely hidden
      const standaloneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await standaloneCtx.addInitScript(() => {
        const origMatchMedia = window.matchMedia.bind(window);
        window.matchMedia = query => {
          if (query === '(display-mode: standalone)') {
            return {
              matches: true,
              media: query,
              onchange: null,
              addListener: () => {},
              removeListener: () => {},
              addEventListener: () => {},
              removeEventListener: () => {},
              dispatchEvent: () => false,
            };
          }
          return origMatchMedia(query);
        };
      });
      const pwaPage = await standaloneCtx.newPage();
      await pwaPage.goto('/?demo=1#auth');
      await pwaPage.getByRole('button', { name: 'Отправитель', exact: true }).click();
      await expect(pwaPage.locator('[data-screen="auth"]')).toHaveCount(0);
      await pwaPage.goto('/#profile');
      await expect(pwaPage.locator('[data-screen="profile"]')).toBeVisible();
      await expect(pwaPage.getByTestId('profile-install-btn')).toHaveCount(0);
      await expect(pwaPage.getByTestId('install-modal')).toHaveCount(0);
      await standaloneCtx.close();

      // Simulate Capacitor native Android APK and verify install button & modal are completely hidden
      const capCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await capCtx.addInitScript(() => {
        window.Capacitor = { isNativePlatform: () => true };
      });
      const capPage = await capCtx.newPage();
      await capPage.goto('/?demo=1#auth');
      await capPage.getByRole('button', { name: 'Отправитель', exact: true }).click();
      await expect(capPage.locator('[data-screen="auth"]')).toHaveCount(0);
      await capPage.goto('/#profile');
      await expect(capPage.locator('[data-screen="profile"]')).toBeVisible();
      await expect(capPage.getByTestId('profile-install-btn')).toHaveCount(0);
      await expect(capPage.getByTestId('install-modal')).toHaveCount(0);
      await capCtx.close();
    } finally {
      await context.close();
    }
  });

  test('two newly registered real users complete full cycle with deep link return, phone privacy, delivery proof and QR coupon', async ({ browser }) => {
    const donorCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const volCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['geolocation'],
      geolocation: { latitude: 42.8762, longitude: 74.5903 },
    });
    const donor = await donorCtx.newPage();
    const volunteer = await volCtx.newPage();
    const errors = [];
    for (const p of [donor, volunteer]) {
      p.on('pageerror', e => errors.push(e.message));
    }

    const ts = Date.now();
    const donorEmail = `prod-donor-${ts}@example.test`;
    const donorPhone = '+996 555 212 313';
    const volEmail = `prod-vol-${ts}@example.test`;
    const volPhone = '+996 555 414 515';
    const foodTitle = `Плов прод ${ts}`;

    try {
      // 1. Register real donor
      await donor.goto('/#auth');
      await donor.getByRole('button', { name: 'Регистрация', exact: true }).click();
      await donor.getByTestId('register-role-donor').click();
      await donor.getByLabel('Имя').fill('Айбек Отправитель');
      await donor.getByLabel('Телефон').fill(donorPhone);
      await donor.getByLabel('Email', { exact: true }).fill(donorEmail);
      await donor.getByLabel('Пароль', { exact: true }).fill('Prod-pass-1234');
      await donor.getByRole('checkbox', { name: /Я согласен/ }).check();
      await donor.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();

      await expect(donor.getByRole('heading', { name: 'Мои заявки', exact: true })).toBeVisible();
      await donor.goto('/#profile');
      await expect(donor.getByRole('heading', { name: 'Айбек Отправитель' })).toBeVisible();
      await expect(donor.getByText(donorPhone)).toBeVisible();
      await expect(donor.getByRole('button', { name: /Telegram/i })).toBeVisible();
      expect(await donor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      // 2. Donor creates request with real photo (no demo buttons on create screen)
      await donor.goto('/#create');
      await expect(donor.getByRole('button', { name: 'Использовать фото для демо' })).toHaveCount(0);
      await expect(donor.locator('.presets .preset')).toHaveCount(0);
      await donor.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
      await donor.getByLabel('Название еды', { exact: true }).fill(foodTitle);
      await donor.getByLabel('Описание и состав').fill('Свежий домашний плов в контейнере');
      await donor.getByLabel('Вес, кг').fill('6');
      await donor.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
      await donor.getByLabel('Условия хранения').fill('Холодильник');
      await expect(donor.getByLabel('Контактный телефон')).toHaveValue(donorPhone);
      await donor.getByLabel('Адрес в Бишкеке').fill('Бишкек, ул. Киевская 100');
      await donor.getByLabel('Время забора').fill('Сегодня до 21:00');
      await donor.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();
      await expect(donor.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible();

      const createPromise = donor.waitForResponse(r => r.url().endsWith('/api/v1/requests/') && r.request().method() === 'POST');
      await donor.getByRole('button', { name: 'Опубликовать заявку', exact: true }).click();
      const createResp = await createPromise;
      expect(createResp.status()).toBe(201);
      await expect(donor.getByTestId('sender-liability-modal')).toHaveCount(0);
      const food = await createResp.json();

      // 3. Unauthenticated courier opens deep link /#request/<id> -> sees phone hidden -> registers as courier -> returns to request
      await volunteer.goto(`/#request/${food.id}`);
      await expect(volunteer.getByRole('heading', { name: foodTitle })).toBeVisible();
      await expect(volunteer.getByText('Откроется после принятия')).toBeVisible();
      await expect(volunteer.getByText(donorPhone)).toHaveCount(0);

      await volunteer.getByRole('button', { name: 'Войти, чтобы взять заявку', exact: true }).click();
      await volunteer.getByRole('button', { name: 'Регистрация', exact: true }).click();
      await volunteer.getByTestId('register-role-volunteer').click();
      await volunteer.getByLabel('Имя').fill('Тимур Курьер');
      await volunteer.getByLabel('Телефон').fill(volPhone);
      await volunteer.getByLabel('Email', { exact: true }).fill(volEmail);
      await volunteer.getByLabel('Пароль', { exact: true }).fill('Prod-pass-1234');
      await volunteer.getByRole('checkbox', { name: /Я согласен/ }).check();
      await volunteer.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();

      // Automatically returned to deep-linked request
      await expect(volunteer.locator('[data-screen="request"]')).toBeVisible();
      await expect(volunteer.getByRole('heading', { name: foodTitle })).toBeVisible();
      await expect(volunteer.getByRole('button', { name: 'Взять заявку', exact: true })).toBeVisible();

      // 4. Accept -> phone becomes visible -> Pickup -> Deliver with photo & GPS
      await volunteer.getByRole('button', { name: 'Взять заявку', exact: true }).click();
      await expect(volunteer.getByRole('heading', { name: 'Проверка при заборе' })).toBeVisible();
      await expect(volunteer.locator(`a[href="tel:${donorPhone.replace(/\s+/g, '')}"]`)).toBeVisible();
      await volunteer.getByRole('button', { name: 'Подтвердить забор', exact: true }).click();
      await expect(volunteer.getByRole('heading', { name: 'Доставка', exact: true })).toBeVisible();

      await volunteer.locator('#delivery-photo').setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
      await expect(volunteer.getByTestId('delivery-photo-preview')).toBeVisible();
      await volunteer.getByTestId('delivery-gps-btn').click();
      await expect(volunteer.getByTestId('gps-status-badge')).toBeVisible();

      const deliverPromise = volunteer.waitForResponse(r => r.url().endsWith(`/api/v1/requests/${food.id}/deliver/`) && r.request().method() === 'PATCH');
      await volunteer.getByRole('button', { name: 'Завершить доставку', exact: true }).click();
      expect((await deliverPromise).status()).toBe(200);
      await expect(volunteer.getByRole('heading', { name: 'Мои доставки', exact: true })).toBeVisible();
      expect(await volunteer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      // 5. Donor receives points and redeems a QR coupon
      await donor.goto('/#rewards');
      await expect(donor.getByTestId('balance')).not.toHaveText('0 баллов');
      const redeemBtn = donor.locator('[data-reward-id] button:not([disabled])').first();
      await expect(redeemBtn).toBeVisible();
      const redeemPromise = donor.waitForResponse(r => /\/rewards\/\d+\/redeem\/$/.test(r.url()) && r.request().method() === 'POST');
      await redeemBtn.click();
      const coupon = await (await redeemPromise).json();
      await expect(donor.getByRole('dialog', { name: 'QR-код награды' })).toBeVisible();
      const pixels = await donor.locator('#coupon-qr').evaluate(canvas => {
        const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        return { data: Array.from(img.data), width: img.width, height: img.height };
      });
      expect(jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)?.data).toBe(coupon.qr_code_token);

      expect(errors).toEqual([]);
    } finally {
      await donorCtx.close();
      await volCtx.close();
    }
  });
});
