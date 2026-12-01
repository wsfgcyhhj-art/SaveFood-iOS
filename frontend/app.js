import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import QRCode from 'qrcode';
import { compressPhoto, celebrate, twoGis, pin, skeleton, impact } from './polish.js';
import './app.css';
import './polish.css';
import { api, all, hasSession, setTokens } from './api.js';
import { ICONS, ICON_NAMES, esc, icon, button, badge, note, field, BrandLogo, nav, header } from './ui.js';
import { loadAdminData, renderAdminScreen, mountAdminMap, handleAdminAction, handleAdminInput, handleAdminChange, handleAdminSubmit } from './admin.js';
import { initNativeShell, dismissSplash, haptic, nativeState, checkApkAvailable, triggerPwaInstall, getInstallUrl, renderInstallModal } from './native.js';
import { storyState, buildImpactStory, shareImpactStory, renderStoryModal } from './stories.js';

if (location.pathname === '/login' && !location.hash) history.replaceState(null, '', '/#auth');
if (location.pathname === '/auth/google/callback') history.replaceState(null, '', '/#auth');
if (/^\/requests\/(\d+)\/?$/.test(location.pathname) && !location.hash) history.replaceState(null, '', '/#request/' + RegExp.$1);

const labels = { CREATED: 'Создана', ACCEPTED: 'Принята', PICKED_UP: 'Забрана', DELIVERED: 'Доставлена', CANCELLED: 'Отменена' };
const roles = { donor: 'Отправитель', volunteer: 'Волонтёр', manager: 'Менеджер', admin: 'Администратор', business: 'B2B · Рестораны и Тойканы', farmer: 'Фермер / Переработчик' };
const steps = ['CREATED', 'ACCEPTED', 'PICKED_UP', 'DELIVERED'];
const initialForm = (phone = '') => ({
  title: '', description: '', weight_kg: '1', portions: '', expiry_info: '', storage_conditions: '',
  contact_phone: phone || '', address: '', pickup_time_window: '', latitude: '42.874600', longitude: '74.569800',
});
const initialDeliveryProof = () => ({ file: null, photoUrl: '', lat: null, lng: null, gpsError: '' });
const state = {
  achievements: { badges: [], metrics: {} }, leaders: [], telegram: { notifications: [] }, telegramModal: false, business: {}, analytics: {}, farmer: {}, incoming: [], posKey: '',
  patronage: { businesses: [], districts: [] }, deliveryProof: initialDeliveryProof(),
  weeklyKg: 5, recent: [], copied: false, returnHash: '',
  me: null, stats: {}, requests: [], mine: [], rewards: [], coupons: [], points: [], team: [], org: null,
  demo: false, filter: 'all', query: '', selected: null, food: null, analysis: null, coupon: null,
  file: null, photoUrl: '', busy: false, error: '', message: '', authMode: 'login', email: '',
  form: initialForm(),
};
function resetDeliveryProof() {
  if (state.deliveryProof?.photoUrl) URL.revokeObjectURL(state.deliveryProof.photoUrl);
  state.deliveryProof = initialDeliveryProof();
}
function haversineM(lat1, lng1, lat2, lng2) {
  const rad = n => Number(n) * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))));
}
const STORAGE_LABELS = {
  ROOM_TEMP: 'Комнатная температура',
  FRIDGE: 'Холодильник +2…+6°C',
  FREEZER: 'Заморозка',
};
function renderSafetyStrip(item) {
  if (!item || item.ai_category === 'NOT_FOOD' || item.final_category === 'NOT_FOOD') return '';
  const storage = item.storage_requirement || 'ROOM_TEMP';
  const hours = Number(item.safe_window_hours || 0);
  const portions = Number(item.estimated_portions || 0);
  const storageClass = storage === 'FRIDGE' || storage === 'FREEZER' ? 'ai-safety-item--blue' : '';
  const hoursClass = hours > 0 && hours <= 4 ? 'ai-safety-item--warn' : '';
  return `<div class="ai-safety-strip" data-testid="ai-safety-strip">
    <div class="ai-safety-item ${storageClass}"><span>Хранение</span><strong>${esc(STORAGE_LABELS[storage] || storage)}</strong></div>
    <div class="ai-safety-item ${hoursClass}"><span>Окно забора</span><strong>${hours > 0 ? `До ${hours} ч` : 'По осмотру'}</strong></div>
    <div class="ai-safety-item"><span>Оценка порций</span><strong>${portions > 0 ? `~${portions} порц.` : 'Переработка'}</strong></div>
  </div>`;
}
function resetCreateForm() {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.file = null; state.photoUrl = ''; state.analysis = null; state.editId = null;
  state.form = initialForm(state.me?.phone || '');
}
let maps = [], version = 0, poll, toastTimer, loadedHash = null, lastRenderedHash = null, lastScreenName = null;
const route = () => (location.hash.slice(1) || 'home').split('/');
const go = (name, id = '') => {
  if (id && ['inspection', 'delivery', 'request'].includes(name)) state.food = null;
  const hash = name + (id ? '/' + id : '');
  if (location.hash === '#' + hash) load(); else location.hash = hash;
};
const telHref = phone => String(phone || '').replace(/[^\d+]/g, '');
const twoGisPoint = f => `https://2gis.kg/bishkek/geo/${f.longitude},${f.latitude}`;
const osmPoint = f => `https://www.openstreetmap.org/?mlat=${f.latitude}&mlon=${f.longitude}#map=16/${f.latitude}/${f.longitude}`;
const category = food => food.final_category === 'NOT_FOOD'
  ? badge('Не является едой', 'red', 'x')
  : badge(food.final_category === 'RECYCLING' ? 'На переработку' : 'Съедобно', food.final_category === 'RECYCLING' ? 'amber' : '', food.final_category === 'RECYCLING' ? 'recycle' : 'leaf');
const image = food => food.photo ? `<img class="food-photo" src="${esc(food.photo)}" alt="${esc(food.title || 'Фото еды')}">` : `<div class="request-thumb">${icon('package')}</div>`;
const textField = (label, name, type = 'text', required = true, placeholder = '') => `<label class="field"><span>${esc(label)}</span><input class="input" name="${name}" type="${type}" value="${esc(state.form[name] || '')}" ${placeholder ? `placeholder="${esc(placeholder)}"` : ''} ${type === 'number' ? 'step="any"' : ''} ${required ? 'required' : ''}></label>`;
const statusLine = food => `<div class="status-line" role="img" aria-label="Статус: ${labels[food.status]}">${steps.map((s, i) => `<span class="${i <= steps.indexOf(food.status) ? 'done' : ''}"></span>`).join('')}</div>`;
const balance = () => `<div class="card balance"><span>Ваш баланс</span><strong data-testid="balance">${state.me?.points_balance ?? 0} баллов</strong><small>Баллы начисляются после подтверждения забора</small></div>`;
const empty = message => `<div class="card empty"><p>${esc(message)}</p></div>`;

function navbar(active) {
  if (['business', 'farmer'].includes(state.me?.role)) return `<nav class="tabbar">${button(state.me.role === 'business' ? 'B2B-кабинет' : 'Кабинет фермера', state.me.role, 'ghost', 'wheat')}${button('Карта', 'map', 'ghost', 'map')}${button('Профиль', 'profile', 'ghost', 'user')}</nav>`;
  if (state.me?.role === 'manager') return `<nav class="tabbar">${button('Команда', 'manager', 'ghost', 'users')}${button('Профиль', 'profile', 'ghost', 'user')}</nav>`;
  if (state.me?.role === 'admin') return `<nav class="tabbar">${button('Администрирование', 'admin', 'ghost', 'shield-check')}${button('Профиль', 'profile', 'ghost', 'user')}</nav>`;
  return nav(active, state.me?.role || 'donor');
}

function home() {
  const s = state.stats;
  return `<header class="screen-header">${BrandLogo()}<div class="header-actions"><button type="button" class="button secondary app-download-pill" data-action="open-install" data-testid="header-install-btn" aria-label="Скачать приложение">${icon('download', 'small')}<span><span class="hide-xs">Скачать </span>приложение</span></button>${button(state.me ? roles[state.me.role] : 'Войти', state.me ? 'profile' : 'auth', 'ghost', 'user')}</div></header>
    <div class="scroll"><div class="home-hero"><span class="eyebrow">Бишкек · Еда объединяет</span><h1>Меньше отходов.<br>Больше добрых связей.</h1><p class="muted">Передавайте еду людям и на переработку, получайте бонусы за подтверждённый вклад.</p></div>
    <div class="hero-visual"><div class="column hero-caption"><strong>Хорошая еда<br>нужна кому-то</strong>${badge('Каждая порция важна', '', 'heart')}</div><img src="/assets/plov.jpg" alt="Домашний плов"></div>
    ${button('Отдать еду', 'create', '', 'plus')}${button('Карта заявок', 'map', 'secondary', 'map')}
    <div class="card install-banner"><div class="column gap4"><h3>Мобильное приложение SaveFood</h3><p>Скачайте Android-приложение (APK) или пользуйтесь мобильной веб-версией прямо в браузере.</p></div>${button('Скачать приложение', 'open-install', '', 'smartphone', 'data-testid="home-install-btn"')}</div>
    <div class="card"><h3>Живой импакт платформы</h3><div class="metrics"><div class="metric"><strong>${s.saved_edible_weight_kg || 0} кг</strong><p>еды спасено</p></div><div class="metric"><strong>${s.recycled_weight_kg || 0} кг</strong><p>на переработку</p></div><div class="metric"><strong>${s.total_requests || 0}</strong><p>заявок</p></div></div></div>
    <section class="card impact-calculator"><span class="eyebrow">Ваш маленький шаг — большой эффект</span><h3>Сколько кг еды в неделю спасает ваш дом или заведение?</h3><label><strong id="weekly-value">${state.weeklyKg} кг</strong><input id="impact-slider" type="range" min="2" max="100" value="${state.weeklyKg}" aria-label="Килограммы в неделю"></label><div id="impact-result">${impactResult()}</div><small>Оценка за 52 недели: порция 400 г, CO₂ ×2.5, баллы ~10/кг. Фактическую награду определяет сервер.</small></section><section><h3>Бишкек спасает еду прямо сейчас</h3><div class="rescue-feed">${state.recent.map(r=>`<div class="card"><strong>${esc(r.title || 'Партия еды')} · ${r.weight_kg} кг</strong><p>${esc(r.address)}</p><small>${Math.max(0,Math.floor((Date.now()-new Date(r.updated_at))/60000))} мин назад · ${labels[r.status]}</small></div>`).join('') || empty('Здесь появятся первые спасённые партии.')}</div></section>${note('Оценка ИИ предварительная. Волонтёр осматривает еду перед забором.')}</div>${navbar('home')}`;
}

function impactResult() { const v=impact(state.weeklyKg); return `<div class="metrics"><div><strong>${v.portions}</strong><p>порций в год</p></div><div><strong>${v.co2} кг</strong><p>CO₂ в год</p></div><div><strong>~${v.points}</strong><p>баллов в год</p></div></div>`; }

function auth() {
  const mode = state.authMode;
  return header('Рады, что вы с нами', 'Вход в SaveFood') + `<div class="scroll content narrow">
    <div class="tabs"><button class="tab ${mode === 'login' ? 'active' : ''}" data-action="auth-mode:login">Вход</button><button class="tab ${mode === 'register' ? 'active' : ''}" data-action="auth-mode:register">Регистрация</button></div>
    <form id="auth-form" class="column">${mode === 'register' ? field('Имя и фамилия', '', 'full_name') : ''}${field('Email', state.email, 'email', 'email')}
    ${mode === 'verify' ? field('Код из письма', '', 'code') : field('Пароль', '', 'password', 'password')}
    ${mode === 'register' ? field('Повторите пароль', '', 'password2', 'password') : ''}
    <button class="button" type="submit">${mode === 'register' ? 'Зарегистрироваться' : mode === 'verify' ? 'Подтвердить email' : 'Войти'}</button></form>
    ${mode === 'login' ? button('Ввести код подтверждения email', 'auth-mode:verify', 'ghost', 'mail') : ''}
    ${state.demo ? `<div class="demo-label"><span>Быстрый вход (Тест-роли)</span></div>${Object.entries(roles).map(([role, label]) => `<button class="role" data-action="demo:${role}"><div class="icon-box">${icon(role === 'manager' ? 'users' : role === 'admin' ? 'shield-check' : role === 'donor' ? 'gift' : 'route')}</div><strong>${label}</strong>${icon('chevron-right')}</button>`).join('')}<p class="test-banner">Общая тестовая среда для питча. Партнёры и пункты приёма демонстрационные.</p>` : ''}</div>`;
}

function create() {
  return header('Отдать еду', 'Фото, описание и место забора') + `<form id="food-form" class="scroll content narrow">
    ${state.photoUrl ? `<img class="food-photo" src="${esc(state.photoUrl)}" alt="Выбранное фото еды">` : ''}
    <label class="upload">${icon('camera', 'large')}<strong>Загрузить фото еды</strong><span class="caption">JPG, PNG или WebP · до 10 МБ</span><input id="food-photo" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Фото еды"></label>
    ${button('Использовать фото для демо', 'demo-photo', 'ghost', 'camera')}<div class="presets">${[['plov','Свежий плов и самса'],['bread','Выпечка из пекарни'],['scraps','Овощные очистки для фермы']].map(([k,t])=>`<button type="button" class="preset" data-action="preset:${k}"><img src="/assets/${k==='plov'?'plov':k}.jpg" alt=""><span>${t}</span></button>`).join('')}</div><small>Фото образцов: ProjectManhattan (CC0); Nick Saltmarsh (<a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener">CC BY 2.0</a>), Wikimedia Commons, уменьшены для веба.</small>
    ${textField('Название еды', 'title')}${textField('Описание и состав', 'description')}
    <div class="form-grid">${textField('Вес, кг', 'weight_kg', 'number')}${textField('Количество порций', 'portions', 'number', false)}</div>
    ${textField('Дата приготовления / срок годности', 'expiry_info')}${textField('Условия хранения', 'storage_conditions')}
    ${textField('Контактный телефон', 'contact_phone', 'tel', true, '+996 XXX XXX XXX')}
    ${textField('Адрес в Бишкеке', 'address')}${textField('Время забора', 'pickup_time_window')}
    <p class="caption muted">Укажите точку на карте или введите координаты</p><div id="pick-map" class="map-canvas" aria-label="Место забора"></div>
    <div class="form-grid">${textField('Широта', 'latitude', 'number')}${textField('Долгота', 'longitude', 'number')}</div>
    <button class="button" type="submit">Проверить через ИИ</button></form>${navbar('create')}`;
}

function verdict() {
  const a = state.analysis;
  if (!a) return empty('Сначала загрузите фото и выполните анализ.') + button('Создать заявку', 'create');
  const isNotFood = a.is_food === false || a.ai_category === 'NOT_FOOD';
  const mismatch = !isNotFood && a.photo_matches_description === false;
  return header('Проверьте результат', 'Предварительная оценка', 'create') + `<div class="scroll content narrow"><img class="food-photo" src="${esc(state.photoUrl)}" alt="Фото еды">
    ${isNotFood ? `<div class="verdict-alert verdict-alert--danger" role="alert" data-testid="not-food-banner">${icon('x')}<div><strong>На фото не обнаружена еда.</strong> Загрузите чёткое фото продукта или блюда</div></div>` : ''}
    ${mismatch ? `<div class="verdict-alert verdict-alert--warning" role="status" data-testid="mismatch-banner">${icon('sparkles')}<div><strong>Фото не совпадает с описанием.</strong> ИИ оценил реальный объект на снимке — проверьте данные перед публикацией.</div></div>` : ''}
    <div class="card">${category({ final_category: isNotFood ? 'NOT_FOOD' : a.ai_category })}<h3>${esc(a.food_type)}</h3>${isNotFood ? '' : `${renderSafetyStrip(a)}<div class="verdict-metrics"><strong>${a.ai_category==='EDIBLE'?'~'+(Number(state.form.weight_kg)*2.5).toFixed(1)+' кг CO₂':'Эффект переработки не рассчитан'}</strong><small>Ориентировочный эффект для съедобной еды. Не оценка безопасности.</small></div><p class="caption muted">Уверенность: API не передаёт численную оценку. Нужен осмотр волонтёра.</p>`}<p>${esc(a.ai_comment)}</p><p class="caption muted">${a.source === 'gemini' ? 'Gemini Vision: фото и описание' : 'Локальный fallback: анализ описания'}</p></div>
    ${isNotFood ? '' : `<div class="reward-strip">${icon('gift', 'large')}<strong>+${a.points_reward} баллов</strong><span>после забора</span></div>`}
    <div class="card"><h3>${esc(state.form.title)}</h3><p>${esc(state.form.address)}</p><p>${esc(state.form.pickup_time_window)}</p>${state.form.contact_phone ? `<p class="caption">${esc(state.form.contact_phone)}</p>` : ''}</div>
    ${note('Окончательная категория и баллы определяются сервером. Волонтёр проверяет состояние еды.')}</div>
    <footer class="screen-footer">${button('Опубликовать заявку', 'publish', '', 'arrow-right', isNotFood ? 'disabled aria-disabled="true"' : '')}${button(isNotFood ? 'Загрузить другое фото' : 'Изменить данные', 'create', 'ghost')}</footer>`;
}

function filters() {
  return `<div class="filters">${[['all', 'Все'], ['EDIBLE', 'Съедобно'], ['RECYCLING', 'На переработку'], ['points', 'Точки приёма']].map(([key, text]) => `<button class="filter ${state.filter === key ? 'active' : ''}" data-action="filter:${key}" aria-pressed="${state.filter === key}">${text}</button>`).join('')}</div>`;
}

function visibleRequests() {
  return state.requests.filter(r => r.status === 'CREATED' && state.filter !== 'points' &&
    (state.filter === 'all' || r.final_category === state.filter) && (!state.query || `${r.title} ${r.address}`.toLowerCase().includes(state.query.toLowerCase())));
}

function requestCard(r, tracker = false) {
  const isVolunteer = state.me?.role === 'volunteer';
  const mine = r.volunteer === state.me?.id;
  return `<div class="card request" data-request-id="${r.id}">${image(r)}<h3>${esc(r.title || 'Заявка #' + r.id)} · ${r.weight_kg} кг</h3>
    <div class="row wrap">${category(r)}${badge(labels[r.status], 'neutral', 'clock')}</div>${statusLine(r)}
    <p>${esc(r.description)}</p><p class="caption muted">${esc(r.address)} · ${esc(r.pickup_time_window)}</p><p class="caption">${r.points_awarded ? 'Начислено' : 'За забор'}: ${r.points_reward} баллов</p>
    ${button('Подробнее', 'request:' + r.id, 'ghost', 'chevron-right')}
    ${isVolunteer && r.status === 'CREATED' ? button('Показать маршрут','route:'+r.id,'secondary') : ''}${isVolunteer && r.status === 'CREATED' ? button('Взять заявку', 'accept:' + r.id, '', 'arrow-right') : ''}
    ${isVolunteer && mine && ['ACCEPTED', 'PICKED_UP'].includes(r.status) ? button(r.status === 'ACCEPTED' ? 'Осмотр и забор' : 'Продолжить доставку', (r.status === 'ACCEPTED' ? 'inspection:' : 'delivery:') + r.id, '', 'route') : ''}
    ${tracker && r.donor === state.me?.id && r.status === 'CREATED' ? `<div class="row">${button('Редактировать', 'edit:' + r.id, 'secondary')}${button('Отменить заявку', 'cancel:' + r.id, 'danger')}</div>` : ''}</div>`;
}

function requestDetail() {
  const f = state.food;
  const backRoute = state.me?.role === 'donor' ? 'tracker' : 'map';
  if (!f) return header('Заявка', '', backRoute) + `<div class="scroll content narrow">${empty('Заявка не найдена или была удалена.')}${button('На карту заявок', 'map', 'secondary')}</div>`;
  const isVolunteer = state.me?.role === 'volunteer';
  const mine = f.volunteer === state.me?.id;
  const target = nearest(f)[0];
  const phone = (f.contact_phone || '').trim();
  let footerHtml = '';
  if (isVolunteer && f.status === 'CREATED' && f.donor !== state.me.id) {
    footerHtml = button('Взять заявку', 'accept:' + f.id, '', 'arrow-right');
  } else if (isVolunteer && mine && f.status === 'ACCEPTED') {
    footerHtml = button('Осмотр и забор', 'inspection:' + f.id, '', 'check');
  } else if (isVolunteer && mine && f.status === 'PICKED_UP') {
    footerHtml = button('Перейти к доставке', 'delivery:' + f.id, '', 'route');
  } else if (!state.me && f.status === 'CREATED') {
    footerHtml = button('Войти, чтобы взять заявку', 'login-request:' + f.id, '', 'user');
  } else if (state.me?.id === f.donor && f.status === 'CREATED') {
    footerHtml = `<div class="row">${button('Редактировать', 'edit:' + f.id, 'secondary')}${button('Отменить заявку', 'cancel:' + f.id, 'danger')}</div>`;
  }
  return header('Заявка #' + f.id, labels[f.status] || f.status, backRoute) + `<div class="scroll content narrow">
    ${f.photo ? `<img class="food-photo food-photo--detail" src="${esc(f.photo)}" alt="${esc(f.title || 'Фото еды')}">` : `<div class="request-thumb request-thumb--detail">${icon('package', 'large')}</div>`}
    <div class="card">
      <h2>${esc(f.title || 'Заявка #' + f.id)}</h2>
      <div class="row wrap">${category(f)}${badge(labels[f.status] || f.status, 'neutral', 'clock')}${badge(f.weight_kg + ' кг', 'blue', 'package')}</div>
      ${statusLine(f)}
      <p>${esc(f.description)}</p>
      <div class="detail-meta">
        <div class="detail-meta-row"><span>Вес</span><strong>${esc(f.weight_kg)} кг${f.portions ? ` · ${esc(f.portions)} порц.` : ''}</strong></div>
        <div class="detail-meta-row"><span>Адрес</span><strong>${esc(f.address)}</strong></div>
        <div class="detail-meta-row"><span>Окно забора</span><strong>${esc(f.pickup_time_window || 'По договорённости')}</strong></div>
        ${f.expiry_info ? `<div class="detail-meta-row"><span>Срок / дата</span><strong>${esc(f.expiry_info)}</strong></div>` : ''}
        ${f.storage_conditions ? `<div class="detail-meta-row"><span>Хранение</span><strong>${esc(f.storage_conditions)}</strong></div>` : ''}
        <div class="detail-meta-row"><span>Телефон отправителя</span><strong>${phone ? `<a class="phone-link" href="tel:${esc(telHref(phone))}">${icon('phone', 'small')}<span>${esc(phone)}</span></a>` : 'Не указан'}</strong></div>
      </div>
    </div>
    <div class="card">
      <h3>Вердикт ИИ и безопасность</h3>
      <div class="row wrap">${category(f)}<strong>${esc(f.food_type || 'Продукты питания')}</strong></div>
      ${renderSafetyStrip(f)}
      <p>${esc(f.ai_comment || 'Оценка ИИ предварительная. Нужен осмотр волонтёра.')}</p>
      <p class="caption">${f.points_awarded ? 'Начислено' : 'Награда за забор'}: ${f.points_reward} баллов</p>
    </div>
    ${f.status === 'DELIVERED' && (f.delivery_photo || f.delivery_distance_m !== null && f.delivery_distance_m !== undefined) ? `<div class="card antifraud-card" data-testid="request-delivery-proof">
      <h3>Подтверждение доставки</h3>
      ${f.delivery_photo ? `<img class="delivery-proof-preview" src="${esc(f.delivery_photo)}" alt="Фото подтверждения доставки">` : ''}
      ${f.delivery_distance_m !== null && f.delivery_distance_m !== undefined ? badge(f.gps_verified ? `GPS подтверждён (${f.delivery_distance_m} м от точки)` : `GPS расхождение (${f.delivery_distance_m} м от точки)`, f.gps_verified ? '' : 'amber', 'map-pin') : ''}
    </div>` : ''}
    <div class="card">
      <h3>Маршрут и карта</h3>
      <div id="detail-map" class="map-canvas" aria-label="Карта точки забора"></div>
      ${target ? `<p class="caption muted">Ближайшая точка приёма: ${esc(target.name)} (~${target.distance.toFixed(1)} км по прямой)</p>` : ''}
      <div class="detail-links">
        <a class="inline-link" href="${target ? twoGis(f, target) : twoGisPoint(f)}" target="_blank" rel="noopener">${target ? 'Построить маршрут в 2GIS ↗' : 'Открыть точку в 2GIS ↗'}</a>
        <a class="inline-link" href="${osmPoint(f)}" target="_blank" rel="noopener">Открыть в OpenStreetMap ↗</a>
      </div>
    </div>
    ${note('Волонтёр осматривает состояние еды при заборе и подтверждает передачу.')}
  </div>${footerHtml ? `<footer class="screen-footer">${footerHtml}</footer>` : navbar(backRoute)}`;
}

function mapScreen() {
  const chosen=state.requests.find(r=>r.id===state.selected), target=chosen&&nearest(chosen)[0];
  const requests = visibleRequests();
  return header('Заявки рядом', 'Бишкек · интерактивная карта') + `<div class="scroll">${filters()}
    <form id="search-form" class="row"><input class="input" name="query" aria-label="Поиск по адресу" placeholder="Название или адрес" value="${esc(state.query)}"><button class="icon-button" aria-label="Найти">${icon('search')}</button></form>
    <div id="requests-map" class="map-canvas" aria-label="Карта заявок Бишкека"></div>
    <div class="route-summary">${target?`<div class="card"><strong>~${target.distance.toFixed(1)} км по прямой · ~${Math.max(1,Math.ceil(target.distance*4))} мин при 15 км/ч</strong><p>${esc(target.name)} · уточните приём заранее</p><a class="inline-link" href="${twoGis(chosen,target)}" target="_blank" rel="noopener">Открыть маршрут в 2GIS ↗</a></div>`:''}</div><div class="request-list">${requests.map(r => requestCard(r)).join('') || (state.filter !== 'points' ? empty('Подходящих активных заявок нет.') : '')}
    ${state.filter === 'points' ? state.points.map(p => `<div class="card"><h3>${esc(p.name)}</h3>${category({ final_category: p.type })}<p>${esc(p.address)}</p></div>`).join('') : ''}</div>
    <p class="test-banner">Demo-точки обозначают районы Бишкека и пригорода. Приём еды реальными организациями не подтверждён.</p></div>${navbar('map')}`;
}

function nearest(food, excludeFarmer = false) {
  const rad = n => Number(n) * Math.PI / 180;
  const distance = p => {
    const dLat = rad(p.latitude - food.latitude), dLng = rad(p.longitude - food.longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(food.latitude)) * Math.cos(rad(p.latitude)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };
  return state.points.filter(p => p.is_active && p.type === food.final_category && (!excludeFarmer || !p.is_farmer_point)).map(p => ({ ...p, distance: distance(p) })).sort((a, b) => a.distance - b.distance);
}

function inspection() {
  const f = state.food;
  if (!f) return empty('Заявка не найдена.');
  const phone = (f.contact_phone || '').trim();
  return header('Проверка при заборе', 'Заявка #' + f.id, 'delivery') + `<div class="scroll content narrow">${image(f)}<h2>${esc(f.title)}</h2><p>${esc(f.description)}</p><p>${esc(f.address)}</p>
    ${phone ? `<a class="phone-link" href="tel:${esc(telHref(phone))}">${icon('phone', 'small')}<span>${esc(phone)}</span></a>` : ''}
    <div class="card">${category(f)}<p>${esc(f.ai_comment)}</p><p>Вес: ${f.weight_kg} кг · ${esc(f.storage_conditions)}</p><p>${esc(f.expiry_info)}</p></div>
    <label class="field"><span>Категория после осмотра</span><select id="final-category" class="input"><option value="EDIBLE" ${f.final_category === 'EDIBLE' ? 'selected' : ''}>Съедобно</option><option value="RECYCLING" ${f.final_category === 'RECYCLING' ? 'selected' : ''}>На переработку</option></select></label>
    ${note('Подтверждайте забор только после осмотра и фактической передачи еды.')}</div>
    <footer class="screen-footer">${button('Подтвердить забор', 'pickup:' + f.id, '', 'check')}</footer>`;
}

function delivery() {
  const f = state.food;
  if (!f) return header('Загружаем доставку…') + empty('Получаем актуальные данные заявки.');
  const points = nearest(f, true);
  const selectedPoint = points.find(p => p.id === f.selectedPoint) || points[0];
  const proof = state.deliveryProof;
  const distM = (proof.lat !== null && proof.lng !== null && selectedPoint)
    ? haversineM(proof.lat, proof.lng, selectedPoint.latitude, selectedPoint.longitude)
    : null;
  const gpsOk = distM !== null && distM <= 500;
  return header('Доставка', 'Заявка #' + f.id, 'delivery') + `<div class="scroll content narrow">${image(f)}<h2>${esc(f.title)}</h2>${category(f)}
    <p>Еда забрана. Отправителю начислено ${f.points_reward} баллов.</p><div id="delivery-map" class="map-canvas" aria-label="Точки доставки"></div>
    ${points.length ? `<label class="field"><span>Профильная точка приёма</span><select id="dropoff-point" class="input">${points.map(p => `<option value="${p.id}" ${selectedPoint?.id === p.id ? 'selected' : ''}>${esc(p.name)} · ${p.distance.toFixed(1)} км</option>`).join('')}</select></label><p class="caption muted">Ближайшая по прямой: ${esc(selectedPoint.address)}. Подтвердите возможность приёма заранее.</p>
    <p id="route-estimate">~${selectedPoint.distance.toFixed(1)} км по прямой · ~${Math.max(1,Math.ceil(selectedPoint.distance/15*60))} мин при 15 км/ч. Не дорожный прогноз.</p><a id="two-gis" class="inline-link" href="${twoGis(f,selectedPoint)}" target="_blank" rel="noopener">Открыть маршрут в 2GIS ↗</a><a id="directions" class="inline-link" href="https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${f.latitude}%2C${f.longitude}%3B${selectedPoint.latitude}%2C${selectedPoint.longitude}" target="_blank" rel="noopener">Открыть маршрут в OpenStreetMap ↗</a>` : empty('Нет профильных точек приёма. Обратитесь к администратору.')}
    <section class="card antifraud-card" data-testid="delivery-antifraud-card">
      <h3>Подтверждение передачи (Фото + GPS)</h3>
      <p class="caption muted">Сделайте фото передачи на точке и подтвердите геолокацию — это защищает рейтинг и ускоряет верификацию.</p>
      ${proof.photoUrl ? `<img class="delivery-proof-preview" data-testid="delivery-photo-preview" src="${esc(proof.photoUrl)}" alt="Фото подтверждения доставки">` : ''}
      <label class="upload upload--compact">${icon('camera')}<strong>${proof.photoUrl ? 'Заменить фото передачи' : 'Загрузить фото передачи'}</strong><span class="caption">Сжимается автоматически на устройстве</span><input id="delivery-photo" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Фото подтверждения доставки"></label>
      ${button(proof.lat !== null ? 'Обновить GPS-координаты' : 'Определить мою геолокацию (GPS)', 'detect-delivery-gps', 'secondary', 'navigation', 'data-testid="delivery-gps-btn"')}
      ${distM !== null ? `<div class="badge ${gpsOk ? 'gps-pill-ok' : 'gps-pill-warn'}" data-testid="gps-status-badge">${icon(gpsOk ? 'shield-check' : 'map-pin', 'small')}<span>${gpsOk ? `GPS подтверждён рядом с точкой приёма (${distM} м)` : `Расстояние до точки: ${distM} м (> 500 м) — будет отмечено в админке`}</span></div>` : ''}
      ${proof.gpsError ? `<p class="error-message">${esc(proof.gpsError)}</p>` : ''}
    </section></div>
    <footer class="screen-footer">${button('Завершить доставку', 'finish:' + f.id, '', 'check-check', points.length ? '' : 'disabled')}</footer>`;
}

function renderPatronageCard() {
  if (state.me?.role !== 'volunteer') return '';
  const { businesses = [], districts = [] } = state.patronage || {};
  return `<section class="card" data-testid="volunteer-patronage-card">
    <span class="eyebrow">Шефство волонтёра · OLIO</span>
    <h3>Приоритетные уведомления @savefoods_bot</h3>
    <p class="caption muted">Возьмите шефство над любимыми заведениями или районами Бишкека — бот пришлёт их партии вам в первую очередь.</p>
    ${businesses.length ? `<div class="patronage-list">${businesses.map(b => `<div class="patronage-row" data-patron-biz="${b.id}">
      <div class="column gap4 fill"><strong>${esc(b.name)}</strong><span class="caption muted">${esc(b.address)} · окно ${esc(b.pickup_time)}</span></div>
      ${button(b.subscribed ? 'Подписан ★' : 'Взять шефство', `patronage-biz:${b.id}`, b.subscribed ? '' : 'secondary')}
    </div>`).join('')}</div>` : ''}
    ${districts.length ? `<div class="column gap8"><span class="caption">Районы Бишкека:</span><div class="patronage-chips">${districts.map(d => `<button type="button" class="patronage-chip ${d.subscribed ? 'active' : ''}" data-action="patronage-dist:${esc(d.name)}" data-patron-dist="${esc(d.name)}">${d.subscribed ? '★ ' : '+ '}${esc(d.name)}</button>`).join('')}</div></div>` : ''}
  </section>`;
}

function tracker(volunteer = false) {
  const items = state.mine.filter(r => !volunteer || r.volunteer === state.me?.id);
  return header(volunteer ? 'Мои доставки' : 'Мои заявки', 'Статусы обновляются автоматически') + `<div class="scroll">${!volunteer ? balance() : ''}${volunteer ? renderPatronageCard() : ''}${achievements()}${telegramButton()}<div class="request-list">${items.map(r => requestCard(r, true)).join('') || empty('Заявок пока нет.')}</div></div>${navbar(volunteer ? 'delivery' : 'tracker')}`;
}

function rewards() {
  return header('Магазин бонусов', 'Награды за ваш вклад') + `<div class="scroll">${balance()}<div class="catalog">${state.rewards.map(r => `<div class="card reward-card" data-reward-id="${r.id}"><span class="partner-strip partner-${r.sponsor_name === 'Sierra Coffee' ? 'coffee' : r.sponsor_name === 'Технодом' ? 'tech' : 'eco'}">${esc(r.sponsor_name)}</span><h3>${esc(r.title)}</h3><p>${esc(r.description)}</p>${badge(r.points_cost + ' баллов', '', 'gift')}<small>${Number(state.me?.points_balance)>=r.points_cost?'Доступно для обмена':'Не хватает '+(r.points_cost-Number(state.me?.points_balance || 0))+' баллов'}</small><progress max="${r.points_cost}" value="${Math.min(r.points_cost,Number(state.me?.points_balance || 0))}" aria-label="Прогресс обмена"></progress>${button('Обменять', 'redeem:' + r.id, '', '', Number(state.me?.points_balance) < r.points_cost || r.stock_quantity === 0 ? 'disabled' : '')}</div>`).join('')}</div>
    <h3>Мои купоны</h3>${state.coupons.map(c => `<div class="card"><h3>${esc(c.reward_detail.title)}</h3><p class="code">${esc(c.qr_code_token)}</p>${button('Показать QR', 'coupon:' + c.id, 'secondary')}</div>`).join('') || empty('Купленные купоны появятся здесь.')}</div>${navbar('rewards')}`;
}

function qrModal() {
  const c = state.coupon;
  return `<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="QR-код награды"><div class="modal-panel"><button class="close" data-action="close-qr" aria-label="Закрыть">${icon('x')}</button>${BrandLogo()}<span class="wallet-status">${c.is_used?'Использован':'Активен'}</span><span class="partner-strip">${esc(c.reward_detail.sponsor_name)}</span><h2>Купон получен</h2><p>${esc(c.reward_detail.title)}</p><div class="qr-box"><canvas id="coupon-qr" aria-label="QR-код купона"></canvas></div><p class="code" data-testid="coupon-token">${esc(c.qr_code_token)}</p><p class="modal-note">Списано ${c.points_spent} баллов. Demo-купон не действует на реальной кассе.</p>${button(state.copied?'Скопировано!':'Скопировать код','copy-code','secondary')}${button('Готово', 'close-qr')}</div></div>`;
}

function manager() {
  return header('Моя организация', state.org ? esc(state.org.name) : 'Команда') + `<div class="scroll"><div class="card"><h2>${esc(state.org?.name || '')}</h2><p>Волонтёров: ${state.team.length}</p></div>${button('Добавить волонтёра', 'invite', '', 'plus')}
    <div class="request-list">${state.team.map(v => `<div class="card volunteer"><h3>${esc(v.full_name)}</h3><p>${[v.email, v.phone].filter(Boolean).map(esc).join(' · ')}</p><div class="row wrap">${badge(v.is_active && v.is_verified ? 'Верифицирован' : 'Доступ отозван', v.is_active ? '' : 'red', 'shield-check')}<span>${v.delivered_count} доставок</span></div>${button(v.is_active ? 'Отозвать доступ' : 'Вернуть доступ', (v.is_active ? 'revoke:' : 'activate:') + v.id, v.is_active ? 'danger' : 'secondary')}</div>`).join('') || empty('Добавьте первого волонтёра.')}</div></div>${navbar('manager')}`;
}

function inviteModal() {
  return `<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="Новый волонтёр"><form id="invite-form" class="modal-panel"><h2>Новый волонтёр</h2>${field('Имя и фамилия', '', 'full_name')}${field('Email', '', 'email', 'email')}${field('Телефон', '', 'phone')}${field('Временный пароль', '', 'password', 'password')}<p class="caption">Минимум 8 символов. Аккаунт будет привязан к вашей организации.</p><button class="button">Выдать доступ</button>${button('Отмена', 'manager', 'ghost')}</form></div>`;
}

function profile() {
  return header('Мой профиль', roles[state.me.role]) + `<div class="scroll content narrow"><div class="card"><h2>${esc(state.me.full_name)}</h2><p>${esc(state.me.email)}</p><p>${esc(state.me.organization_name || '')}</p>${state.me.is_verified ? badge('Верифицирован', '', 'shield-check') : ''}</div>${balance()}${renderPatronageCard()}${achievements()}${telegramButton()}${state.me.role === 'admin' || state.me.is_staff ? button('Открыть Command Center', 'admin', 'secondary', 'shield-check') : ''}${['business', 'farmer'].includes(state.me.role) ? button('Открыть кабинет', state.me.role, 'secondary') : ''}${button('Скачать приложение', 'open-install', 'ghost', 'smartphone')}${button('Сменить аккаунт', 'logout', 'secondary', 'log-out')}</div>${navbar('profile')}`;
}

function achievements() {
  return `<section class="card"><div class="row between wrap gap8"><h3>Мои достижения (Бейджи)</h3></div><div class="achievement-grid">${state.achievements.badges.map(b => `<div class="achievement ${b.earned ? 'earned' : 'locked'}"><span class="achievement-icon">${esc(b.icon)}</span><strong>${esc(b.name)}</strong><p class="caption">${esc(b.description)}</p><progress max="100" value="${b.progress}" aria-label="${esc(b.name)}"></progress><small>${b.earned ? 'Получен ✓' : `${b.current} / ${b.target}`}</small></div>`).join('')}</div>${button('Поделиться в Instagram Stories', 'open-story', 'secondary', 'sparkles', 'data-testid="open-story-btn"')}</section>
    <section class="card"><h3>Топ спасателей еды Бишкека</h3><p class="caption muted">Личный вклад отправителей и волонтёров, кг съедобной еды после забора.</p><ol class="leaderboard">${state.leaders.map(l => `<li><span>${esc(l.name)}</span><strong>${l.saved_kg} кг</strong></li>`).join('')}</ol></section>`;
}

const telegramButton = () => button(state.telegram.connected ? 'Telegram подключён · Настройки' : 'Подключить Telegram-уведомления', 'telegram', 'secondary', 'mail');
function telegramModal() {
  const t = state.telegram;
  return `<div class="modal-overlay" role="dialog" aria-modal="true" aria-label="Telegram-уведомления"><div class="modal-panel"><h2>Telegram-уведомления</h2><p>${t.connected ? 'Чат подключён ✓' : 'Откройте бота и нажмите Start. Ссылка одноразовая, действует 15 минут.'}</p>
    ${t.url ? `<a class="button" href="${esc(t.url)}" target="_blank" rel="noopener">Открыть Telegram ↗</a>` : !t.bot_configured ? note('Бот пока не настроен. Уведомления сохраняются в журнале ниже.') : ''}
    ${!t.connected ? button('Создать новую ссылку', 'telegram-new', 'secondary') : button('Отключить Telegram', 'telegram-unlink', 'danger')}
    ${button('Проверить подключение', 'telegram-refresh', 'ghost')}<h3>Журнал уведомлений</h3><div class="notification-list">${t.notifications.map(n => `<div class="card"><p>${esc(n.text)}</p><small>${esc(n.status)} · ${new Date(n.created_at).toLocaleString('ru')}</small></div>`).join('') || '<p>Уведомлений пока нет.</p>'}</div>${button('Закрыть', 'close-telegram', 'ghost')}</div></div>`;
}

const kinds = [['hot_meals', 'Горячие блюда'], ['bakery', 'Выпечка'], ['salads', 'Салаты'], ['ingredients', 'Ингредиенты'], ['recycling', 'На переработку']];
const fractions = { cattle_feed: 'Корм КРС', poultry_feed: 'Корм птице', compost: 'Компост', biogas: 'Биогаз' };
const input = (label, name, value = '', type = 'text', attrs = '') => `<label class="field"><span>${esc(label)}</span><input class="input" name="${name}" value="${esc(value)}" type="${type}" ${attrs} required></label>`;
function business() {
  const b = state.business, a = state.analytics;
  const payload = { reference: 'shift-2026-001', items: [{ name: 'Свежая выпечка', weight_kg: 12, expiry_info: 'Приготовлено сегодня', storage_conditions: 'В закрытой таре' }] };
  const curl = `curl -X POST '${location.origin}/api/v1/pos/sync-leftovers/' -H 'Content-Type: application/json' -H 'X-POS-API-Key: ${state.posKey || '<POS_API_KEY>'}' -d '${JSON.stringify(payload)}'`;
  const breakdown = a.category_breakdown || [];
  const maxBreakKg = Math.max(1, ...breakdown.map(x => Number(x.kg || 0)));
  return header('B2B-кабинет (Рестораны и Тойканы)', esc(b.name || '')) + `<div class="scroll content narrow">
    <section class="card" data-testid="b2b-quick-box">
      <span class="eyebrow">Too Good To Go · 1 тап</span>
      <h3>Бокс конца смены в 1 клик</h3>
      <p class="caption muted">Мгновенная публикация остатков смены на карту без заполнения анкеты.</p>
      <div class="quick-box-grid">
        <button type="button" class="quick-box-btn" data-action="quick-box:bakery_box" data-testid="quick-box-bakery">${badge('Съедобно · 4 кг', '', 'leaf')}<strong>Выпечка и десерты (4 кг)</strong><span>Сразу на карту для волонтёров</span></button>
        <button type="button" class="quick-box-btn" data-action="quick-box:hot_meals_box" data-testid="quick-box-hot">${badge('Съедобно · 12 кг', 'blue', 'package')}<strong>Горячие блюда с кухни (12 кг)</strong><span>Окно безопасности до 3 ч</span></button>
        <button type="button" class="quick-box-btn quick-box-btn--amber" data-action="quick-box:farm_prep_box" data-testid="quick-box-farm">${badge('Фермерам · 15 кг', 'amber', 'recycle')}<strong>Овощи и заготовки для фермы (15 кг)</strong><span>Компост и корм животным</span></button>
      </div>
    </section>
    <section class="card winnow-card" data-testid="winnow-savings-card">
      <span class="eyebrow" style="color:#86EFAC">Winnow · Финансовая аналитика</span>
      <h3>Сэкономлено заведением</h3>
      <div class="winnow-total" data-testid="winnow-total-kgs">${Number(a.total_savings_kgs || 0).toLocaleString('ru-RU')} сом</div>
      <div class="winnow-metrics">
        <div class="winnow-metric"><span class="caption">Стоимость спасённой еды</span><strong>${Number(a.food_value_saved_kgs || 0).toLocaleString('ru-RU')} сом</strong></div>
        <div class="winnow-metric"><span class="caption">Экономия на вывозе ТБО</span><strong>${Number(a.waste_disposal_saved_kgs || 0).toLocaleString('ru-RU')} сом</strong></div>
      </div>
      ${breakdown.length ? `<div class="winnow-breakdown"><span class="caption">Структура списаний по категориям:</span>${breakdown.map(item => `<div class="winnow-bar-row"><div class="row between"><span>${esc(item.label)}</span><strong>${item.kg} кг · ${Number(item.value_kgs || 0).toLocaleString('ru-RU')} сом</strong></div><div class="winnow-bar-track"><div class="winnow-bar-fill" style="width:${Math.max(8, Math.round((Number(item.kg || 0) / maxBreakKg) * 100))}%"></div></div></div>`).join('')}</div>` : ''}
      <p class="caption">${esc(a.savings_formula || '380 сом/кг стоимости продуктов + 18 сом/кг экономии на вывозе ТБО')}</p>
    </section>
    <section class="card"><h3>ESG-аналитика</h3><div class="metrics"><div><strong>${a.saved_kg || 0} кг</strong><p>спасено еды</p></div><div><strong>${a.co2_kg || 0} кг</strong><p>CO₂ предотвращено</p></div><div><strong>${a.recycled_kg || 0} кг</strong><p>на переработку</p></div></div><p class="caption muted">${esc(a.co2_factor || '')}</p>${button('ESG-сертификат · Печать / PDF', 'certificate', 'secondary')}</section>
    <section class="card"><h3>Массовая отгрузка партий</h3><form id="batch-form" class="column">${input('Название партии', 'title')}${input('Описание и состав партии', 'description')}${input('Вес партии, кг (10–100)', 'weight_kg', '20', 'number', 'min="10" max="100" step="0.01"')}<label class="field"><span>Тип партии</span><select class="input" name="food_kind">${kinds.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>${input('Приготовлено / годен до', 'expiry_info')}${input('Хранение партии', 'storage_conditions')}<button class="button">Опубликовать партию</button></form></section>
    <section class="card"><h3>Регулярное расписание списаний</h3><form id="business-form" class="column">${input('Название заведения', 'name', b.name)}${input('Адрес заведения', 'address', b.address)}<div class="form-grid">${input('Широта заведения', 'latitude', b.latitude, 'number', 'step="0.000001" min="42" max="44"')}${input('Долгота заведения', 'longitude', b.longitude, 'number', 'step="0.000001" min="73" max="76"')}</div>${input('Окно забора ежедневно (Бишкек)', 'pickup_time', b.pickup_time?.slice(0, 5) || '22:30', 'time')}<label><input type="checkbox" name="schedule_enabled" ${b.schedule_enabled ? 'checked' : ''}> Включить ежедневное напоминание</label><p class="caption muted">В назначенное время откроется окно забора и появится уведомление. Публикуйте фактические остатки через форму или POS.</p><button class="button">Сохранить расписание</button></form></section>
    <section class="card"><h3>Интеграция с кассой (POS API)</h3><p>iiko / R-Keeper / Poster → SaveFood POS API v1</p><p class="code" data-testid="pos-key">${esc(state.posKey || b.pos_key_hint || 'Ключ не создан')}</p><p class="caption muted">Полный ключ показывается только при генерации. Новый ключ сразу отзывает предыдущий.</p>${button('Сгенерировать POS API Key', 'pos-generate', 'secondary')}${button('Отозвать ключ', 'pos-revoke', 'danger', '', b.pos_key_hint ? '' : 'disabled')}<pre class="code curl-example">${esc(curl)}</pre>${button('Симулировать выгрузку с кассы (iiko / Poster)', 'pos-simulate', '', 'upload', state.posKey ? '' : 'disabled')}<p class="caption muted">Для симуляции сначала сгенерируйте ключ. Повтор одного reference не создаёт дублей.</p></section>
    ${telegramButton()}${achievements()}<h3>История и активные отгрузки</h3>${state.mine.map(r => requestCard(r)).join('')}</div>${navbar('business')}`;
}

function farmerRoute(food) {
  const target=nearest(food).find(p=>p.id===state.farmer.point_id);
  return target ? `<p class="caption">~${target.distance.toFixed(1)} км по прямой · ~${Math.max(1,Math.ceil(target.distance*4))} мин при 15 км/ч</p>${button('Показать маршрут','route:'+food.id,'secondary')}<a class="inline-link" href="${twoGis(food,target)}" target="_blank" rel="noopener">Открыть маршрут в 2GIS ↗</a>` : '';
}

function farmer() {
  const f = state.farmer;
  return header('Кабинет фермера', esc(f.name || '')) + `<div class="scroll content narrow"><section class="card"><h3>Моя точка приёма</h3><p>${esc(f.address || '')}</p><p>Сегодня принято: <strong>${f.received_today_kg || 0} кг</strong> · Доступно: ${f.remaining_kg || 0} кг</p><form id="farmer-form" class="column">${input('Лимит приёма на сегодня, кг', 'daily_limit_kg', f.daily_limit_kg ?? 100, 'number', 'min="0" max="10000" step="0.01"')}<label><input name="is_active" type="checkbox" ${f.is_active ? 'checked' : ''}> Точка открыта</label><fieldset><legend>Принимаемые фракции</legend>${Object.entries(fractions).map(([k, v]) => `<label class="fraction"><input name="fractions" type="checkbox" value="${k}" ${f.fractions?.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</fieldset><button class="button">Сохранить точку</button></form></section>
    <h3>Входящие партии · На переработку</h3><p class="caption muted">Пунктир — прямая до вашей точки, не дорожный маршрут.</p><div id="farmer-map" class="map-canvas" aria-label="Карта партий на переработку"></div>${state.incoming.map(r => `<div class="card" data-farmer-request="${r.id}"><h3>${esc(r.title || 'Партия #' + r.id)} · ${r.weight_kg} кг</h3><p>${esc(r.address)} · ${labels[r.status]}</p><p>${esc(r.description)}</p>${farmerRoute(r)}${r.status === 'PICKED_UP' ? `<label class="field"><span>Фракция приёмки</span><select class="input" id="fraction-${r.id}">${(f.fractions || []).map(k => `<option value="${k}">${fractions[k]}</option>`).join('')}</select></label>${button('Подтвердить приёмку партии', 'receive:' + r.id)}` : ''}</div>`).join('') || empty('Подходящих партий пока нет.')}${telegramButton()}${achievements()}</div>${navbar('farmer')}`;
}

function certificate() {
  const a = state.analytics;
  return header('ESG-сертификат партнёра SaveFood', '', 'business') + `<div class="scroll content narrow"><section class="esg-certificate">${BrandLogo()}<span class="eyebrow">Бишкек · Партнёр SaveFood</span><h1>Сертификат<br>эко-вклада</h1><p>Партнёр SaveFood</p><h2>${esc(a.name || '')}</h2><div class="certificate-total">${a.saved_kg || 0}<small> кг еды спасено</small></div><p>Предотвращено ориентировочно <strong>${a.co2_kg || 0} кг CO₂</strong></p><p>Передано на переработку ${a.recycled_kg || 0} кг · Отгрузок ${a.shipments || 0}</p><p>Спасибо за вклад в устойчивый Бишкек!</p><hr><small>${esc(a.certificate_id || '')} · ${esc(a.issued_on || '')}<br>${esc(a.co2_factor || '')}<br>Учебный стенд. Сертификат платформы, не независимый ESG-аудит.</small></section>${button('Печать / Сохранить PDF', 'print-certificate')}</div>`;
}

function render() {
  const previousScroll = lastRenderedHash === location.hash ? (document.querySelector('.screen > .scroll, .admin-scroll')?.scrollTop || 0) : 0;
  if (loadedHash !== location.hash) {
    document.querySelector('#app').innerHTML = state.error ? `<div role="alert">${esc(state.error)}</div>` : skeleton();
    return;
  }
  maps.forEach(m => { m.stop(); m.remove(); }); maps = [];
  const [name, id] = route();
  const screenChanged = Boolean(lastScreenName && lastScreenName !== name);
  lastScreenName = name;
  let content;
  if (name === 'home') content = home();
  else if (name === 'auth') content = auth();
  else if (name === 'create') content = create();
  else if (name === 'verdict') content = verdict();
  else if (name === 'analyzing') content = header('Проверяем еду') + `<div class="scroll center"><div class="vision-scanner"><img src="${esc(state.photoUrl)}" alt="Анализируемое фото"><span class="scan-line"></span></div>${icon('loader-circle', 'spinner')}<h2>Анализируем фото и описание…</h2><p>Gemini Vision анализирует свежесть, состав и упаковку…</p></div>`;
  else if (name === 'map' || name === 'list') content = mapScreen();
  else if (name === 'request') content = requestDetail();
  else if (name === 'inspection') content = inspection();
  else if (name === 'delivery') content = id ? delivery() : tracker(true);
  else if (name === 'tracker') content = tracker();
  else if (name === 'rewards' || name === 'qr') content = rewards();
  else if (name === 'manager' || name === 'invite') content = manager();
  else if (name === 'profile') content = profile();
  else if (name === 'business') content = business();
  else if (name === 'farmer') content = farmer();
  else if (name === 'certificate') content = certificate();
  else if (name === 'admin') content = renderAdminScreen(state.me);
  else content = home();
  document.querySelector('#app').innerHTML = `<div class="shell"><article class="screen" data-screen="${esc(name)}" aria-busy="${state.busy}">${state.error ? `<div class="app-message error" role="alert">${esc(state.error)}</div>` : state.message ? `<div class="app-message" role="status">${esc(state.message)}</div>` : ''}${content}${name === 'invite' ? inviteModal() : ''}${state.coupon ? qrModal() : ''}${state.telegramModal ? telegramModal() : ''}${nativeState.installModal ? renderInstallModal() : ''}${renderStoryModal()}</article></div>`;
  if (screenChanged) document.querySelector('.screen > .scroll, .admin-workspace')?.classList.add('screen-enter');
  if (state.busy) document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  document.querySelector('#live').textContent = state.error || state.message || document.querySelector('h2,h1')?.textContent || '';
  mountMaps();
  const scroller = document.querySelector('.screen > .scroll, .admin-scroll');
  if (scroller) scroller.scrollTop = previousScroll;
  lastRenderedHash = location.hash;
  if (state.coupon) QRCode.toCanvas(document.querySelector('#coupon-qr'), state.coupon.qr_code_token, { width: 200, margin: 2 }).catch(showError);
  if (nativeState.installModal) {
    const installQr = document.querySelector('#install-app-qr');
    if (installQr) QRCode.toCanvas(installQr, getInstallUrl(), { width: 180, margin: 2, color: { dark: '#0F1F17', light: '#FFFFFF' } }).catch(showError);
  }
  const dialog = document.querySelector('[role="dialog"]');
  dialog?.querySelector('button,input,a[href]')?.focus();
  dismissSplash();
}

function makeMap(id, center = [42.8746, 74.5698], zoom = 13) {
  const map = L.map(id, { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  maps.push(map); return map;
}

function mountMaps() {
  if (document.querySelector('#farmer-map')) {
    const map = makeMap('farmer-map');
    const point=state.points.find(p=>p.id===state.farmer.point_id), food=state.incoming.find(f=>f.id===state.selected)||state.incoming.find(f=>f.status!=='DELIVERED');
    if(point&&food){pin(L,[Number(point.latitude),Number(point.longitude)],'POINT').addTo(map);L.polyline([[Number(food.latitude),Number(food.longitude)],[Number(point.latitude),Number(point.longitude)]],{color:'#16A34A',dashArray:'7 9',weight:4}).addTo(map);map.fitBounds([[Number(food.latitude),Number(food.longitude)],[Number(point.latitude),Number(point.longitude)]],{padding:[30,30],animate:false});}
    state.incoming.filter(f => f.status !== 'DELIVERED').forEach(f => pin(L,[Number(f.latitude), Number(f.longitude)],'RECYCLING').addTo(map).bindTooltip(esc(f.title || 'Партия')));
  }
  if (document.querySelector('#pick-map')) {
    const center = [Number(state.form.latitude), Number(state.form.longitude)];
    const map = makeMap('pick-map', center);
    const marker = L.circleMarker(center, { color: '#16A34A', fillOpacity: 0.8 }).addTo(map);
    map.on('click', e => {
      marker.setLatLng(e.latlng);
      for (const [name, value] of [['latitude', e.latlng.lat], ['longitude', e.latlng.lng]]) {
        state.form[name] = value.toFixed(6); document.querySelector(`[name="${name}"]`).value = state.form[name];
      }
    });
  }
  if (document.querySelector('#requests-map')) {
    const map = makeMap('requests-map');
    const foods = visibleRequests();
    foods.forEach(f => {
      const content = document.createElement('div');
      content.innerHTML = `<strong>${esc(f.title || 'Заявка #' + f.id)}</strong><p>${esc(f.address)}</p>`;
      content.innerHTML += button('Показать маршрут','route:' + f.id,'secondary');
      if (state.me?.role === 'volunteer') content.innerHTML += button('Взять заявку', 'accept:' + f.id, 'compact');
      pin(L,[Number(f.latitude), Number(f.longitude)],f.final_category, Date.now()-new Date(f.created_at)<15*60000).addTo(map).bindPopup(content);
    });
    const selected=foods.find(f=>f.id===state.selected), destination=selected&&nearest(selected)[0];
    if(destination){L.polyline([[Number(selected.latitude),Number(selected.longitude)],[Number(destination.latitude),Number(destination.longitude)]],{color:'#16A34A',dashArray:'7 9',weight:4}).addTo(map);map.fitBounds([[Number(selected.latitude),Number(selected.longitude)],[Number(destination.latitude),Number(destination.longitude)]],{padding:[30,30],animate:false});}
    state.points.filter(p => state.filter === 'all' || state.filter === 'points' || p.type === state.filter).forEach(p => {
      const content = document.createElement('div'); content.textContent = `${p.name}: ${p.address}`;
      pin(L,[Number(p.latitude), Number(p.longitude)],'POINT').addTo(map).bindPopup(content);
    });
  }
  if (document.querySelector('#delivery-map') && state.food) {
    const f = state.food, map = makeMap('delivery-map', [Number(f.latitude), Number(f.longitude)]);
    L.circleMarker([Number(f.latitude), Number(f.longitude)], { color: '#16A34A' }).addTo(map).bindTooltip('Место забора');
    const deliverable = nearest(f, true);
    const target=deliverable.find(p=>p.id===f.selectedPoint)||deliverable[0];if(target){L.polyline([[Number(f.latitude),Number(f.longitude)],[Number(target.latitude),Number(target.longitude)]],{color:'#16A34A',dashArray:'7 9',weight:4}).addTo(map);map.fitBounds([[Number(f.latitude),Number(f.longitude)],[Number(target.latitude),Number(target.longitude)]],{padding:[30,30],animate:false});}
    deliverable.forEach(p => L.circleMarker([Number(p.latitude), Number(p.longitude)], { color: '#0284C7' }).addTo(map).bindTooltip(esc(p.name)));
  }
  if (document.querySelector('#detail-map') && state.food) {
    const f = state.food, pos = [Number(f.latitude), Number(f.longitude)];
    const map = makeMap('detail-map', pos, 15);
    pin(L, pos, f.final_category).addTo(map).bindTooltip(esc(f.title || 'Место забора'));
    const target = nearest(f)[0];
    if (target) {
      const dst = [Number(target.latitude), Number(target.longitude)];
      pin(L, dst, 'POINT').addTo(map).bindTooltip(esc(target.name));
      L.polyline([pos, dst], { color: '#16A34A', dashArray: '7 9', weight: 4 }).addTo(map);
      map.fitBounds([pos, dst], { padding: [30, 30], animate: false });
    }
  }
  mountAdminMap(L, makeMap);
}

async function load() {
  const current = ++version;
  clearTimeout(poll);
  const [name, id] = route();
  state.coupon = null; state.food = null;
  try {
    const data = {};
    data.me = hasSession() ? await api('users/me/') : null;
    if (current !== version) return;
    const required = { create: ['donor'], verdict: ['donor'], analyzing: ['donor'], tracker: ['donor'], rewards: ['donor'], qr: ['donor'], inspection: ['volunteer'], delivery: ['volunteer'], manager: ['manager'], invite: ['manager'], admin: ['admin'], business: ['business'], certificate: ['business'], farmer: ['farmer'], profile: Object.keys(roles) };
    const isAdminUser = data.me?.role === 'admin' || data.me?.is_staff;
    if (required[name] && !(name === 'admin' && isAdminUser) && !required[name].includes(data.me?.role)) { state.me = data.me; state.message = 'Войдите под подходящей ролью.'; go('auth'); return; }
    if (name === 'admin') await loadAdminData(id);
    if (['profile', 'tracker', 'delivery', 'business', 'farmer'].includes(name) && data.me) [data.achievements, data.leaders, data.telegram] = await Promise.all([api('achievements/'), api('leaderboard/'), api('telegram/link/')]);
    if (data.me?.role === 'volunteer' && ['profile', 'delivery'].includes(name) && !id) data.patronage = await api('volunteer/patronage/');
    if (name === 'delivery' && id && state.food?.id !== Number(id)) resetDeliveryProof();
    if (['business', 'certificate'].includes(name)) [data.business, data.analytics, data.mine] = await Promise.all([api('business/profile/'), api('business/analytics/'), all('requests/my/')]);
    if (name === 'farmer') [data.farmer, data.incoming,data.points] = await Promise.all([api('farmer/profile/'), api('farmer/incoming/'),all('dropoff-points/')]);
    if (name === 'auth') data.demo = (await api('auth/demo/', { auth: false })).enabled;
    if (name === 'home') [data.stats,data.recent] = await Promise.all([api('stats/summary/'),api('requests/?ordering=-created_at').then(p=>(p.results || p).slice(0,4))]);
    if (['map', 'list'].includes(name)) [data.requests, data.points] = await Promise.all([all('requests/'), all('dropoff-points/')]);
    if (name === 'tracker' || name === 'delivery' && !id) data.mine = await all('requests/my/');
    if (['inspection', 'delivery'].includes(name) && id) [data.food, data.points] = await Promise.all([api(`requests/${id}/`), all('dropoff-points/')]);
    if (name === 'request' && id) [data.food, data.points] = await Promise.all([api(`requests/${id}/`).catch(() => null), all('dropoff-points/')]);
    if (['rewards', 'qr'].includes(name)) [data.rewards, data.coupons] = await Promise.all([all('rewards/'), api('rewards/my/')]);
    if (['manager', 'invite'].includes(name)) [data.team, data.org] = await Promise.all([all('manager/volunteers/'), api('manager/volunteers/my-organization/')]);
    if (current !== version) return;
    if (name === 'create' && !state.editId && !state.form.contact_phone && data.me?.phone) state.form.contact_phone = data.me.phone;
    if(data.achievements){if(state.badgeOwner===data.me?.id && data.achievements.badges.some(b=>b.earned&&!state.achievements.badges.find(old=>old.id===b.id)?.earned))celebrate();state.badgeOwner=data.me?.id;}
    Object.assign(state, data);
    loadedHash = location.hash;
    render();
    if (['tracker', 'delivery', 'home'].includes(name) && !state.busy) poll = setTimeout(refreshLive, 7000);
  } catch (error) {
    if (current === version) {
      if (!hasSession() && name !== 'auth') { state.me = null; state.message = 'Сессия истекла. Войдите снова.'; go('auth'); }
      else showError(error);
    }
  }
}

async function refreshLive() {
  const earnedBefore=state.achievements.badges.filter(b=>b.earned).map(b=>b.id);
  const [name, id] = route();
  if(name==='home'&&document.activeElement?.id==='impact-slider'){poll=setTimeout(refreshLive,7000);return;}
  try {
    if (name === 'home') [state.stats,state.recent] = await Promise.all([api('stats/summary/'),api('requests/?ordering=-created_at').then(p=>(p.results || p).slice(0,4))]);
    else if (name === 'tracker' || name === 'delivery' && !id) {
      [state.mine, state.me, state.achievements, state.leaders] = await Promise.all([all('requests/my/'), api('users/me/'), api('achievements/'), api('leaderboard/')]);
    } else return;
    if(state.achievements.badges.some(b=>b.earned&&!earnedBefore.includes(b.id)))celebrate();
    render();
  } catch (error) { showError(error); }
  poll = setTimeout(refreshLive, 7000);
}

function showError(error) { state.error = error.message || 'Не удалось выполнить запрос.'; state.busy = false; render(); }

async function work(fn, silent = false) {
  if (state.busy) return;
  state.busy = true; state.error = ''; state.message = '';
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try { await fn(); if (!silent && !state.message && !state.error) state.message='Готово. Данные обновлены.'; }
  catch (error) { showError(error); }
  finally { state.busy = false; render(); clearTimeout(toastTimer); if(state.message)toastTimer=setTimeout(()=>{state.message='';document.querySelector('.app-message:not(.error)')?.remove();},5000); }
}

async function selectPhoto(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error('Нужен JPG, PNG или WebP до 10 МБ.');
  file = await compressPhoto(file);
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.file = file; state.photoUrl = URL.createObjectURL(file); state.analysis = null;
}

async function action(value) {
  const [name, id] = value.split(':');
  state.error = '';
  if (name === 'open-install') {
    nativeState.installModal = true;
    nativeState.pwaHint = '';
    render();
    checkApkAvailable().then(() => { if (nativeState.installModal) render(); });
    return;
  }
  if (name === 'close-install') { nativeState.installModal = false; render(); return; }
  if (name === 'install-pwa') { await triggerPwaInstall(); render(); return; }
  if (name === 'open-story') {
    await work(async () => {
      await buildImpactStory({
        user: state.me,
        metrics: state.achievements?.metrics || {},
        badges: state.achievements?.badges || [],
        roleLabel: roles[state.me?.role] || '',
      });
    }, true);
    return;
  }
  if (name === 'close-story') { storyState.open = false; render(); return; }
  if (name === 'share-story') { await shareImpactStory(); render(); return; }
  if (name === 'detect-delivery-gps') {
    if (!navigator.geolocation) {
      state.deliveryProof.gpsError = 'Браузер не поддерживает геолокацию.';
      render();
      return;
    }
    state.deliveryProof.gpsError = '';
    navigator.geolocation.getCurrentPosition(
      pos => {
        state.deliveryProof.lat = Number(pos.coords.latitude.toFixed(6));
        state.deliveryProof.lng = Number(pos.coords.longitude.toFixed(6));
        state.message = 'Геолокация получена.';
        render();
      },
      () => {
        state.deliveryProof.gpsError = 'Не удалось получить координаты GPS. Проверьте разрешение геолокации.';
        render();
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
    return;
  }
  if (name === 'quick-box') {
    await work(async () => {
      const created = await api('business/quick-box/', { method: 'POST', body: { preset: id } });
      await load();
      state.message = `Бокс конца смены #${created.id} (${created.weight_kg} кг) опубликован на карте!`;
    });
    return;
  }
  if (name === 'patronage-biz' || name === 'patronage-dist') {
    await work(async () => {
      const body = name === 'patronage-biz' ? { business_id: Number(id) } : { district: value.slice('patronage-dist:'.length) };
      state.patronage = await api('volunteer/patronage/', { method: 'POST', body });
      state.message = 'Настройки шефства сохранены.';
    });
    return;
  }
  if (await handleAdminAction(value, { work, render, setMessage: msg => { state.message = msg; } })) return;
  if (name === 'copy-code') { await work(async()=>{await navigator.clipboard.writeText(state.coupon.qr_code_token);state.copied=true;state.message='Код скопирован.';}); return; }
  if (name === 'preset') { await work(async()=>{const presets={plov:['Свежий плов и самса','Свежий плов, приготовлен сегодня'],bread:['Выпечка из пекарни','Свежий хлеб и выпечка'],scraps:['Овощные очистки для фермы','Овощные очистки, только для компоста и корма']}; const item=presets[id];if(!item)throw Error('Неизвестный образец');const r=await fetch('/assets/'+id+'.jpg');if(!r.ok)throw Error('Фото недоступно');await selectPhoto(new File([await r.blob()],id+'.jpg',{type:'image/jpeg'}));Object.assign(state.form,{title:item[0],description:item[1],weight_kg:'3',expiry_info:'Сегодня; осмотр при заборе',storage_conditions:'Требует подтверждения отправителем',contact_phone:state.form.contact_phone||state.me?.phone||'+996 555 000 101',address:'Бишкек, проспект Чуй (демо)',pickup_time_window:'По договорённости'});state.message='Демо-образец выбран. Проверьте адрес и условия перед публикацией.';});document.querySelector('#food-form')?.requestSubmit();return;}
  if(name==='route'){state.selected=Number(id);render();document.querySelector('#requests-map,#farmer-map')?.scrollIntoView({block:'center'});return;}
  if (name === 'print-certificate') { window.print(); return; }
  if (name === 'close-telegram') { state.telegramModal = false; render(); return; }
  if (['telegram', 'telegram-new', 'telegram-refresh', 'telegram-unlink', 'pos-generate', 'pos-revoke', 'pos-simulate', 'receive'].includes(name)) {
    await work(async () => {
      if (name.startsWith('telegram')) {
        if (name === 'telegram-unlink') await api('telegram/link/', { method: 'DELETE' });
        state.telegram = await api('telegram/link/', { method: name === 'telegram-new' || name === 'telegram' && !state.telegram.connected ? 'POST' : 'GET' });
        state.telegramModal = true;
      }
      if (name === 'pos-generate') { const r = await api('business/pos-key/', { method: 'POST' }); state.posKey = r.key; state.business.pos_key_hint = r.hint; }
      if (name === 'pos-revoke') { await api('business/pos-key/', { method: 'DELETE' }); state.posKey = ''; state.business.pos_key_hint = ''; }
      if (name === 'pos-simulate') {
        const result = await api('pos/sync-leftovers/', { method: 'POST', auth: false, headers: { 'X-POS-API-Key': state.posKey }, body: { reference: 'demo-shift-' + crypto.randomUUID(), items: [{ name: 'POS: свежая выпечка', weight_kg: 12, expiry_info: 'Приготовлено сегодня, проверить при заборе', storage_conditions: 'Закрытая тара' }, { name: 'POS: овощные очистки', weight_kg: 10, expiry_info: 'Сегодня', storage_conditions: 'Отдельный контейнер для компоста' }] } });
        await load(); state.message = 'POS: созданы реальные заявки #' + result.request_ids.join(', ') + '. Они доступны на карте.';
      }
      if (name === 'receive') { const fraction = document.querySelector('#fraction-' + id).value; await api('farmer/' + id + '/receive/', { method: 'POST', body: { fraction } }); await load(); state.message = 'Приёмка подтверждена. Партия доставлена.'; }
    }); return;
  }
  if (name === 'auth-mode') { state.authMode = id; state.error = ''; render(); return; }
  if (name === 'filter') { state.filter = id; render(); return; }
  if (name === 'close-qr') { state.coupon = null; render(); return; }
  if (name === 'inspection' || name === 'delivery' || name === 'request') { go(name, id); return; }
  if (name === 'login-request') { state.returnHash = 'request/' + id; go('auth'); return; }
  if (name === 'coupon') { state.coupon = state.coupons.find(c => c.id === Number(id)); render(); return; }
  if (!['demo', 'logout', 'demo-photo', 'publish', 'accept', 'pickup', 'finish', 'redeem', 'revoke', 'activate', 'edit', 'cancel'].includes(name)) { go(name); return; }
  await work(async () => {
    if (name === 'demo') {
      state.posKey = ''; state.telegramModal = false;
      setTokens(await api('auth/demo/', { method: 'POST', body: { role: id }, auth: false }));
      state.me = await api('users/me/');
      resetCreateForm();
      const targetHash = state.returnHash; state.returnHash = '';
      if (targetHash) { const [rName, rId] = targetHash.split('/'); go(rName, rId); }
      else go(state.me.role === 'admin' || state.me.is_staff ? 'admin' : { donor: 'create', volunteer: 'map', manager: 'manager', admin: 'admin', business: 'business', farmer: 'farmer' }[state.me.role]);
    }
    if (name === 'logout') { state.posKey = ''; state.telegramModal = false; state.returnHash = ''; setTokens(); state.me = null; resetCreateForm(); go('auth'); }
    if (name === 'demo-photo') { const response = await fetch('/assets/plov.jpg'); if (!response.ok) throw new Error('Фото недоступно.'); await selectPhoto(new File([await response.blob()], 'demo-food.jpg', { type: 'image/jpeg' })); }
    if (name === 'publish') {
      if (!state.file || !state.analysis) throw new Error('Сначала загрузите фото и выполните анализ.');
      if (state.analysis.is_food === false || state.analysis.ai_category === 'NOT_FOOD') {
        throw new Error('На фото не обнаружена еда. Загрузите чёткое фото продукта или блюда.');
      }
      const body = new FormData(); for (const [k, v] of Object.entries(state.form)) if (v !== '') body.set(k, v);
      body.set('photo', state.file);
      await api(state.editId ? `requests/${state.editId}/` : 'requests/', { method: state.editId ? 'PATCH' : 'POST', body });
      resetCreateForm();
      state.message = 'Заявка сохранена. Статус — Создана.';
      go('tracker');
    }
    if (name === 'accept') { await api(`requests/${id}/accept/`, { method: 'PATCH' }); go('inspection', id); }
    if (name === 'pickup') { const final_category = document.querySelector('#final-category').value; await api(`requests/${id}/pickup/`, { method: 'PATCH', body: { final_category } }); go('delivery', id); }
    if (name === 'finish') {
      const dropoff_point_id = Number(document.querySelector('#dropoff-point').value);
      const proof = state.deliveryProof;
      let body = { dropoff_point_id };
      if (proof.file || (proof.lat !== null && proof.lng !== null)) {
        const fd = new FormData();
        fd.set('dropoff_point_id', String(dropoff_point_id));
        if (proof.file) fd.set('delivery_photo', proof.file);
        if (proof.lat !== null && proof.lng !== null) {
          fd.set('delivery_lat', String(proof.lat));
          fd.set('delivery_lng', String(proof.lng));
        }
        body = fd;
      }
      const delivered = await api(`requests/${id}/deliver/`, { method: 'PATCH', body });
      resetDeliveryProof();
      state.message = delivered.gps_verified
        ? `Доставка завершена · GPS подтверждён (${delivered.delivery_distance_m} м)!`
        : 'Доставка завершена. Спасибо за помощь!';
      go('delivery');
    }
    if (name === 'redeem') { state.copied=false; state.coupon = await api(`rewards/${id}/redeem/`, { method: 'POST' }); state.me = await api('users/me/'); state.coupons = await api('rewards/my/'); celebrate(); render(); }
    if (['revoke', 'activate'].includes(name)) { await api(`manager/volunteers/${id}/${name}/`, { method: 'PATCH' }); await load(); }
    if (name === 'edit') {
      const f = await api(`requests/${id}/`); for (const key of Object.keys(state.form)) state.form[key] = f[key] ?? '';
      if (!state.form.contact_phone && state.me?.phone) state.form.contact_phone = state.me.phone;
      state.editId = f.id; state.analysis = null;
      if (f.photo) { const r = await fetch(f.photo); await selectPhoto(new File([await r.blob()], 'food.jpg', { type: r.headers.get('Content-Type') || 'image/jpeg' })); }
      go('create');
    }
    if (name === 'cancel') { await api(`requests/${id}/`, { method: 'DELETE' }); state.message = 'Заявка отменена.'; if (route()[0] === 'request') go('tracker'); else await load(); }
  }, ['demo', 'logout', 'redeem', 'accept', 'pickup'].includes(name));
}

document.addEventListener('click', e => {
  const control = e.target.closest('[data-action]');
  if (control && !control.disabled) { e.preventDefault(); haptic(10); action(control.dataset.action); }
});
document.addEventListener('input', e => {
  if (handleAdminInput(e)) return;
  if(e.target.id==='impact-slider'){state.weeklyKg=Number(e.target.value);document.querySelector('#weekly-value').textContent=state.weeklyKg+' кг';document.querySelector('#impact-result').innerHTML=impactResult();}
  if (e.target.closest('#food-form') && e.target.name in state.form) { state.form[e.target.name] = e.target.value; state.analysis = null; }
});
document.addEventListener('change', async e => {
  if (handleAdminChange(e)) return;
  if (e.target.id === 'delivery-photo') {
    const raw = e.target.files?.[0];
    if (!raw) return;
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(raw.type) || raw.size > 10 * 1024 * 1024) {
        throw new Error('Нужен JPG, PNG или WebP до 10 МБ.');
      }
      const compressed = await compressPhoto(raw);
      if (state.deliveryProof.photoUrl) URL.revokeObjectURL(state.deliveryProof.photoUrl);
      state.deliveryProof.file = compressed;
      state.deliveryProof.photoUrl = URL.createObjectURL(compressed);
      state.message = 'Фото передачи готово к отправке.';
      render();
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (e.target.id === 'food-photo') {
    if(state.busy)return;state.busy=true;e.target.disabled=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{await selectPhoto(e.target.files[0]);const form=document.querySelector('#food-form');if(form){let preview=form.querySelector('[alt="Выбранное фото еды"]');if(!preview){preview=document.createElement('img');preview.className='food-photo';preview.alt='Выбранное фото еды';form.prepend(preview);}preview.src=state.photoUrl;}}
    catch(error){showError(error);}
    finally{state.busy=false;e.target.disabled=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
  }
  if (e.target.id === 'dropoff-point' && state.food) {
    state.food.selectedPoint=Number(e.target.value);
    render();
    return;
  }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  haptic(10);
  if (handleAdminSubmit(e, { work, setMessage: msg => { state.message = msg; } })) return;
  const formData = new FormData(e.target);
  const data = Object.fromEntries(formData);
  if (e.target.id === 'batch-form') { work(async () => { await api('business/batches/', { method: 'POST', body: data }); await load(); state.message = 'Партия опубликована на карте.'; }); return; }
  if (e.target.id === 'business-form') { data.schedule_enabled = formData.has('schedule_enabled'); work(async () => { state.business = await api('business/profile/', { method: 'PATCH', body: data }); state.message = 'Расписание сохранено.'; }); return; }
  if (e.target.id === 'farmer-form') { data.is_active = formData.has('is_active'); data.fractions = formData.getAll('fractions'); work(async () => { state.farmer = await api('farmer/profile/', { method: 'PATCH', body: data }); state.message = 'Настройки точки сохранены.'; }); return; }
  if (e.target.id === 'search-form') { state.query = data.query.trim(); render(); return; }
  if (e.target.id === 'food-form') {
    work(async () => {
      if (!state.file) throw new Error('Добавьте фото еды.');
      Object.assign(state.form, data);
      const body = new FormData(); body.set('photo', state.file); body.set('weight_kg', state.form.weight_kg);
      body.set('description', [state.form.title, state.form.description, state.form.expiry_info, state.form.storage_conditions].join('\n'));
      location.hash = 'analyzing'; render();
      try { state.analysis = await api('ai/analyze-food/', { method: 'POST', body }); go('verdict'); }
      catch (error) { location.hash = 'create'; throw error; }
    });
  }
  if (e.target.id === 'auth-form') work(async () => {
    state.email = data.email;
    if (state.authMode === 'register') { await api('auth/register/', { method: 'POST', body: data, auth: false }); state.authMode = 'verify'; state.message = 'Введите код из письма. В локальном demo он выводится в лог Celery.'; render(); }
    else if (state.authMode === 'verify') { await api('auth/verify-email/', { method: 'POST', body: data, auth: false }); state.authMode = 'login'; state.message = 'Email подтверждён. Войдите с паролем.'; render(); }
    else {
      setTokens(await api('auth/login/', { method: 'POST', body: data, auth: false }));
      state.me = await api('users/me/');
      resetCreateForm();
      const targetHash = state.returnHash; state.returnHash = '';
      if (targetHash) { const [rName, rId] = targetHash.split('/'); go(rName, rId); }
      else go(state.me.role === 'admin' || state.me.is_staff ? 'admin' : { donor: 'tracker', volunteer: 'map', manager: 'manager', admin: 'admin', business: 'business', farmer: 'farmer' }[state.me.role]);
    }
  });
  if (e.target.id === 'invite-form') work(async () => { await api('manager/volunteers/', { method: 'POST', body: data }); state.message = 'Волонтёр добавлен в организацию.'; go('manager'); });
});
document.addEventListener('keydown', e => {
  const modal = document.querySelector('[role="dialog"]'); if (!modal) return;
  if (e.key === 'Escape') { state.coupon = null; state.telegramModal = false; nativeState.installModal = false; storyState.open = false; if (route()[0] === 'invite') go('manager'); else render(); }
  if (e.key === 'Tab') {
    const fields = [...modal.querySelectorAll('button:not(:disabled),input,a[href],select')], first = fields[0], last = fields.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
initNativeShell(render);
window.addEventListener('hashchange', load);
Promise.all(ICON_NAMES.map(async name => {
  const r = await fetch(`/assets/icons/${name}.svg`); if (!r.ok) throw new Error('Не удалось загрузить иконки.'); ICONS[name] = await r.text();
})).then(load).catch(showError);

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
