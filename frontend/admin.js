import './admin.css';
import { api, all } from './api.js';
import { esc, icon, button, badge, BrandLogo } from './ui.js';
import { pin } from './polish.js';

const STATUS_LABELS = {
  CREATED: 'Создана',
  ACCEPTED: 'Принята',
  PICKED_UP: 'Забрана',
  DELIVERED: 'Доставлена',
  CANCELLED: 'Отменена',
};

const ROLE_LABELS = {
  donor: 'Отправитель',
  volunteer: 'Волонтёр',
  manager: 'Менеджер',
  business: 'B2B / HoReCa',
  farmer: 'Фермер',
  admin: 'Администратор',
};

const FACILITY_LABELS = {
  shelter: 'Приют / столовая',
  farm: 'Эко-ферма',
  compost: 'Компост / биогаз',
};

const ADMIN_TABS = [
  ['overview', 'monitor', 'Обзор и аналитика'],
  ['requests', 'clipboard-list', 'Модерация заявок'],
  ['dropoff', 'map-pin', 'Точки приёма (Карта)'],
  ['team', 'users', 'Команда и организации'],
  ['rewards', 'gift', 'Магазин бонусов'],
];

const emptyDropoffForm = () => ({
  id: null,
  name: '',
  facility_kind: 'shelter',
  address: '',
  latitude: '42.874600',
  longitude: '74.569800',
  daily_limit_kg: '',
  contact_phone: '',
  working_hours: '09:00–21:00',
  is_active: true,
});

const emptyRewardForm = () => ({
  id: null,
  sponsor_name: '',
  title: '',
  description: '',
  points_cost: '150',
  stock_quantity: '',
  is_active: true,
});

export const adminState = {
  tab: 'overview',
  overview: null,
  requests: [],
  reqFilter: { search: '', status: 'all', category: 'all' },
  organizations: [],
  users: [],
  userFilter: { search: '', role: 'all' },
  pointsOpenUserId: null,
  dropoffPoints: [],
  dropoffForm: emptyDropoffForm(),
  rewards: [],
  rewardForm: emptyRewardForm(),
};

const telHref = phone => String(phone || '').replace(/[^\d+]/g, '');

function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

function reqCategoryBadge(cat) {
  if (cat === 'NOT_FOOD') return badge('Не еда', 'red', 'x');
  if (cat === 'RECYCLING') return badge('На переработку', 'amber', 'recycle');
  return badge('Съедобно', '', 'leaf');
}

function reqStatusBadge(st) {
  const kind = st === 'DELIVERED' ? '' : st === 'CANCELLED' ? 'red' : st === 'CREATED' ? 'blue' : 'amber';
  return badge(STATUS_LABELS[st] || st, kind, st === 'DELIVERED' ? 'check-check' : st === 'CANCELLED' ? 'x' : 'clock');
}

function facilityBadge(kind) {
  if (kind === 'compost') return badge('Компост', 'amber', 'recycle');
  if (kind === 'farm') return badge('Эко-ферма', 'amber', 'wheat');
  return badge('Приют / столовая', 'blue', 'house');
}

export async function loadAdminData(subTab) {
  if (subTab && ADMIN_TABS.some(([k]) => k === subTab)) {
    adminState.tab = subTab;
  }
  const [overview, requests, organizations, users, dropoffPoints, rewards] = await Promise.all([
    api('admin-console/overview/'),
    all('admin-console/requests/?page_size=100'),
    all('admin-console/organizations/?page_size=100'),
    all('admin-console/users/?page_size=100'),
    all('admin-console/dropoff-points/?page_size=100'),
    all('admin-console/rewards/?page_size=100'),
  ]);
  adminState.overview = overview;
  adminState.requests = requests;
  adminState.organizations = organizations;
  adminState.users = users;
  adminState.dropoffPoints = dropoffPoints;
  adminState.rewards = rewards;
}

function renderDonut(dist) {
  const shelters = Number(dist?.shelters_kg || 0);
  const recycling = Number(dist?.recycling_kg || 0);
  const b2b = Number(dist?.b2b_kg || 0);
  const total = shelters + recycling + b2b;
  const r = 64;
  const c = 2 * Math.PI * r;
  const slices = [
    { key: 'shelters', label: 'В приюты', kg: shelters, count: dist?.shelters_count || 0, color: '#16A34A' },
    { key: 'recycling', label: 'Фермерам на переработку', kg: recycling, count: dist?.recycling_count || 0, color: '#F59E0B' },
    { key: 'b2b', label: 'B2B-партии', kg: b2b, count: dist?.b2b_count || 0, color: '#0284C7' },
  ];
  let offset = 0;
  const circles = total > 0
    ? slices.map(s => {
        const len = (s.kg / total) * c;
        const el = `<circle cx="90" cy="90" r="${r}" fill="none" stroke="${s.color}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" />`;
        offset += len;
        return el;
      }).join('')
    : `<circle cx="90" cy="90" r="${r}" fill="none" stroke="#E2ECE6" stroke-width="22" />`;

  return `<div class="dist-layout">
    <div class="dist-donut" role="img" aria-label="Распределение еды по потокам">
      <svg viewBox="0 0 180 180">
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="#EDF3EF" stroke-width="22" />
        ${circles}
      </svg>
      <div class="dist-donut-center">
        <strong>${total.toFixed(1)} кг</strong>
        <span>всего потоков</span>
      </div>
    </div>
    <div class="dist-bars">
      ${slices.map(s => {
        const pct = total > 0 ? Math.round((s.kg / total) * 100) : 0;
        return `<div class="dist-row">
          <div class="dist-row-head">
            <span><i class="dist-dot" style="background:${s.color}"></i>${esc(s.label)}</span>
            <strong>${s.kg.toFixed(1)} кг · ${pct}% (${s.count})</strong>
          </div>
          <div class="dist-track"><div class="dist-fill" style="width:${pct}%;background:${s.color}"></div></div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function renderOverviewTab() {
  const o = adminState.overview || {};
  const byRole = o.users_by_role || {};
  const vols = o.top_volunteers || [];
  const logs = o.recent_notifications || [];

  return `
    <section class="kpi-grid" aria-label="Ключевые показатели">
      <div class="kpi-card">
        <span class="kpi-label">Спасённая еда</span>
        <strong class="kpi-value" data-testid="kpi-saved-kg">${o.saved_edible_kg ?? 0} кг</strong>
        <span class="kpi-sub">Подтверждено забором и доставкой</span>
      </div>
      <div class="kpi-card kpi-card--amber">
        <span class="kpi-label">Переработанная органика</span>
        <strong class="kpi-value" data-testid="kpi-recycled-kg">${o.recycled_kg ?? 0} кг</strong>
        <span class="kpi-sub">На эко-фермы и в компост</span>
      </div>
      <div class="kpi-card kpi-card--blue">
        <span class="kpi-label">Предотвращённый CO₂</span>
        <strong class="kpi-value" data-testid="kpi-co2-kg">${o.co2_prevented_kg ?? 0} кг</strong>
        <span class="kpi-sub">Оценка 2.5 кг CO₂ на 1 кг еды</span>
      </div>
      <div class="kpi-card kpi-card--dark">
        <span class="kpi-label">Пользователи</span>
        <strong class="kpi-value" data-testid="kpi-users-total">${o.users_total ?? 0}</strong>
        <div class="role-pills">
          <span class="role-pill">Доноры: ${byRole.donor ?? 0}</span>
          <span class="role-pill">Волонтёры: ${byRole.volunteer ?? 0}</span>
          <span class="role-pill">Менеджеры: ${byRole.manager ?? 0}</span>
          <span class="role-pill">B2B: ${byRole.business ?? byRole.b2b ?? 0}</span>
          <span class="role-pill">Фермеры: ${byRole.farmer ?? 0}</span>
        </div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Заявки платформы</span>
        <strong class="kpi-value" data-testid="kpi-requests">${o.requests_active ?? 0} / ${o.requests_completed ?? 0}</strong>
        <span class="kpi-sub">Активных: ${o.requests_active ?? 0} · Завершено: ${o.requests_completed ?? 0} · Всего: ${o.requests_total ?? 0}</span>
      </div>
      <div class="kpi-card kpi-card--amber">
        <span class="kpi-label">Выданные купоны</span>
        <strong class="kpi-value" data-testid="kpi-coupons">${o.coupons_issued ?? 0}</strong>
        <span class="kpi-sub">Активных наград: ${o.active_rewards_count ?? 0} · Точек приёма: ${o.dropoff_points_count ?? 0}</span>
      </div>
    </section>

    <div class="admin-grid-2">
      <section class="card">
        <h3>Распределение еды по потокам</h3>
        <p class="caption muted">Соотношение объёма: приюты, переработка на фермах и B2B-партии HoReCa.</p>
        ${renderDonut(o.food_distribution)}
      </section>

      <section class="card">
        <h3>Топ-волонтёры Бишкека</h3>
        <p class="caption muted">Лидеры по доставленным партиям и спасённым килограммам.</p>
        <div class="volunteer-rank-list">
          ${vols.length ? vols.map((v, idx) => `<div class="volunteer-rank-row">
            <span class="rank-num ${idx < 3 ? 'top-' + (idx + 1) : ''}">#${idx + 1}</span>
            <div class="column gap4 fill">
              <strong>${esc(v.full_name)}</strong>
              <span class="caption muted">${esc(v.organization_name || 'Без организации')} · ${v.deliveries_count} доставок</span>
            </div>
            <strong>${v.saved_kg} кг</strong>
          </div>`).join('') : '<p class="muted">Пока нет завершённых доставок.</p>'}
        </div>
      </section>
    </div>

    <section class="card">
      <div class="row between wrap">
        <div>
          <h3>Живая лента логов Telegram-бота @savefoods_bot</h3>
          <p class="caption muted">Последние 15 записей NotificationLog по событиям платформы.</p>
        </div>
        ${button('Обновить ленту', 'admin-refresh', 'secondary', 'loader-circle', 'style="width:auto;height:38px;min-height:38px;font-size:12px"')}
      </div>
      <div class="tg-feed" data-testid="admin-tg-feed">
        ${logs.length ? logs.map(l => {
          const stKind = l.status === 'sent' ? '' : l.status === 'failed' ? 'red' : l.status === 'pending' ? 'amber' : 'blue';
          return `<div class="tg-feed-item">
            <div class="tg-feed-meta">
              ${badge(l.event, 'neutral', 'mail')}
              ${badge(l.status, stKind, l.status === 'failed' ? 'x' : 'check')}
              <strong>${esc(l.user_name)}</strong>
              <span>(${esc(ROLE_LABELS[l.user_role] || l.user_role)})</span>
              <span>${fmtDate(l.created_at)}</span>
              ${l.error ? `<span class="error-message">${esc(l.error)}</span>` : ''}
            </div>
            <div class="tg-feed-text">${esc(l.text)}</div>
          </div>`;
        }).join('') : '<p class="muted">Событий в журнале Telegram пока нет.</p>'}
      </div>
    </section>
  `;
}

function filteredRequests() {
  const { search, status, category } = adminState.reqFilter;
  const q = search.trim().toLowerCase();
  return adminState.requests.filter(r => {
    if (status !== 'all' && r.status !== status) return false;
    if (category === 'NOT_FOOD') {
      if (r.final_category !== 'NOT_FOOD' && r.ai_category !== 'NOT_FOOD') return false;
    } else if (category !== 'all' && r.final_category !== category) {
      return false;
    }
    if (q) {
      const hay = `${r.id} ${r.title} ${r.description} ${r.address} ${r.contact_phone} ${r.donor_detail?.full_name || ''} ${r.donor_detail?.email || ''} ${r.food_type || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderRequestsCards() {
  const items = filteredRequests();
  return items.length ? items.map(r => {
    const phone = (r.contact_phone || r.donor_detail?.phone || '').trim();
    return `<article class="card admin-req-card" data-admin-request-id="${r.id}">
      <div class="admin-req-head">
        ${r.photo ? `<img class="admin-req-thumb" src="${esc(r.photo)}" alt="${esc(r.title || 'Фото еды')}">` : `<div class="request-thumb">${icon('package')}</div>`}
        <div class="column gap4 fill">
          <div class="row wrap gap8">
            <strong>#${r.id} · ${esc(r.title || 'Без названия')}</strong>
          </div>
          <div class="row wrap gap8">
            ${reqCategoryBadge(r.final_category)}
            ${reqStatusBadge(r.status)}
            ${badge(`${r.weight_kg} кг`, 'neutral', 'package')}
          </div>
          <span class="caption muted">${esc(r.address)} · ${fmtDate(r.created_at)}</span>
        </div>
      </div>

      <div class="admin-verdict-box">
        <strong>Gemini Vision:</strong> ${esc(r.food_type || 'Продукты')} (${esc(r.ai_category)})${r.safe_window_hours ? ` · Окно: ${r.safe_window_hours}ч` : ''}${r.storage_requirement ? ` · ${esc(r.storage_requirement)}` : ''}<br>
        <span>${esc(r.ai_comment || 'Комментарий ИИ отсутствует.')}</span>
      </div>

      ${r.delivery_photo || (r.delivery_distance_m !== null && r.delivery_distance_m !== undefined) ? `<div class="admin-verdict-box" data-testid="admin-delivery-proof-${r.id}">
        <div class="row wrap gap8">
          <strong>Антифрод доставки:</strong>
          ${r.delivery_distance_m !== null && r.delivery_distance_m !== undefined
            ? badge(r.gps_verified ? `GPS подтверждён · ${r.delivery_distance_m} м` : `GPS расхождение · ${r.delivery_distance_m} м`, r.gps_verified ? '' : 'red', 'map-pin')
            : ''}
        </div>
        ${r.delivery_photo ? `<img class="delivery-proof-preview" style="margin-top:8px;max-height:120px" src="${esc(r.delivery_photo)}" alt="Фото подтверждения доставки #${r.id}">` : ''}
      </div>` : ''}

      <div class="row between wrap gap8">
        <span class="caption">Отправитель: <strong>${esc(r.donor_detail?.full_name || r.donor_detail?.email || '—')}</strong></span>
        ${phone ? `<a class="phone-link" href="tel:${esc(telHref(phone))}">${icon('phone', 'small')}<span>${esc(phone)}</span></a>` : '<span class="caption muted">Телефон не указан</span>'}
      </div>

      <div class="admin-action-row">
        ${button('Подтвердить съедобность', `admin-req-setcat:${r.id}:EDIBLE`, r.final_category === 'EDIBLE' ? 'secondary' : '', 'leaf')}
        ${button('Перевести в переработку', `admin-req-setcat:${r.id}:RECYCLING`, 'secondary', 'recycle')}
        ${r.status !== 'CANCELLED' ? button('Отменить заявку', `admin-req-cancel:${r.id}`, 'danger', 'x') : ''}
      </div>

      <form class="admin-inline-edit" data-admin-req-form="${r.id}">
        <label class="field">
          <span>Вес (кг)</span>
          <input class="input" name="weight_kg" type="number" step="0.01" min="0.01" value="${esc(r.weight_kg)}" required>
        </label>
        <label class="field">
          <span>Статус</span>
          <select class="input" name="status">
            ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </label>
        <button type="submit" class="button secondary">Сохранить</button>
        ${button('Удалить', `admin-req-delete:${r.id}`, 'danger')}
      </form>
    </article>`;
  }).join('') : '<div class="card empty"><p>Заявок по выбранным фильтрам нет.</p></div>';
}

function renderRequestsTab() {
  const { search, status, category } = adminState.reqFilter;
  const items = filteredRequests();

  return `
    <section class="card">
      <div class="admin-toolbar">
        <div class="admin-search-wrap">
          <input class="input" id="admin-req-search" type="search" value="${esc(search)}" placeholder="Поиск по названию, адресу, телефону или донору…" aria-label="Поиск заявок">
        </div>
        <select class="input" id="admin-req-status" aria-label="Фильтр по статусу" style="width:auto;min-width:160px">
          <option value="all" ${status === 'all' ? 'selected' : ''}>Все статусы</option>
          ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${status === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <div class="filters">
          ${[['all', 'Все'], ['EDIBLE', 'Съедобно'], ['RECYCLING', 'Переработка'], ['NOT_FOOD', 'Не еда']].map(([k, label]) =>
            `<button type="button" class="filter ${category === k ? 'active' : ''}" data-action="admin-req-cat-filter:${k}">${label}</button>`
          ).join('')}
        </div>
      </div>
      <p class="caption muted" id="admin-req-count">Найдено заявок: ${items.length} из ${adminState.requests.length}</p>
    </section>

    <div class="admin-request-list" data-testid="admin-requests-list">
      ${renderRequestsCards()}
    </div>
  `;
}

function renderDropoffTab() {
  const f = adminState.dropoffForm;
  return `
    <div class="admin-grid-map">
      <section class="card">
        <div class="row between wrap">
          <div>
            <h3>Интерактивная карта Бишкека</h3>
            <p class="caption muted">Нажмите на любую точку карты, чтобы подставить координаты lat / lng в форму.</p>
          </div>
          ${badge(`${adminState.dropoffPoints.length} точек`, 'blue', 'map-pin')}
        </div>
        <div id="admin-dropoff-map" aria-label="Карта точек приёма Бишкека"></div>
      </section>

      <section class="card">
        <h3>${f.id ? `Редактировать точку #${f.id}` : 'Новая точка приёма'}</h3>
        <form id="admin-dropoff-form" class="column">
          <label class="field">
            <span>Название точки</span>
            <input class="input" name="name" value="${esc(f.name)}" placeholder="Например: Приют «Мээрим»" required>
          </label>
          <label class="field">
            <span>Тип точки</span>
            <select class="input" name="facility_kind">
              <option value="shelter" ${f.facility_kind === 'shelter' ? 'selected' : ''}>Приют / столовая (Съедобно)</option>
              <option value="farm" ${f.facility_kind === 'farm' ? 'selected' : ''}>Эко-ферма (Переработка)</option>
              <option value="compost" ${f.facility_kind === 'compost' ? 'selected' : ''}>Компост / биогаз (Переработка)</option>
            </select>
          </label>
          <label class="field">
            <span>Адрес в Бишкеке</span>
            <input class="input" name="address" value="${esc(f.address)}" placeholder="Бишкек, ул. ..." required>
          </label>
          <div class="form-grid">
            <label class="field">
              <span>Широта (lat)</span>
              <input class="input" name="latitude" type="number" step="0.000001" value="${esc(f.latitude)}" required>
            </label>
            <label class="field">
              <span>Долгота (lng)</span>
              <input class="input" name="longitude" type="number" step="0.000001" value="${esc(f.longitude)}" required>
            </label>
          </div>
          <div class="form-grid">
            <label class="field">
              <span>Лимит приёма (кг/день)</span>
              <input class="input" name="daily_limit_kg" type="number" step="0.01" min="0" value="${esc(f.daily_limit_kg ?? '')}" placeholder="100">
            </label>
            <label class="field">
              <span>Часы работы</span>
              <input class="input" name="working_hours" value="${esc(f.working_hours || '')}" placeholder="09:00–21:00">
            </label>
          </div>
          <label class="field">
            <span>Контактный телефон</span>
            <input class="input" name="contact_phone" value="${esc(f.contact_phone || '')}" placeholder="+996 555 ...">
          </label>
          <label class="admin-check-row">
            <input type="checkbox" name="is_active" ${f.is_active ? 'checked' : ''}>
            <span>Точка активна и отображается на карте</span>
          </label>
          <div class="row gap8">
            <button type="submit" class="button">${f.id ? 'Сохранить точку' : 'Создать точку приёма'}</button>
            ${f.id ? button('Отмена', 'admin-dropoff-reset', 'ghost') : ''}
          </div>
        </form>
      </section>
    </div>

    <section class="column">
      <h3>Существующие точки приёма (${adminState.dropoffPoints.length})</h3>
      <div class="admin-points-grid" data-testid="admin-dropoff-list">
        ${adminState.dropoffPoints.map(p => `<article class="card" data-admin-point-id="${p.id}">
          <div class="row between wrap gap8">
            <strong>${esc(p.name)}</strong>
            <div class="row wrap gap8">
              ${facilityBadge(p.facility_kind || (p.type === 'EDIBLE' ? 'shelter' : 'farm'))}
              ${badge(p.is_active ? 'Активна' : 'Отключена', p.is_active ? '' : 'red', p.is_active ? 'check' : 'x')}
            </div>
          </div>
          <p class="caption">${esc(p.address)}</p>
          <p class="caption muted">Координаты: ${esc(p.latitude)}, ${esc(p.longitude)}${p.daily_limit_kg ? ` · Лимит: ${p.daily_limit_kg} кг/день` : ''}${p.working_hours ? ` · ${esc(p.working_hours)}` : ''}</p>
          <div class="admin-action-row">
            ${button('Редактировать', `admin-dropoff-edit:${p.id}`, 'secondary', 'settings')}
            ${button(p.is_active ? 'Отключить' : 'Включить', `admin-dropoff-toggle:${p.id}`, 'ghost')}
            ${button('Удалить', `admin-dropoff-delete:${p.id}`, 'danger', 'x')}
          </div>
        </article>`).join('') || '<div class="card empty"><p>Точек приёма пока нет.</p></div>'}
      </div>
    </section>
  `;
}

function filteredUsers() {
  const { search, role } = adminState.userFilter;
  const q = search.trim().toLowerCase();
  return adminState.users.filter(u => {
    if (role !== 'all' && u.role !== role) return false;
    if (q) {
      const hay = `${u.full_name} ${u.email} ${u.phone} ${u.organization_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

let activeAdminUserId = null;

function renderUsersCards(currentUserId) {
  const users = filteredUsers();
  return users.map(u => {
    const isSelf = u.id === currentUserId;
    const pointsOpen = adminState.pointsOpenUserId === u.id;
    return `<article class="card admin-user-card" data-admin-user-id="${u.id}">
      <div class="row between wrap gap8">
        <div class="column gap4">
          <strong>${esc(u.full_name || 'Без имени')}</strong>
          <span class="caption muted">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ''}</span>
        </div>
        ${badge(`${u.points_balance} баллов`, 'blue', 'gift')}
      </div>
      <div class="row wrap gap8">
        ${badge(ROLE_LABELS[u.role] || u.role, 'neutral', 'user')}
        ${badge(u.is_verified ? 'Верифицирован' : 'Не верифицирован', u.is_verified ? '' : 'amber', 'shield-check')}
        ${badge(u.is_active ? 'Активен' : 'Заблокирован', u.is_active ? '' : 'red', u.is_active ? 'check' : 'lock-keyhole')}
        ${u.organization_name ? badge(u.organization_name, 'neutral', 'users') : ''}
      </div>
      <p class="caption muted">Заявок: ${u.donated_count ?? 0} · Доставок: ${u.deliveries_count ?? 0} · Telegram: ${u.telegram_connected ? 'подключён' : 'не подключён'}</p>
      <div class="admin-user-controls">
        <select class="input" data-user-role-select="${u.id}" aria-label="Роль для ${esc(u.email)}" ${isSelf ? 'disabled' : ''}>
          ${Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        ${button('Сменить роль', `admin-user-role:${u.id}`, 'secondary', '', isSelf ? 'disabled' : '')}
        ${button(u.is_verified ? 'Снять вериф.' : 'Верифицировать', `admin-user-verify:${u.id}`, 'ghost')}
        ${button(u.is_active ? 'Заблокировать' : 'Разблокировать', `admin-user-active:${u.id}`, u.is_active ? 'danger' : 'secondary', '', isSelf ? 'disabled' : '')}
        ${button('Баллы ±', `admin-user-points-toggle:${u.id}`, 'secondary')}
      </div>
      ${pointsOpen ? `<form class="admin-points-box" data-admin-points-form="${u.id}">
        <strong>Корректировка баллов (текущий баланс: ${u.points_balance})</strong>
        <div class="form-grid">
          <label class="field">
            <span>Изменение (+ / -)</span>
            <input class="input" name="points_delta" type="number" step="1" placeholder="+100 или -50" required>
          </label>
          <label class="field">
            <span>Причина корректировки</span>
            <input class="input" name="points_reason" placeholder="Например: премия волонтёру" required>
          </label>
        </div>
        <button type="submit" class="button compact">Применить корректировку</button>
        ${(u.recent_adjustments || []).length ? `<div class="admin-adj-list">
          <strong>История корректировок:</strong>
          ${u.recent_adjustments.map(a => `<span>${a.delta > 0 ? '+' : ''}${a.delta} б. (${a.balance_before}→${a.balance_after}) · ${esc(a.reason)} · ${fmtDate(a.created_at)}</span>`).join('')}
        </div>` : ''}
      </form>` : ''}
    </article>`;
  }).join('') || '<div class="card empty"><p>Пользователи не найдены.</p></div>';
}

function renderTeamTab(currentUserId) {
  activeAdminUserId = currentUserId;
  const { search, role } = adminState.userFilter;
  const users = filteredUsers();
  const managerCandidates = adminState.users.filter(u => u.is_active);

  return `
    <div class="admin-grid-2">
      <section class="card">
        <h3>Новая волонтёрская организация</h3>
        <form id="admin-org-form" class="column">
          <label class="field">
            <span>Название организации</span>
            <input class="input" name="name" placeholder="Например: Волонтёры Бишкека" required>
          </label>
          <div class="form-grid">
            <label class="field">
              <span>Контактный телефон</span>
              <input class="input" name="contact_phone" placeholder="+996 555 ...">
            </label>
            <label class="field">
              <span>Назначить менеджера</span>
              <select class="input" name="manager">
                <option value="">— Без менеджера —</option>
                ${managerCandidates.map(u => `<option value="${u.id}">${esc(u.full_name || u.email)} (${esc(u.email)})</option>`).join('')}
              </select>
            </label>
          </div>
          <label class="field">
            <span>Описание</span>
            <input class="input" name="description" placeholder="Краткое описание деятельности">
          </label>
          <label class="admin-check-row">
            <input type="checkbox" name="is_verified" checked>
            <span>Организация верифицирована</span>
          </label>
          <button type="submit" class="button">Создать организацию</button>
        </form>
      </section>

      <section class="card">
        <h3>Волонтёрские организации (${adminState.organizations.length})</h3>
        <div class="column" data-testid="admin-orgs-list">
          ${adminState.organizations.map(org => `<div class="tg-feed-item" data-admin-org-id="${org.id}">
            <div class="row between wrap gap8">
              <strong>${esc(org.name)}</strong>
              <div class="row wrap gap8">
                ${badge(org.is_verified ? 'Верифицирована' : 'На проверке', org.is_verified ? '' : 'amber', 'shield-check')}
                ${badge(`${org.volunteers_count ?? 0} волонт.`, 'neutral', 'users')}
              </div>
            </div>
            <p class="caption muted">Менеджер: ${esc(org.manager_name || org.manager_email || 'Не назначен')} ${org.contact_phone ? `· ${esc(org.contact_phone)}` : ''}</p>
            <div class="admin-user-controls">
              <select class="input" data-org-manager-select="${org.id}" aria-label="Менеджер организации ${esc(org.name)}">
                <option value="">— Без менеджера —</option>
                ${managerCandidates.map(u => `<option value="${u.id}" ${org.manager === u.id ? 'selected' : ''}>${esc(u.full_name || u.email)}</option>`).join('')}
              </select>
              ${button('Назначить', `admin-org-manager:${org.id}`, 'secondary')}
              ${button(org.is_verified ? 'Снять верификацию' : 'Верифицировать', `admin-org-verify:${org.id}`, org.is_verified ? 'ghost' : '')}
            </div>
          </div>`).join('') || '<p class="muted">Организаций пока нет.</p>'}
        </div>
      </section>
    </div>

    <section class="card">
      <div class="row between wrap gap8">
        <h3 id="admin-users-heading">Пользователи и волонтёры (${users.length})</h3>
      </div>
      <form id="admin-user-create-form" class="admin-inline-edit" style="border-top:0;padding-top:0">
        <label class="field"><span>Имя и фамилия</span><input class="input" name="full_name" placeholder="Новый участник" required></label>
        <label class="field"><span>Email</span><input class="input" name="email" type="email" placeholder="user@savefood.kg" required></label>
        <label class="field"><span>Пароль</span><input class="input" name="password" type="password" minlength="8" placeholder="Мин. 8 симв." required></label>
        <label class="field"><span>Роль</span><select class="input" name="role">${Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <button type="submit" class="button">Создать пользователя</button>
      </form>
      <div class="admin-toolbar">
        <div class="admin-search-wrap">
          <input class="input" id="admin-user-search" type="search" value="${esc(search)}" placeholder="Быстрый поиск по имени, email или телефону…" aria-label="Поиск пользователей">
        </div>
        <select class="input" id="admin-user-role" aria-label="Фильтр по роли" style="width:auto;min-width:170px">
          <option value="all" ${role === 'all' ? 'selected' : ''}>Все роли</option>
          ${Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}" ${role === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
    </section>

    <div class="admin-cards-grid" data-testid="admin-users-list">
      ${renderUsersCards(currentUserId)}
    </div>
  `;
}

function renderRewardsTab() {
  const f = adminState.rewardForm;
  return `
    <div class="admin-grid-2">
      <section class="card">
        <h3>${f.id ? `Редактировать награду #${f.id}` : 'Новая награда партнёра'}</h3>
        <p class="caption muted">Активные награды сразу отображаются в магазине бонусов у всех доноров.</p>
        <form id="admin-reward-form" class="column">
          <div class="form-grid">
            <label class="field">
              <span>Партнёр / спонсор</span>
              <input class="input" name="sponsor_name" value="${esc(f.sponsor_name)}" placeholder="Например: Sierra Coffee" required>
            </label>
            <label class="field">
              <span>Цена в баллах</span>
              <input class="input" name="points_cost" type="number" min="1" step="1" value="${esc(f.points_cost)}" required>
            </label>
          </div>
          <label class="field">
            <span>Название награды</span>
            <input class="input" name="title" value="${esc(f.title)}" placeholder="Например: Скидка 300 сом на эко-товары" required>
          </label>
          <label class="field">
            <span>Описание</span>
            <input class="input" name="description" value="${esc(f.description)}" placeholder="Условия получения и действия купона">
          </label>
          <div class="form-grid">
            <label class="field">
              <span>Остаток (пусто = безлимит)</span>
              <input class="input" name="stock_quantity" type="number" min="0" step="1" value="${esc(f.stock_quantity ?? '')}" placeholder="Безлимит">
            </label>
            <label class="admin-check-row" style="align-self:end">
              <input type="checkbox" name="is_active" ${f.is_active ? 'checked' : ''}>
              <span>Награда активна</span>
            </label>
          </div>
          <div class="row gap8">
            <button type="submit" class="button">${f.id ? 'Сохранить награду' : 'Добавить награду'}</button>
            ${f.id ? button('Отмена', 'admin-reward-reset', 'ghost') : ''}
          </div>
        </form>
      </section>

      <section class="card">
        <h3>Сводка каталога</h3>
        <div class="kpi-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="kpi-card">
            <span class="kpi-label">Всего наград</span>
            <strong class="kpi-value">${adminState.rewards.length}</strong>
          </div>
          <div class="kpi-card kpi-card--amber">
            <span class="kpi-label">Активных</span>
            <strong class="kpi-value">${adminState.rewards.filter(r => r.is_active).length}</strong>
          </div>
        </div>
        <p class="caption muted">Совет: вы можете временно скрыть сезонную награду кнопкой «Скрыть» без удаления истории выданных купонов.</p>
      </section>
    </div>

    <div class="admin-cards-grid" data-testid="admin-rewards-list">
      ${adminState.rewards.map(r => `<article class="card" data-admin-reward-id="${r.id}">
        <div class="row between wrap gap8">
          <span class="partner-strip partner-${r.sponsor_name === 'Sierra Coffee' ? 'coffee' : r.sponsor_name === 'Технодом' ? 'tech' : 'eco'}" style="padding:6px 12px;font-size:12px">${esc(r.sponsor_name)}</span>
          ${badge(r.is_active ? 'Активна' : 'Скрыта', r.is_active ? '' : 'red', r.is_active ? 'check' : 'x')}
        </div>
        <h3>${esc(r.title)}</h3>
        <p class="caption muted">${esc(r.description || 'Описание не указано')}</p>
        <div class="row wrap gap8">
          ${badge(`${r.points_cost} баллов`, '', 'gift')}
          ${badge(r.stock_quantity === null || r.stock_quantity === undefined ? 'Безлимит' : `Остаток: ${r.stock_quantity}`, 'neutral', 'package')}
          ${badge(`Обменов: ${r.redemptions_count ?? 0}`, 'blue', 'ticket')}
        </div>
        <div class="admin-action-row">
          ${button('Редактировать', `admin-reward-edit:${r.id}`, 'secondary', 'settings')}
          ${button(r.is_active ? 'Скрыть' : 'Активировать', `admin-reward-toggle:${r.id}`, 'ghost')}
          ${button('Удалить', `admin-reward-delete:${r.id}`, 'danger', 'x')}
        </div>
      </article>`).join('') || '<div class="card empty"><p>Каталог наград пуст.</p></div>'}
    </div>
  `;
}

export function renderAdminScreen(me) {
  const counts = {
    overview: '',
    requests: adminState.requests.length,
    dropoff: adminState.dropoffPoints.length,
    team: adminState.users.length,
    rewards: adminState.rewards.length,
  };
  const currentTabMeta = ADMIN_TABS.find(([k]) => k === adminState.tab) || ADMIN_TABS[0];

  let tabBody = '';
  if (adminState.tab === 'overview') tabBody = renderOverviewTab();
  else if (adminState.tab === 'requests') tabBody = renderRequestsTab();
  else if (adminState.tab === 'dropoff') tabBody = renderDropoffTab();
  else if (adminState.tab === 'team') tabBody = renderTeamTab(me?.id);
  else if (adminState.tab === 'rewards') tabBody = renderRewardsTab();

  return `<div class="admin-shell">
    <aside class="admin-sidebar" aria-label="Навигация администратора">
      <div class="admin-brand">
        ${BrandLogo({ variant: 'light' })}
        <span class="admin-eyebrow">${icon('shield-check', 'small')}<span>Command Center</span></span>
      </div>
      <nav class="admin-nav">
        ${ADMIN_TABS.map(([key, ic, label]) => `<button type="button" class="admin-nav-btn ${adminState.tab === key ? 'active' : ''}" data-action="admin-tab:${key}" data-testid="admin-tab-${key}" ${adminState.tab === key ? 'aria-current="page"' : ''}>
          ${icon(ic)}
          <span>${esc(label)}</span>
          ${counts[key] !== '' ? `<span class="admin-nav-count">${counts[key]}</span>` : ''}
        </button>`).join('')}
      </nav>
      <div class="admin-sidebar-footer">
        <div class="admin-operator">
          <strong>${esc(me?.full_name || 'Администратор')}</strong>
          <span>${esc(me?.email || '')}</span>
        </div>
        <a class="admin-backup-link" href="/admin/" target="_blank" rel="noopener">${icon('settings', 'small')}<span>Django Admin (резерв) ↗</span></a>
        <div class="admin-sidebar-actions">
          ${button('Профиль', 'profile', 'ghost', 'user')}
          ${button('Выйти', 'logout', 'ghost', 'log-out')}
        </div>
      </div>
    </aside>

    <div class="admin-mobile-bar">
      <div class="admin-mobile-head">
        ${BrandLogo({ variant: 'light' })}
        <div class="admin-mobile-actions">
          <a href="/admin/" target="_blank" rel="noopener" aria-label="Django Admin">Django ↗</a>
          <button type="button" class="button" data-action="profile" aria-label="Профиль">${icon('user', 'small')}</button>
          <button type="button" class="button" data-action="logout" aria-label="Выйти">${icon('log-out', 'small')}</button>
        </div>
      </div>
      <nav class="admin-mobile-tabs" aria-label="Вкладки Command Center">
        ${ADMIN_TABS.map(([key, ic, label]) => `<button type="button" class="admin-mobile-tab ${adminState.tab === key ? 'active' : ''}" data-action="admin-tab:${key}" data-testid="admin-mobile-tab-${key}">
          ${icon(ic, 'small')}
          <span>${esc(label)}</span>
        </button>`).join('')}
      </nav>
    </div>

    <div class="admin-workspace">
      <header class="admin-topbar">
        <div>
          <h1>${esc(currentTabMeta[2])}</h1>
          <p class="caption muted">SaveFood Command Center · Бишкек</p>
        </div>
        <div class="admin-topbar-actions">
          ${button('Обновить', 'admin-refresh', 'secondary', 'loader-circle')}
        </div>
      </header>
      <div class="admin-scroll scroll">
        ${tabBody}
      </div>
    </div>
  </div>`;
}

export function mountAdminMap(L, makeMap) {
  const el = document.querySelector('#admin-dropoff-map');
  if (!el || adminState.tab !== 'dropoff') return;

  const lat = Number(adminState.dropoffForm.latitude) || 42.8746;
  const lng = Number(adminState.dropoffForm.longitude) || 74.5698;
  const map = makeMap('admin-dropoff-map', [lat, lng], 12);

  adminState.dropoffPoints.forEach(p => {
    const kind = p.type === 'EDIBLE' ? 'POINT' : 'RECYCLING';
    const marker = pin(L, [Number(p.latitude), Number(p.longitude)], kind).addTo(map);
    marker.bindTooltip(`${esc(p.name)} (${FACILITY_LABELS[p.facility_kind] || p.type})`);
    marker.on('click', () => {
      adminState.dropoffForm = {
        id: p.id,
        name: p.name || '',
        facility_kind: p.facility_kind || (p.type === 'EDIBLE' ? 'shelter' : 'farm'),
        address: p.address || '',
        latitude: String(p.latitude),
        longitude: String(p.longitude),
        daily_limit_kg: p.daily_limit_kg ?? '',
        contact_phone: p.contact_phone || '',
        working_hours: p.working_hours || '',
        is_active: Boolean(p.is_active),
      };
      const form = document.querySelector('#admin-dropoff-form');
      if (form) {
        form.querySelector('[name="latitude"]').value = adminState.dropoffForm.latitude;
        form.querySelector('[name="longitude"]').value = adminState.dropoffForm.longitude;
      }
    });
  });

  const pickMarker = L.circleMarker([lat, lng], {
    radius: 10,
    color: '#0F1F17',
    weight: 3,
    fillColor: '#16A34A',
    fillOpacity: 0.9,
  }).addTo(map).bindTooltip('Выбранные координаты');

  map.on('click', e => {
    const newLat = e.latlng.lat.toFixed(6);
    const newLng = e.latlng.lng.toFixed(6);
    adminState.dropoffForm.latitude = newLat;
    adminState.dropoffForm.longitude = newLng;
    pickMarker.setLatLng(e.latlng);
    const latInput = document.querySelector('#admin-dropoff-form [name="latitude"]');
    const lngInput = document.querySelector('#admin-dropoff-form [name="longitude"]');
    if (latInput) latInput.value = newLat;
    if (lngInput) lngInput.value = newLng;
  });
}

export async function handleAdminAction(actionValue, { work, render, setMessage }) {
  if (!actionValue.startsWith('admin-')) return false;
  const parts = actionValue.split(':');
  const cmd = parts[0];

  if (cmd === 'admin-tab') {
    adminState.tab = parts[1] || 'overview';
    render();
    return true;
  }
  if (cmd === 'admin-req-cat-filter') {
    adminState.reqFilter.category = parts[1] || 'all';
    render();
    return true;
  }
  if (cmd === 'admin-dropoff-reset') {
    adminState.dropoffForm = emptyDropoffForm();
    render();
    return true;
  }
  if (cmd === 'admin-dropoff-edit') {
    const p = adminState.dropoffPoints.find(item => item.id === Number(parts[1]));
    if (p) {
      adminState.dropoffForm = {
        id: p.id,
        name: p.name || '',
        facility_kind: p.facility_kind || (p.type === 'EDIBLE' ? 'shelter' : 'farm'),
        address: p.address || '',
        latitude: String(p.latitude),
        longitude: String(p.longitude),
        daily_limit_kg: p.daily_limit_kg ?? '',
        contact_phone: p.contact_phone || '',
        working_hours: p.working_hours || '',
        is_active: Boolean(p.is_active),
      };
      render();
    }
    return true;
  }
  if (cmd === 'admin-reward-reset') {
    adminState.rewardForm = emptyRewardForm();
    render();
    return true;
  }
  if (cmd === 'admin-reward-edit') {
    const r = adminState.rewards.find(item => item.id === Number(parts[1]));
    if (r) {
      adminState.rewardForm = {
        id: r.id,
        sponsor_name: r.sponsor_name || '',
        title: r.title || '',
        description: r.description || '',
        points_cost: String(r.points_cost ?? 100),
        stock_quantity: r.stock_quantity ?? '',
        is_active: Boolean(r.is_active),
      };
      render();
    }
    return true;
  }
  if (cmd === 'admin-user-points-toggle') {
    const uid = Number(parts[1]);
    adminState.pointsOpenUserId = adminState.pointsOpenUserId === uid ? null : uid;
    render();
    return true;
  }

  await work(async () => {
    if (cmd === 'admin-refresh') {
      await loadAdminData();
      setMessage('Данные Command Center обновлены.');
    } else if (cmd === 'admin-req-setcat') {
      const [, id, cat] = parts;
      await api(`admin-console/requests/${id}/`, { method: 'PATCH', body: { final_category: cat } });
      await loadAdminData();
      setMessage(cat === 'RECYCLING' ? `Заявка #${id} переведена в переработку.` : `Заявка #${id} подтверждена как съедобная.`);
    } else if (cmd === 'admin-req-cancel') {
      const id = parts[1];
      await api(`admin-console/requests/${id}/`, { method: 'PATCH', body: { status: 'CANCELLED' } });
      await loadAdminData();
      setMessage(`Заявка #${id} отменена.`);
    } else if (cmd === 'admin-req-delete') {
      const id = parts[1];
      await api(`admin-console/requests/${id}/`, { method: 'DELETE' });
      await loadAdminData();
      setMessage(`Заявка #${id} удалена.`);
    } else if (cmd === 'admin-dropoff-toggle') {
      const id = Number(parts[1]);
      const p = adminState.dropoffPoints.find(item => item.id === id);
      if (p) {
        await api(`admin-console/dropoff-points/${id}/`, { method: 'PATCH', body: { is_active: !p.is_active } });
        await loadAdminData();
        setMessage(`Статус точки «${p.name}» обновлён.`);
      }
    } else if (cmd === 'admin-dropoff-delete') {
      const id = Number(parts[1]);
      await api(`admin-console/dropoff-points/${id}/`, { method: 'DELETE' });
      if (adminState.dropoffForm.id === id) adminState.dropoffForm = emptyDropoffForm();
      await loadAdminData();
      setMessage('Точка приёма удалена.');
    } else if (cmd === 'admin-org-verify') {
      const id = Number(parts[1]);
      const org = adminState.organizations.find(o => o.id === id);
      if (org) {
        await api(`admin-console/organizations/${id}/`, { method: 'PATCH', body: { is_verified: !org.is_verified } });
        await loadAdminData();
        setMessage(`Верификация организации «${org.name}» обновлена.`);
      }
    } else if (cmd === 'admin-org-manager') {
      const id = Number(parts[1]);
      const sel = document.querySelector(`[data-org-manager-select="${id}"]`);
      const managerId = sel?.value ? Number(sel.value) : null;
      await api(`admin-console/organizations/${id}/`, { method: 'PATCH', body: { manager: managerId } });
      await loadAdminData();
      setMessage('Менеджер организации обновлён.');
    } else if (cmd === 'admin-user-role') {
      const id = Number(parts[1]);
      const sel = document.querySelector(`[data-user-role-select="${id}"]`);
      if (sel) {
        await api(`admin-console/users/${id}/`, { method: 'PATCH', body: { role: sel.value } });
        await loadAdminData();
        setMessage('Роль пользователя обновлена.');
      }
    } else if (cmd === 'admin-user-verify') {
      const id = Number(parts[1]);
      const u = adminState.users.find(item => item.id === id);
      if (u) {
        await api(`admin-console/users/${id}/`, { method: 'PATCH', body: { is_verified: !u.is_verified } });
        await loadAdminData();
        setMessage(`Верификация для ${u.email} обновлена.`);
      }
    } else if (cmd === 'admin-user-active') {
      const id = Number(parts[1]);
      const u = adminState.users.find(item => item.id === id);
      if (u) {
        await api(`admin-console/users/${id}/`, { method: 'PATCH', body: { is_active: !u.is_active } });
        await loadAdminData();
        setMessage(u.is_active ? `Пользователь ${u.email} заблокирован.` : `Пользователь ${u.email} разблокирован.`);
      }
    } else if (cmd === 'admin-reward-toggle') {
      const id = Number(parts[1]);
      const r = adminState.rewards.find(item => item.id === id);
      if (r) {
        await api(`admin-console/rewards/${id}/`, { method: 'PATCH', body: { is_active: !r.is_active } });
        await loadAdminData();
        setMessage(`Награда «${r.title}» ${r.is_active ? 'скрыта' : 'активирована'}.`);
      }
    } else if (cmd === 'admin-reward-delete') {
      const id = Number(parts[1]);
      await api(`admin-console/rewards/${id}/`, { method: 'DELETE' });
      if (adminState.rewardForm.id === id) adminState.rewardForm = emptyRewardForm();
      await loadAdminData();
      setMessage('Награда удалена.');
    }
  });
  return true;
}

export function handleAdminInput(e) {
  if (e.target.id === 'admin-req-search') {
    adminState.reqFilter.search = e.target.value;
    const list = document.querySelector('[data-testid="admin-requests-list"]');
    if (list) list.innerHTML = renderRequestsCards();
    const count = document.querySelector('#admin-req-count');
    if (count) count.textContent = `Найдено заявок: ${filteredRequests().length} из ${adminState.requests.length}`;
    return true;
  }
  if (e.target.id === 'admin-user-search') {
    adminState.userFilter.search = e.target.value;
    const list = document.querySelector('[data-testid="admin-users-list"]');
    if (list) list.innerHTML = renderUsersCards(activeAdminUserId);
    const heading = document.querySelector('#admin-users-heading');
    if (heading) heading.textContent = `Пользователи и волонтёры (${filteredUsers().length})`;
    return true;
  }
  if (e.target.closest('#admin-dropoff-form') && e.target.name in adminState.dropoffForm) {
    adminState.dropoffForm[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    return true;
  }
  if (e.target.closest('#admin-reward-form') && e.target.name in adminState.rewardForm) {
    adminState.rewardForm[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    return true;
  }
  return false;
}

export function handleAdminChange(e) {
  if (e.target.id === 'admin-req-status') {
    adminState.reqFilter.status = e.target.value;
    const list = document.querySelector('[data-testid="admin-requests-list"]');
    if (list) list.innerHTML = renderRequestsCards();
    const count = document.querySelector('#admin-req-count');
    if (count) count.textContent = `Найдено заявок: ${filteredRequests().length} из ${adminState.requests.length}`;
    return true;
  }
  if (e.target.id === 'admin-user-role') {
    adminState.userFilter.role = e.target.value;
    const list = document.querySelector('[data-testid="admin-users-list"]');
    if (list) list.innerHTML = renderUsersCards(activeAdminUserId);
    const heading = document.querySelector('#admin-users-heading');
    if (heading) heading.textContent = `Пользователи и волонтёры (${filteredUsers().length})`;
    return true;
  }
  if (e.target.closest('#admin-dropoff-form') && e.target.name in adminState.dropoffForm) {
    adminState.dropoffForm[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    return true;
  }
  if (e.target.closest('#admin-reward-form') && e.target.name in adminState.rewardForm) {
    adminState.rewardForm[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    return true;
  }
  return false;
}

export function handleAdminSubmit(e, { work, setMessage }) {
  const form = e.target;
  const fd = new FormData(form);

  if (form.id === 'admin-dropoff-form') {
    const payload = {
      name: String(fd.get('name') || '').trim(),
      facility_kind: String(fd.get('facility_kind') || 'shelter'),
      address: String(fd.get('address') || '').trim(),
      latitude: String(fd.get('latitude') || '').trim(),
      longitude: String(fd.get('longitude') || '').trim(),
      daily_limit_kg: String(fd.get('daily_limit_kg') || '').trim() || null,
      contact_phone: String(fd.get('contact_phone') || '').trim(),
      working_hours: String(fd.get('working_hours') || '').trim(),
      is_active: fd.has('is_active'),
    };
    const editId = adminState.dropoffForm.id;
    work(async () => {
      await api(editId ? `admin-console/dropoff-points/${editId}/` : 'admin-console/dropoff-points/', {
        method: editId ? 'PATCH' : 'POST',
        body: payload,
      });
      adminState.dropoffForm = emptyDropoffForm();
      await loadAdminData();
      setMessage(editId ? 'Точка приёма обновлена.' : 'Точка приёма добавлена на карту.');
    });
    return true;
  }

  if (form.id === 'admin-org-form') {
    const managerVal = String(fd.get('manager') || '').trim();
    const payload = {
      name: String(fd.get('name') || '').trim(),
      contact_phone: String(fd.get('contact_phone') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      manager: managerVal ? Number(managerVal) : null,
      is_verified: fd.has('is_verified'),
    };
    work(async () => {
      await api('admin-console/organizations/', { method: 'POST', body: payload });
      await loadAdminData();
      setMessage(`Организация «${payload.name}» создана.`);
    });
    return true;
  }

  if (form.id === 'admin-user-create-form') {
    const payload = {
      full_name: String(fd.get('full_name') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      password: String(fd.get('password') || ''),
      role: String(fd.get('role') || 'donor'),
    };
    work(async () => {
      await api('admin-console/users/', { method: 'POST', body: payload });
      await loadAdminData();
      setMessage(`Пользователь ${payload.email} создан.`);
    });
    return true;
  }

  if (form.id === 'admin-reward-form') {
    const stockRaw = String(fd.get('stock_quantity') || '').trim();
    const payload = {
      sponsor_name: String(fd.get('sponsor_name') || '').trim(),
      title: String(fd.get('title') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      points_cost: Number(fd.get('points_cost')),
      stock_quantity: stockRaw === '' ? null : Number(stockRaw),
      is_active: fd.has('is_active'),
    };
    const editId = adminState.rewardForm.id;
    work(async () => {
      await api(editId ? `admin-console/rewards/${editId}/` : 'admin-console/rewards/', {
        method: editId ? 'PATCH' : 'POST',
        body: payload,
      });
      adminState.rewardForm = emptyRewardForm();
      await loadAdminData();
      setMessage(editId ? 'Награда обновлена.' : 'Награда добавлена в магазин бонусов.');
    });
    return true;
  }

  if (form.dataset.adminReqForm) {
    const reqId = form.dataset.adminReqForm;
    const payload = {
      weight_kg: String(fd.get('weight_kg') || '').trim(),
      status: String(fd.get('status') || '').trim(),
    };
    work(async () => {
      await api(`admin-console/requests/${reqId}/`, { method: 'PATCH', body: payload });
      await loadAdminData();
      setMessage(`Заявка #${reqId} обновлена.`);
    });
    return true;
  }

  if (form.dataset.adminPointsForm) {
    const uid = form.dataset.adminPointsForm;
    const payload = {
      points_delta: Number(fd.get('points_delta')),
      points_reason: String(fd.get('points_reason') || '').trim(),
    };
    work(async () => {
      await api(`admin-console/users/${uid}/`, { method: 'PATCH', body: payload });
      await loadAdminData();
      setMessage('Баланс баллов скорректирован и записан в аудит.');
    });
    return true;
  }

  return false;
}
