import type { FoodRequest, ImpactRates } from '../types';

export function downloadRescueStory(food: FoodRequest, rates: ImpactRates) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось создать изображение Stories.');

  const palette = getComputedStyle(document.documentElement);
  const canvasColor = palette.getPropertyValue('--text-primary').trim();
  const light = palette.getPropertyValue('--bg-surface').trim();
  const accent = palette.getPropertyValue('--brand-soft').trim();
  const weight = Number(food.weight_kg);
  const kilograms = weight.toLocaleString('ru-RU');
  const portions = Math.round(weight / rates.story_portion_weight_kg).toLocaleString('ru-RU');
  const co2 = Math.round(weight * rates.co2_per_kg).toLocaleString('ru-RU');

  ctx.fillStyle = canvasColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const text = (value: string, y: number, font: string, color = light) => {
    ctx.fillStyle = color;
    ctx.font = font + ' Manrope, sans-serif';
    ctx.fillText(value, 84, y, 912);
  };

  text('SaveFood', 186, '700 58px', accent);
  text('Еда нашла', 614, '700 112px');
  text('свой адрес', 740, '700 112px');
  text(kilograms + ' кг', 1080, '800 208px', accent);
  text(portions + ' порций', 1280, '700 56px');
  text(co2 + ' кг предотвращённого CO₂', 1380, '600 50px');
  text('История спасения еды', 1690, '500 48px', accent);

  const download = document.createElement('a');
  download.download = `savefood-story-${food.id}.png`;
  download.href = canvas.toDataURL('image/png');
  download.click();
}
