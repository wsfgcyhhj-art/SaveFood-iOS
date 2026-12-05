const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function login(page, label) {
  await page.goto('/?demo=1#auth');
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.locator('[data-screen="auth"]')).toHaveCount(0);
}

test('non-food photo blocks publish button with warning banner and NOT_FOOD badge', async ({ page }) => {
  await login(page, 'Отправитель');
  await page.goto('/#create');

  await page.route('**/api/v1/ai/analyze-food/', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      is_food: false,
      photo_matches_description: false,
      food_type: 'Не является едой',
      ai_category: 'NOT_FOOD',
      ai_comment: 'На фотографии изображён человек, продуктов питания не обнаружено.',
      points_reward: 0,
      source: 'gemini',
    }),
  }));

  await page.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
  await page.getByLabel('Название еды', { exact: true }).fill('Селфи тест');
  await page.getByLabel('Описание и состав').fill('Просто фото');
  await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
  await page.getByLabel('Условия хранения').fill('Нет');
  await page.getByLabel('Контактный телефон').fill('+996 555 777 888');
  await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Чуй 1');
  await page.getByLabel('Время забора').fill('Сегодня до 20:00');
  await page.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible();
  await expect(page.getByTestId('not-food-banner')).toContainText('На фото не обнаружена еда. Загрузите чёткое фото продукта или блюда');
  await expect(page.locator('.badge.red')).toContainText('Не еда');
  await expect(page.getByRole('button', { name: 'Опубликовать заявку' })).toBeDisabled();
});

test('mismatched text and food photo shows mismatch warning and does not hallucinate sealed drinks', async ({ page }) => {
  await login(page, 'Отправитель');
  await page.goto('/#create');

  await page.route('**/api/v1/ai/analyze-food/', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      is_food: true,
      photo_matches_description: false,
      food_type: 'Выпечка и хлебобулочные изделия',
      ai_category: 'EDIBLE',
      ai_comment: 'Описание указывает напитки, но на фото изображена выпечка. Упаковка не видна.',
      points_reward: 80,
      source: 'gemini',
    }),
  }));

  await page.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/bread.jpg'));
  await page.getByLabel('Название еды', { exact: true }).fill('Напитки');
  await page.getByLabel('Описание и состав').fill('Напитки');
  await page.getByLabel('Вес, кг').fill('2');
  await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
  await page.getByLabel('Условия хранения').fill('Комнатная температура');
  await page.getByLabel('Контактный телефон').fill('+996 555 777 888');
  await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Советская 10');
  await page.getByLabel('Время забора').fill('Сегодня 18:00');
  await page.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible();
  await expect(page.getByTestId('mismatch-banner')).toContainText('Фото не совпадает с описанием');
  const verdictText = await page.locator('[data-screen="verdict"]').innerText();
  expect(verdictText).not.toContain('Напитки запечатаны');
  await expect(page.getByRole('button', { name: 'Опубликовать заявку' })).toBeEnabled();
  await expect(page.getByTestId('sender-liability-modal')).toHaveCount(0);
});

test('publishing a valid request with phone resets the create form and opens directly via #request/<id>', async ({ browser }) => {
  const donorContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const volunteerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const donor = await donorContext.newPage();
  const volunteer = await volunteerContext.newPage();
  const errors = [];
  for (const page of [donor, volunteer]) page.on('pageerror', e => errors.push(e.message));
  try {
    await login(donor, 'Отправитель');
    await donor.goto('/#create');

    const phoneInput = donor.getByLabel('Контактный телефон');
    await expect(phoneInput).toHaveAttribute('placeholder', '+996 XXX XXX XXX');
    await expect(phoneInput).toHaveValue(/\+996/);

    const uniqueTitle = `Сброс и ссылка ${Date.now()}`;
    const phone = '+996 555 987 654';
    await donor.getByLabel('Фото еды', { exact: true }).setInputFiles(path.resolve(__dirname, '../assets/plov.jpg'));
    await donor.getByLabel('Название еды', { exact: true }).fill(uniqueTitle);
    await donor.getByLabel('Описание и состав').fill('Свежий домашний плов для проверки сброса');
    await donor.getByLabel('Вес, кг').fill('2.5');
    await donor.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
    await donor.getByLabel('Условия хранения').fill('В холодильнике');
    await phoneInput.fill(phone);
    await donor.getByLabel('Адрес в Бишкеке').fill('Бишкек, ул. Московская 45');
    await donor.getByLabel('Время забора').fill('Сегодня 19:00-21:00');
    await donor.getByRole('button', { name: 'Проверить через ИИ', exact: true }).click();
    await expect(donor.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible();

    const created = donor.waitForResponse(r => r.url().endsWith('/api/v1/requests/') && r.request().method() === 'POST');
    await donor.getByRole('button', { name: 'Опубликовать заявку' }).click();
    if (await donor.getByTestId('sender-liability-modal').isVisible()) {
      await donor.getByRole('button', { name: 'Подтверждаю ответственность за продукты' }).click();
    }
    const resp = await created;
    expect(resp.status()).toBe(201);
    const food = await resp.json();
    expect(food.contact_phone).toBe(phone);

    // Check form reset completely after 201 Created
    await donor.goto('/#create');
    await expect(donor.locator('img[alt="Выбранное фото еды"]')).toHaveCount(0);
    await expect(donor.getByLabel('Название еды', { exact: true })).toHaveValue('');
    await expect(donor.getByLabel('Описание и состав')).toHaveValue('');
    await expect(donor.getByLabel('Вес, кг')).toHaveValue('1');
    await expect(donor.getByLabel('Время забора')).toHaveValue('');
    await donor.goto('/#verdict');
    await expect(donor.getByText('Сначала загрузите фото и выполните анализ.')).toBeVisible();

    // Notify with a direct link. Reveal the phone only after acceptance.
    await login(volunteer, 'Волонтёр');
    const access = await volunteer.evaluate(() => localStorage.getItem('savefood.access'));
    const tgData = await (await volunteer.request.get('/api/v1/telegram/link/', {
      headers: { Authorization: 'Bearer ' + access },
    })).json();
    const notif = tgData.notifications.find(n => n.text.includes(`#${food.id}`));
    expect(notif).toBeTruthy();
    expect(notif.text).not.toContain(phone);
    expect(notif.text).toContain(`/#request/${food.id}`);
    expect(notif.text).toContain('2gis.kg');

    // Open direct request detail route /#request/<id>
    await volunteer.goto(`/#request/${food.id}`);
    await expect(volunteer.locator('[data-screen="request"]')).toBeVisible();
    await expect(volunteer.locator('.food-photo--detail')).toBeVisible();
    await expect(volunteer.getByRole('heading', { name: uniqueTitle })).toBeVisible();
    await expect(volunteer.getByText('Свежий домашний плов для проверки сброса')).toBeVisible();
    await expect(volunteer.getByText('Сегодня 19:00-21:00')).toBeVisible();
    await expect(volunteer.getByText('Откроется после принятия')).toBeVisible();
    await expect(volunteer.locator('a[href*="2gis.kg"]')).toBeVisible();
    await expect(volunteer.getByRole('link', { name: 'Открыть в OpenStreetMap ↗' })).toHaveAttribute('href', /openstreetmap\.org\/\?mlat=/);
    await expect(volunteer.getByRole('button', { name: 'Взять заявку' })).toBeVisible();

    // Also verify /requests/<id> path alias redirects to /#request/<id>
    await volunteer.goto(`/requests/${food.id}`);
    await expect(volunteer.locator('[data-screen="request"]')).toBeVisible();
    await expect(volunteer.getByRole('heading', { name: uniqueTitle })).toBeVisible();
    await volunteer.getByRole('button', { name: 'Взять заявку' }).click();
    await expect(volunteer.getByRole('heading', { name: 'Проверка при заборе' })).toBeVisible();
    const telLink = volunteer.locator('a.phone-link');
    await expect(telLink).toHaveAttribute('href', 'tel:+996555987654');
    await expect(telLink).toContainText(phone);
    expect(errors).toEqual([]);
  } finally {
    await donorContext.close();
    await volunteerContext.close();
  }
});
