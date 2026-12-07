const { test, expect } = require('@playwright/test');
const path = require('node:path');

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`Согласия и Google ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test('открывает публичные документы и сохраняет незавершённую регистрацию', async ({ page }) => {
      await page.route('**/api/v1/auth/config/', route =>
        route.fulfill({ json: { google_client_id: '', google_auth_enabled: false } }));
      await page.goto('/#auth');
      await expect(page.getByRole('button', { name: 'Войти через Google' })).toBeDisabled();
      await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
      const name = page.getByLabel('Имя', { exact: true });
      await name.fill('Айбек Алиев');
      const submit = page.getByRole('button', { name: 'Создать аккаунт', exact: true });
      await expect(submit).toBeDisabled();
      for (const [title, hash] of [
        ['Условия использования', '#terms'],
        ['Политика конфиденциальности', '#privacy'],
      ]) {
        const popupPromise = page.waitForEvent('popup');
        await page.locator('.app-footer').getByRole('link', { name: title }).click();
        const document = await popupPromise;
        await expect(document).toHaveURL(new RegExp(`${hash}$`));
        await expect(document.getByRole('heading', { name: title, exact: true })).toBeVisible();
        await expect(document.getByRole('button', { name: 'Назад' })).toBeVisible();
        await document.close();
        await expect(name).toHaveValue('Айбек Алиев');
      }
      const consent = page.getByRole('checkbox', { name: /Я согласен/ });
      await expect(consent).not.toBeChecked();
      await consent.check();
      await expect(submit).toBeEnabled();
    });

    test('блокирует публикацию до явного подтверждения ответственности', async ({ page }) => {
      await page.route('**/api/v1/users/me/', async route => {
        const response = await route.fetch();
        const user = await response.json();
        await route.fulfill({ response, json: { ...user, terms_accepted_at: null, liability_accepted_at: null } });
      });
      await page.goto('/?demo=1#auth');
      await page.getByRole('button', { name: 'Отправитель', exact: true }).click();
      await expect(page).toHaveURL(/#create$/);
      await page.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
      await page.getByLabel('Название еды', { exact: true }).fill('Свежий плов');
      await page.getByLabel('Описание и состав').fill('Рис, морковь и мясо');
      await page.getByLabel('Вес, кг', { exact: true }).fill('2');
      await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
      await page.getByLabel('Условия хранения').fill('В холодильнике');
      await page.getByLabel('Контактный телефон').fill('+996 555 777 888');
      await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Чуй 1');
      await page.getByLabel('Время забора').fill('Сегодня до 20:00');
      await page.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();

      const publish = page.getByRole('button', { name: 'Опубликовать заявку', exact: true });
      await publish.click();
      await expect(page.getByTestId('sender-liability-modal')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
      await expect(publish).toBeEnabled();
    });

    test('использует кнопку GIS, запрашивает согласие у нового пользователя и возвращает его к боксу', async ({ page }) => {
      const login = await page.request.post('/api/v1/auth/demo/', { data: { role: 'volunteer' } });
      expect(login.ok()).toBeTruthy();
      const tokens = await login.json();
      const profile = await page.request.get('/api/v1/users/me/', {
        headers: { Authorization: `Bearer ${tokens.access}` },
      });
      expect(profile.ok()).toBeTruthy();
      const user = await profile.json();

      await page.route('**/api/v1/auth/config/', route =>
        route.fulfill({ json: { google_client_id: 'test-client', google_auth_enabled: true } }));
      await page.route('https://accounts.google.com/gsi/client?*', route => route.fulfill({
        contentType: 'application/javascript',
        body: `window.google = { accounts: { id: {
          initialize(options) { this.options = options; },
          renderButton(target) {
            const button = document.createElement('button');
            button.textContent = 'Войти через Google';
            button.onclick = () => this.options.callback({ credential: 'mock-signed-token' });
            target.append(button);
          }
        } } };`,
      }));
      const submissions = [];
      await page.route('**/api/v1/auth/google/', route => {
        const payload = route.request().postDataJSON();
        submissions.push(payload);
        if (!payload.terms_accepted) {
          return route.fulfill({ status: 400, json: { code: 'terms_required', detail: 'Примите условия.' } });
        }
        return route.fulfill({ json: { ...tokens, user, is_new_user: true } });
      });

      await page.goto('/#box/station_01');
      await page.getByTestId('smart-box-volunteer-login').click();
      const google = page.getByRole('button', { name: 'Войти через Google' });
      await expect(google).toBeEnabled();
      await google.click();
      const submit = page.getByRole('button', { name: 'Создать аккаунт через Google' });
      await expect(submit).toBeDisabled();
      await page.getByRole('radio', { name: 'Хочу помогать как волонтёр' }).click();
      await page.getByRole('checkbox', { name: /Я согласен/ }).check();
      await submit.click();
      await expect(page).toHaveURL(/#box\/station_01$/);
      await expect(page.getByTestId('volunteer-box-panel')).toBeVisible();
      expect(submissions).toEqual([
        { credential: 'mock-signed-token', role: 'donor', terms_accepted: false },
        { credential: 'mock-signed-token', role: 'volunteer', terms_accepted: true },
      ]);
    });
  });
}
