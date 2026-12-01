import React, { useEffect, useRef, useState } from 'react';
import { getLocation } from './navigation.js';
import { Link, useLocation } from './Navigation.jsx';
import { t } from './i18n.js';
import { Icon } from './Icon.jsx';
import { api } from './api.js';

export const fullUserName = (user) =>
  [user.lastName, user.firstName, user.middleName].filter(Boolean).join(' ');

export function HeaderUserAvatar({ user }) {
  const isPublic = user.role === 'CLIENT' && user.status === 'ACTIVE';
  const [src, setSrc] = useState(
    user.avatarFileId && isPublic ? `/api/files/${user.avatarFileId}` : null,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);

    if (!user.avatarFileId) {
      setSrc(null);

      return undefined;
    }

    if (isPublic) {
      setSrc(`/api/files/${user.avatarFileId}`);

      return undefined;
    }

    let active = true;
    let objectUrl = null;

    api(`/files/${user.avatarFileId}`, { responseType: 'blob' })
      .then((blob) => {
        if (!active) {
          return;
        }

        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) {
          setSrc(null);
        }
      });

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [user.avatarFileId, isPublic]);

  return (
    <span className="header-user-avatar" aria-hidden="true">
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <>
          {user.firstName.slice(0, 1)}
          {user.lastName.slice(0, 1)}
        </>
      )}
    </span>
  );
}

const publicItems = () => [
  ['/projects', t('Каталог проектов'), 'folder'],
  ['/freelancers', t('Исполнители'), 'user'],
];

function workspaceItems(user) {
  return user?.role === 'ADMIN'
    ? [
        ['/me/profile', t('Профиль'), 'user'],
        ['/admin/users', t('Пользователи'), 'user'],
        ['/admin/users/new', t('Создать пользователя'), 'plus'],
        ['/admin/complaints', t('Жалобы'), 'exclamation-circle'],
        ['/admin/audit', t('Журнал аудита'), 'document-text'],
        null,
        ['/', t('Аккаунт'), 'cog-6-tooth'],
      ]
    : [
        ['/me/profile', t('Профиль'), 'user'],
        ['/me/projects', t('Проекты'), 'folder'],
        ['/me/proposals', t('Отклики'), 'document-text'],
        ['/me/invitations', t('Приглашения'), 'paper-clip'],
        ['/me/orders', t('Заказы'), 'archive-box'],
        ['/me/reviews', t('Отзывы'), 'star'],
        ['/me/complaints', t('Жалобы'), 'exclamation-circle'],
        ['/me/warnings', t('Предупреждения'), 'information-circle'],
        ['/me/notifications', t('Уведомления'), 'bell'],
        null,
        ['/', t('Аккаунт'), 'cog-6-tooth'],
      ];
}

function current(url) {
  const path = getLocation().pathname;

  if (url === '/projects') {
    return path === url || (/^\/projects\/[^/]+\/?$/.test(path) && path !== '/projects/new');
  }

  if (url === '/me/projects') {
    return path === url || path === '/projects/new' || /^\/projects\/[^/]+\/edit\/?$/.test(path);
  }

  if (url === '/me/orders') {
    return path === url || path.startsWith('/orders/');
  }

  if (url === '/admin/users') {
    return path === url || /^\/admin\/users\/(?!new\/?$)/.test(path);
  }

  return path === url || (url !== '/' && path.startsWith(`${url}/`));
}

function NavLink({ item, icon = false, scrollTop = false }) {
  const [url, label, glyph] = item;

  return (
    <Link
      href={url}
      aria-current={current(url) ? 'page' : undefined}
      onClick={
        scrollTop ? () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }) : undefined
      }
    >
      {icon && <Icon name={glyph} />}
      <span>{label}</span>
    </Link>
  );
}

export function SiteNavigation() {
  return (
    <nav className="profile-nav" aria-label={t('Навигация')}>
      {publicItems().map((item) => (
        <NavLink key={item[0]} item={item} />
      ))}
    </nav>
  );
}

export function WorkspaceNavigation({ user }) {
  return (
    <aside className="workspace-sidebar">
      <nav aria-label={t('Личный кабинет')}>
        {workspaceItems(user).map((item, index) =>
          item ? (
            <NavLink key={item[0]} item={item} icon scrollTop />
          ) : (
            <hr key={`divider-${index}`} className="workspace-nav-divider" />
          ),
        )}
      </nav>
    </aside>
  );
}

export function MobileNavigation({ user }) {
  const { pathname, search } = useLocation();
  const menu = useRef(null);

  useEffect(() => {
    if (menu.current) {
      menu.current.open = false;
    }
  }, [pathname, search, user?.id]);
  useEffect(() => {
    const close = (event) => {
      if (
        event.type === 'keydown' ? event.key === 'Escape' : !menu.current?.contains(event.target)
      ) {
        if (menu.current?.open) {
          menu.current.open = false;

          if (event.type === 'keydown') {
            menu.current.querySelector('summary')?.focus();
          }
        }
      }
    };

    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);

    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <details className="mobile-navigation" ref={menu}>
      <summary className="icon-button" aria-label={t('Открыть меню')}>
        <Icon name="bars-3" />
      </summary>
      <nav className="mobile-menu" aria-label={t('Мобильная навигация')}>
        {user && (
          <>
            <Link
              className="mobile-menu-profile"
              href="/me/profile"
              aria-current={current('/me/profile') ? 'page' : undefined}
              onClick={() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })}
            >
              <HeaderUserAvatar user={user} />
              <span className="mobile-menu-profile-name">{fullUserName(user)}</span>
            </Link>
            <hr className="workspace-nav-divider" />
          </>
        )}
        {[
          ...publicItems(),
          null,
          ...(user
            ? workspaceItems(user).filter((item) => !item || item[0] !== '/me/profile')
            : [['/', t('Войти'), 'user']]),
        ].map((item, index) =>
          item ? (
            <NavLink key={item[0]} item={item} icon scrollTop />
          ) : (
            <hr key={`divider-${index}`} className="workspace-nav-divider" />
          ),
        )}
      </nav>
    </details>
  );
}
