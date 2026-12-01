const ICONS = {};
const ICON_NAMES = ['leaf','heart','arrow-left','camera','sparkles','map-pin','house','plus','clipboard-list','gift','map','route','user','search','recycle','check','clock','users','shield-check','coffee','shopping-bag','monitor','x','chevron-right','menu','log-out','upload','download','smartphone','arrow-right','mail','phone','loader-circle','package','circle-check','navigation','wheat','truck','settings','lock-keyhole','ticket','check-check'];
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = (name,size='') => `<span class="icon ${size}" data-icon="${name}" aria-hidden="true">${ICONS[name]||''}</span>`;
const button = (label,action,kind='',ic='',extra='') => `<button type="button" class="button ${kind}" data-component="Button/${kind||'Primary'}" data-action="${action}" ${extra}>${ic?icon(ic):''}<span>${esc(label)}</span></button>`;
const badge = (label,kind='',ic='leaf') => `<div class="badge ${kind}" data-component="Badge/${kind||'Edible'}">${icon(ic)}<span>${esc(label)}</span></div>`;
const note = s => `<div class="note">${icon('shield-check','small')}<span>${esc(s)}</span></div>`;
const field = (label,value,name,type='text',placeholder='') => `<label class="field" data-component="Field/${type}"><span>${esc(label)}</span><input class="input" name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${type==='password'?'minlength="6"':''} required></label>`;
const BrandLogo = ({ variant = 'default' } = {}) => `<span class="brand-logo${variant === 'light' ? ' brand-logo--light' : ''}" data-component="BrandLogo"><img class="brand-mark" src="/favicon.svg" width="36" height="36" alt="" aria-hidden="true"><span>SaveFood</span></span>`;
function nav(active='home',role='donor') {
 const items=role==='volunteer'?[['map','map','Карта'],['delivery','route','Мои доставки'],['profile','user','Профиль']]:[['home','house','Главная'],['create','plus','Отдать'],['tracker','clipboard-list','Мои заявки'],['rewards','gift','Бонусы']];
 return `<nav class="tabbar" data-component="TabBar/${role}/${active}" aria-label="Основная навигация">${items.map(([route,ic,label])=>`<button type="button" class="nav-item ${route===active?'active':''}" data-action="${route}" ${route===active?'aria-current="page"':''}><span class="nav-icon">${icon(ic)}</span><span>${label}</span></button>`).join('')}</nav>`;
}
function header(title,sub='',back='home',right='') {
 return `<header class="screen-header">${back?`<button class="icon-button" data-action="${back}" aria-label="Назад">${icon('arrow-left')}</button>`:''}<div class="column gap4 header-title">${BrandLogo()}<h2>${title}</h2>${sub?`<p class="caption muted">${sub}</p>`:''}</div>${right}</header>`;
}

export { ICONS, ICON_NAMES, esc, icon, button, badge, note, field, BrandLogo, nav, header };
