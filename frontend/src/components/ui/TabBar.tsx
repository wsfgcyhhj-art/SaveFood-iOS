import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useRouter } from '../../context/RouterContext';
import type { IconName, UserRole } from '../../types';
import { USER_ROLE } from '../../types';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icon';

interface NavItem {
  route: string;
  icon: IconName;
  label: string;
}

const MAP: NavItem = { route: 'map', icon: 'map', label: 'Карта' };
const PROFILE: NavItem = { route: 'profile', icon: 'user', label: 'Профиль' };
const ROLE_ITEMS: Record<UserRole, NavItem[]> = {
  [USER_ROLE.DONOR]: [
    { route: 'home', icon: 'house', label: 'Главная' },
    { route: 'create', icon: 'plus', label: 'Отдать' },
    { route: 'tracker', icon: 'clipboard-list', label: 'Мои заявки' },
    { route: 'rewards', icon: 'gift', label: 'Бонусы' },
  ],
  [USER_ROLE.VOLUNTEER]: [MAP, { route: 'delivery', icon: 'route', label: 'Мои доставки' }, PROFILE],
  [USER_ROLE.BUSINESS]: [{ route: 'business', icon: 'wheat', label: 'B2B-кабинет' }, MAP, PROFILE],
  [USER_ROLE.FARMER]: [{ route: 'farmer', icon: 'wheat', label: 'Кабинет фермера' }, MAP, PROFILE],
  [USER_ROLE.MANAGER]: [{ route: 'manager', icon: 'users', label: 'Команда' }, PROFILE],
  [USER_ROLE.ADMIN]: [{ route: 'admin', icon: 'shield-check', label: 'Администрирование' }, PROFILE],
};
const PUBLIC_LINKS: NavItem[] = [
  { route: 'home', icon: 'house', label: 'Главная' },
  MAP,
];

const ACTIVE_ROUTE: Record<string, string> = {
  analyzing: 'create', verdict: 'create', list: 'map', inspection: 'delivery',
  request: 'tracker', qr: 'rewards', invite: 'manager', certificate: 'business',
};

function useRoleItems(role: UserRole | undefined) {
  const { config } = useConfig();
  return (role ? ROLE_ITEMS[role] : PUBLIC_LINKS)
    .filter(item => item.route !== 'rewards' || config?.rewards_shop_enabled !== false);
}

export function TabBar({ active }: { active: string }) {
  const { user } = useAuth();
  const { go } = useRouter();
  const role = user?.role ?? USER_ROLE.DONOR;
  const items = useRoleItems(role);

  return (
    <nav className="tabbar" data-component={`TabBar/${role}/${active}`} aria-label="Основная навигация">
      {items.map(item => (
        <button
          key={item.route}
          type="button"
          className={`nav-item ${item.route === active ? 'active' : ''}`}
          aria-current={item.route === active ? 'page' : undefined}
          onClick={() => go(item.route)}
        >
          <span className="nav-icon"><Icon name={item.icon} /></span>
          <span className="nav-label">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function TopNavBar() {
  const { user, logout } = useAuth();
  const { name, go } = useRouter();
  const items = useRoleItems(user?.role).filter(item => item.route !== 'profile');
  const active = ACTIVE_ROUTE[name] ?? name;
  const signOut = () => {
    logout();
    go('auth');
  };

  return (
    <header className="top-nav-shell">
      <div className="top-nav">
        <button type="button" className="top-nav-brand" aria-label="SaveFood — главная" onClick={() => go('home')}>
          <BrandLogo />
        </button>
        <nav className="top-nav-links" aria-label="Основная навигация">
          {items.map(item => (
            <button key={item.route} type="button" aria-current={item.route === active ? 'page' : undefined} onClick={() => go(item.route)}>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="top-nav-account">
          {user ? (
            <>
              <span className="top-nav-points">{user.points_balance.toLocaleString('ru-RU')} баллов</span>
              <button type="button" onClick={() => go('profile')} aria-label="Профиль" aria-current={name === 'profile' ? 'page' : undefined}>
                <Icon name="user" />
              </button>
              <button type="button" aria-label="Выйти" onClick={signOut}><Icon name="log-out" /></button>
            </>
          ) : name !== 'auth' && (
            <button type="button" onClick={() => go('auth')}>Войти</button>
          )}
        </div>
      </div>
    </header>
  );
}
