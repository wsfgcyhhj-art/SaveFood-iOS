import { esc, icon, button, BrandLogo } from './ui.js';

export const storyState = {
  open: false,
  dataUrl: '',
  blob: null,
  shareHint: '',
};

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadLogoImage() {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/icon-192.png';
  });
}

export async function buildImpactStory({ user, metrics = {}, badges = [], roleLabel = '' }) {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Background emerald gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0B1912');
  bg.addColorStop(0.48, '#123322');
  bg.addColorStop(1, '#15803D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Soft ambient light circles
  const glow1 = ctx.createRadialGradient(880, 320, 40, 880, 320, 460);
  glow1.addColorStop(0, 'rgba(134, 239, 172, 0.24)');
  glow1.addColorStop(1, 'rgba(134, 239, 172, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(180, 1480, 40, 180, 1480, 480);
  glow2.addColorStop(0, 'rgba(245, 158, 11, 0.20)');
  glow2.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Top brand header
  const logoImg = await loadLogoImage();
  if (logoImg) {
    ctx.save();
    roundRectPath(ctx, 88, 108, 112, 112, 28);
    ctx.clip();
    ctx.drawImage(logoImg, 88, 108, 112, 112);
    ctx.restore();
  } else {
    roundRectPath(ctx, 88, 108, 112, 112, 28);
    ctx.fillStyle = '#16A34A';
    ctx.fill();
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 56px Manrope, sans-serif';
  ctx.fillText('SaveFood', 228, 166);
  ctx.fillStyle = '#86EFAC';
  ctx.font = '700 28px Manrope, sans-serif';
  ctx.fillText('БИШКЕК · ЭКО-ИМПАКТ', 228, 210);

  // User badge pill
  const displayName = (user?.full_name || 'Спасатель еды').slice(0, 34);
  roundRectPath(ctx, 88, 288, 904, 128, 36);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(134, 239, 172, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#DCFCE7';
  ctx.font = '700 26px Manrope, sans-serif';
  ctx.fillText((roleLabel || 'Участник движения SaveFood').toUpperCase(), 132, 338);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 42px Manrope, sans-serif';
  ctx.fillText(displayName, 132, 392);

  // Compute impact stats
  const savedKg = Number(metrics.saved_kg || 0);
  const portions = Math.round(savedKg / 0.375);
  const co2Kg = (savedKg * 2.5).toFixed(1);
  const deliveries = Number(metrics.deliveries || 0);

  // Main Hero Metric Card
  roundRectPath(ctx, 88, 466, 904, 430, 48);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();

  ctx.fillStyle = '#15803D';
  ctx.font = '800 30px Manrope, sans-serif';
  ctx.fillText('МОЙ ВКЛАД В СПАСЕНИЕ ЕДЫ', 148, 548);

  ctx.fillStyle = '#0F1F17';
  ctx.font = '800 132px Manrope, sans-serif';
  ctx.fillText(`${savedKg.toFixed(1)} кг`, 144, 712);

  ctx.fillStyle = '#52665A';
  ctx.font = '600 36px Manrope, sans-serif';
  ctx.fillText('хорошей еды спасено от списания', 148, 782);

  roundRectPath(ctx, 148, 816, 420, 48, 24);
  ctx.fillStyle = '#DCFCE7';
  ctx.fill();
  ctx.fillStyle = '#15803D';
  ctx.font = '700 26px Manrope, sans-serif';
  ctx.fillText(`Подтверждено платформой SaveFood`, 172, 849);

  // Two secondary metric cards
  const stats = [
    { x: 88, accent: '#F59E0B', value: `~${portions}`, label: 'порций обедов', sub: 'по 375 г на порцию' },
    { x: 556, accent: '#0284C7', value: `${co2Kg} кг`, label: 'CO₂ предотвращено', sub: 'углеродный след' },
  ];
  for (const st of stats) {
    roundRectPath(ctx, st.x, 940, 436, 300, 40);
    ctx.fillStyle = 'rgba(15, 31, 23, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundRectPath(ctx, st.x + 36, 976, 84, 12, 6);
    ctx.fillStyle = st.accent;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 72px Manrope, sans-serif';
    ctx.fillText(st.value, st.x + 36, 1084);
    ctx.fillStyle = '#DCFCE7';
    ctx.font = '700 30px Manrope, sans-serif';
    ctx.fillText(st.label, st.x + 36, 1142);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.font = '500 24px Manrope, sans-serif';
    ctx.fillText(st.sub, st.x + 36, 1188);
  }

  // Earned Badges panel
  const earned = (badges || []).filter(b => b.earned).slice(0, 4);
  roundRectPath(ctx, 88, 1284, 904, 336, 40);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();

  ctx.fillStyle = '#86EFAC';
  ctx.font = '800 28px Manrope, sans-serif';
  ctx.fillText(`ДОСТИЖЕНИЯ (${earned.length} / ${(badges || []).length || 6}) · ДОСТАВОК: ${deliveries}`, 136, 1348);

  if (earned.length) {
    earned.forEach((b, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = 136 + col * 412;
      const by = 1384 + row * 102;
      roundRectPath(ctx, bx, by, 392, 82, 24);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 28px Manrope, sans-serif';
      ctx.fillText(`${b.icon} ${b.name}`.slice(0, 24), bx + 22, by + 51);
    });
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px Manrope, sans-serif';
    ctx.fillText('Присоединяйся к спасению еды в Бишкеке!', 136, 1465);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = '500 28px Manrope, sans-serif';
    ctx.fillText('Отдавай излишки • Помогай приютам • Получай бонусы', 136, 1525);
  }

  // Footer CTA
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px Manrope, sans-serif';
  ctx.fillText('Меньше отходов. Больше добрых связей.', 88, 1732);
  ctx.fillStyle = '#86EFAC';
  ctx.font = '700 30px Manrope, sans-serif';
  ctx.fillText('savefood.kg · 82.27.77.11.sslip.io', 88, 1790);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  storyState.dataUrl = dataUrl;
  storyState.blob = blob;
  storyState.shareHint = '';
  storyState.open = true;
  return { dataUrl, blob, width, height };
}

export async function shareImpactStory() {
  if (!storyState.blob) return;
  const file = new File([storyState.blob], 'savefood-impact-1080x1920.png', { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: 'Мой эко-вклад в SaveFood',
        text: 'Я спасаю еду в Бишкеке вместе с SaveFood!',
        files: [file],
      });
      storyState.shareHint = 'Карточка передана в меню «Поделиться» ✓';
      return;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
  storyState.shareHint = 'Ваш браузер не поддерживает прямую отправку файлов — нажмите «Скачать PNG» и опубликуйте в Stories.';
}

export function renderStoryModal() {
  if (!storyState.open) return '';
  return `<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="Карточка импакта для Instagram Stories" data-testid="story-modal">
    <div class="modal-panel story-modal-panel">
      <button type="button" class="close" data-action="close-story" aria-label="Закрыть">${icon('x')}</button>
      ${BrandLogo()}
      <h2>Карточка для Instagram Stories</h2>
      <p class="install-modal-sub">Формат 1080×1920 PNG — готово к публикации в Stories или Telegram.</p>
      <div class="story-preview-frame">
        <img id="story-preview-img" data-testid="story-preview-img" src="${storyState.dataUrl}" alt="Карточка эко-импакта SaveFood 1080x1920">
      </div>
      <a class="button" href="${storyState.dataUrl}" download="savefood-impact-1080x1920.png" data-testid="story-download-btn">${icon('download')}<span>Скачать PNG (1080×1920)</span></a>
      ${button('Поделиться (Stories / Share)', 'share-story', 'secondary', 'sparkles', 'data-testid="story-share-btn"')}
      ${storyState.shareHint ? `<p class="caption muted" data-testid="story-share-hint">${esc(storyState.shareHint)}</p>` : ''}
      ${button('Закрыть', 'close-story', 'ghost')}
    </div>
  </div>`;
}
