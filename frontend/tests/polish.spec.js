const {test,expect}=require('@playwright/test');
const path=require('node:path');
for(const viewport of [{width:390,height:844},{width:768,height:1024},{width:1440,height:900}]) test(`polished flows at ${viewport.width}`,async({browser})=>{
 const context=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.goto('/');await expect(page.locator('#impact-slider')).toBeVisible();const before=await page.locator('#impact-result').innerText();await page.locator('#impact-slider').fill('40');await expect(page.locator('#weekly-value')).toHaveText('40 кг');expect(await page.locator('#impact-result').innerText()).not.toBe(before);
 await page.goto('/?demo=1#auth');await page.getByRole('button',{name:'Отправитель',exact:true}).click();await expect(page.locator('.presets .preset')).toHaveCount(0);
 await page.route('**/api/v1/ai/analyze-food/',async route=>{const response=await route.fetch();await new Promise(resolve=>setTimeout(resolve,1200));await route.fulfill({response});});
 await page.getByLabel('Фото еды',{exact:true}).setInputFiles(path.resolve(__dirname,'../assets/bread.jpg'));
 await page.getByLabel('Название еды',{exact:true}).fill('Выпечка');
 await page.getByLabel('Описание и состав').fill('Свежий хлеб и выпечка');
 await page.getByLabel('Дата приготовления / срок годности').fill('Сегодня');
 await page.getByLabel('Условия хранения').fill('Комнатная температура');
 await page.getByLabel('Контактный телефон').fill('+996 555 000 101');
 await page.getByLabel('Адрес в Бишкеке').fill('Бишкек, Чуй');
 await page.getByLabel('Время забора').fill('Сегодня 18:00');
 const analysis=page.waitForResponse(r=>r.url().endsWith('/ai/analyze-food/'));await page.getByRole('button',{name:'Проверить через ИИ',exact:true}).click();await expect(page.locator('.vision-scanner')).toBeVisible();expect((await analysis).status()).toBe(200);await expect(page.getByRole('heading',{name:'Результат',exact:true})).toBeVisible();
 await page.goto('/#rewards');
 await page.getByRole('button', { name: 'Обменять', exact: true }).first().click();
 await page.getByRole('button', { name: 'Готово', exact: true }).click();
 await page.getByRole('button', { name: 'Показать QR', exact: true }).first().click();
 const token=await page.getByTestId('coupon-token').innerText();await page.getByRole('button',{name:'Скопировать код',exact:true}).click();await expect(page.getByRole('button',{name:'Скопировано!',exact:true})).toBeVisible();expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(token);await page.getByRole('button',{name:'Готово',exact:true}).click();
 await page.goto('/?demo=1#auth');await page.getByRole('button',{name:'Волонтёр',exact:true}).click();await page.locator('[data-request-id]').first().getByRole('button',{name:'Показать маршрут',exact:true}).click();await expect(page.locator('.route-summary a')).toHaveAttribute('href',/https:\/\/2gis.kg\/bishkek\/directions\/points\//);await expect(page.locator('.leaflet-overlay-pane path')).toBeAttached();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('camera photo compression preserves aspect ratio and caps at 896px', async ({ page }) => {
 const { buildSync } = require('esbuild');
 const bundle = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/utils/media.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Polish',
  define: { 'import.meta.env': '{}' },
 });
 await page.goto('/');
 await page.addScriptTag({ content: bundle.outputFiles[0].text });
 const result = await page.evaluate(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 3000;
  canvas.height = 2000;
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  const file = await Polish.compressPhoto(new File([blob], 'camera.png', { type: 'image/png' }));
  const bitmap = await createImageBitmap(file);
  const result = { width: bitmap.width, height: bitmap.height, type: file.type };
  bitmap.close();
  return result;
 });
 expect(result).toEqual({ width: 896, height: 597, type: 'image/jpeg' });
});

test('farmer tooltip treats untrusted food titles as text',async({page})=>{
 await page.route('**/api/v1/farmer/incoming/',route=>route.fulfill({json:[{id:999999,title:'<img src=x onerror="window.auditXss=true">',description:'test',status:'CREATED',final_category:'RECYCLING',weight_kg:1,latitude:42.8746,longitude:74.5698}]}));
 await page.goto('/?demo=1#auth');await page.getByRole('button',{name:'Фермер / Переработчик',exact:true}).click();await expect(page.locator('[data-farmer-request="999999"]')).toBeVisible();await expect(page.locator('#farmer-map')).toBeVisible();await page.locator('#farmer-map .eco-marker').last().hover({force:true});await expect(page.locator('.leaflet-tooltip')).toContainText('<img');await expect(page.locator('.leaflet-tooltip img')).toHaveCount(0);expect(await page.evaluate(()=>window.auditXss)).toBeUndefined();
});

test('arbitrary callback fragments cannot silently log a browser into another account',async({page})=>{
 const response=await page.request.post('/api/v1/auth/demo/',{data:{role:'volunteer'}});expect(response.status()).toBe(200);const token=await response.json();await page.goto('/auth/google/callback#access='+token.access+'&refresh='+token.refresh);await expect(page.locator('[data-screen="auth"]')).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('savefood.access'))).toBeNull();
});
