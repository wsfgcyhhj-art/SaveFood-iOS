import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import type { IconName } from '../../types';
import { USER_ROLE } from '../../types';
import { Button } from './Button';
import { Icon } from './Icon';

interface NavTabItem {
  route: string;
  icon: IconName;
  label: string;
}

const DONOR_ITEMS: NavTabItem[] = [
  { route: 'home', icon: 'house', label: 'Главная' },
  { route: 'create', icon: 'plus', label: 'Отдать' },
  { route: 'tracker', icon: 'clipboard-list', label: 'Мои заявки' },
  { route: 'rewards', icon: 'gift', label: 'Бонусы' },
];

const VOLUNTEER_ITEMS: NavTabItem[] = [
  { route: 'map', icon: 'map', label: 'Карта' },
  { route: 'delivery', icon: 'route', label: 'Мои доставки' },
  { route: 'profile', icon: 'user', label: 'Профиль' },
];

export function TabBar({ active }: { active: string }) {
  const { user } = useAuth();
  const { go } = useRouter();
  const role = user?.role ?? USER_ROLE.DONOR;

  if (role === USER_ROLE.BUSINESS || role === USER_ROLE.FARMER) {
    return (
      <nav className="tabbar" aria-label="Основная навигация">
        <Button variant="ghost" icon="wheat" onClick={() => go(role)}>
          {role === USER_ROLE.BUSINESS ? 'B2B-кабинет' : 'Кабинет фермера'}
        </Button>
        <Button variant="ghost" icon="map" onClick={() => go('map')}>
          Карта
        </Button>
        <Button variant="ghost" icon="user" onClick={() => go('profile')}>
          Профиль
        </Button>
      </nav>
    );
  }

  if (role === USER_ROLE.MANAGER) {
    return (
      <nav className="tabbar" aria-label="Основная навигация">
        <Button variant="ghost" icon="users" onClick={() => go('manager')}>
          Команда
        </Button>
        <Button variant="ghost" icon="user" onClick={() => go('profile')}>
          Профиль
        </Button>
      </nav>
    );
  }

  if (role === USER_ROLE.ADMIN) {
    return (
      <nav className="tabbar" aria-label="Основная навигация">
        <Button variant="ghost" icon="shield-check" onClick={() => go('admin')}>
          Администрирование
        </Button>
        <Button variant="ghost" icon="user" onClick={() => go('profile')}>
          Профиль
        </Button>
      </nav>
    );
  }

  const items = role === USER_ROLE.VOLUNTEER ? VOLUNTEER_ITEMS : DONOR_ITEMS;
  return (
    <nav className="tabbar" data-component={`TabBar/${role}/${active}`} aria-label="Основная навигация">
      {items.map(item => {
        const isCurrent = item.route === active;
        return (
          <button
            key={item.route}
            type="button"
            className={`nav-item ${isCurrent ? 'active' : ''}`}
            aria-current={isCurrent ? 'page' : undefined}
            onClick={() => go(item.route)}
          >
            <span className="nav-icon">
              <Icon name={item.icon} />
            </span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
