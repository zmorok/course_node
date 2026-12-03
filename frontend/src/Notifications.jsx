import { getLocation } from './navigation.js';
import { Link, useLocation } from './Navigation.jsx';
import { uiMessage, t, locale, notificationHeading, notificationDetail } from './i18n.js';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRemote, RemoteState, ErrorMessage, Pages, listPage } from './Ui.jsx';
import { Icon } from './Icon.jsx';

export function RealtimeToasts() {
  const { pathname } = useLocation();
  const [items, setItems] = useState([]);

  useEffect(() => {
    const timers = new Map();

    const remove = (id) => {
      const timer = timers.get(id);

      if (timer) {
        clearTimeout(timer);
        timers.delete(id);
      }

      setItems((current) => current.filter((item) => item.id !== id));
    };

    const handleRealtime = (event) => {
      const detail = event.detail;

      if (!detail || detail.event !== 'notification.created') {
        return;
      }

      if (getLocation().pathname === '/me/notifications') {
        return;
      }

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry = {
        id,
        type: detail.type,
        outcome: detail.outcome,
        message: detail.message,
        href: detail.href ?? '/me/notifications',
      };

      setItems((current) => [entry, ...current].slice(0, 3));
      timers.set(
        id,
        setTimeout(() => remove(id), 6000),
      );
    };

    window.addEventListener('workify:realtime', handleRealtime);

    return () => {
      window.removeEventListener('workify:realtime', handleRealtime);

      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
    };
  }, []);

  if (!items.length || pathname === '/me/notifications') {
    return null;
  }

  return (
    <div className="toast-stack" aria-live="polite" aria-label={t('Новые уведомления')}>
      {items.map((item) => {
        const heading = notificationHeading(item);
        const detail = notificationDetail(item);

        return (
          <div className="toast-card" key={item.id} role="status">
            <div className="toast-body">
              <strong className="toast-title">{heading}</strong>
              {detail && <p className="toast-message">{detail}</p>}
              {item.href && (
                <Link
                  className="text-link toast-link"
                  href={item.href}
                  onClick={() =>
                    setItems((current) => current.filter((entry) => entry.id !== item.id))
                  }
                >
                  {notificationActionLabel(item)}
                </Link>
              )}
            </div>
            <button
              type="button"
              className="icon-button toast-close"
              aria-label={t('Закрыть уведомление')}
              onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
            >
              <Icon name="x-mark" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function NotificationLink({ current }) {
  const [count, setCount] = useState(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }

      api('/me/notifications/unread')
        .then((data) => {
          if (active) {
            setCount(data.unreadCount);
          }
        })
        .catch(() => {});
    };

    refresh();

    const timer = setInterval(refresh, 60000);

    window.addEventListener('focus', refresh);
    window.addEventListener('workify:notifications', refresh);

    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('workify:notifications', refresh);
    };
  }, []);

  return (
    <Link
      className="icon-button notification-link"
      href="/me/notifications"
      aria-label={t('Уведомления')}
      title={t('Уведомления')}
      aria-current={current ? 'page' : undefined}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span className="notification-count" aria-label={t('Непрочитанных: {0}', [count])}>
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

function notificationContextLabel(kind) {
  if (kind === 'order') {
    return t('Заказ:');
  }

  if (kind === 'complaint') {
    return t('Жалоба:');
  }

  if (kind === 'project' || kind === 'proposal' || kind === 'invitation') {
    return t('Проект:');
  }

  return null;
}

function notificationActionLabel(item) {
  const kind = item.context?.kind;

  if (kind === 'warning' || item.href === '/me/warnings') {
    return t('Открыть предупреждения ↗');
  }

  if (kind === 'complaint' || item.href?.startsWith('/me/complaints/')) {
    return t('Открыть жалобу ↗');
  }

  if (kind === 'order' || item.href?.startsWith('/orders/')) {
    return t('Открыть заказ ↗');
  }

  if (kind === 'invitation' || item.href === '/me/invitations') {
    return t('Открыть приглашения ↗');
  }

  if (kind === 'proposal' || item.href === '/me/proposals') {
    return t('Открыть отклики ↗');
  }

  if (kind === 'project' || item.href?.startsWith('/projects/')) {
    return t('Открыть проект ↗');
  }

  return t('Открыть событие ↗');
}

function notificationDetailLabel(item) {
  if (item.type === 'ORDER_COMPLETED' || item.type === 'REVISION_REQUESTED') {
    return t('Комментарий:');
  }

  if (
    item.type === 'ORDER_CANCELLED' ||
    item.type === 'DEADLINE_REQUESTED' ||
    (item.type === 'DEADLINE_DECIDED' && item.outcome === 'DEADLINE_REJECTED')
  ) {
    return t('Причина:');
  }

  if (item.type === 'DEADLINE_DECIDED') {
    return t('Комментарий:');
  }

  return t('Сообщение:');
}

export function NotificationsPage() {
  const remote = useRemote(`/me/notifications${getLocation().search}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function mark(path) {
    setBusy(true);
    setError(null);

    let saved = false;

    try {
      await api(path, { method: 'POST', body: {} });
      saved = true;
      window.dispatchEvent(new Event('workify:notifications'));
      await remote.reload();
    } catch (problem) {
      setError(
        saved
          ? { message: uiMessage('Отметка сохранена. Обновите список, когда связь восстановится.') }
          : problem,
      );
    } finally {
      setBusy(false);
    }
  }

  function markReadOnOpen(item) {
    if (item.readAt) {
      return;
    }

    api(`/me/notifications/${item.id}/read`, { method: 'POST', body: {} })
      .then(() => {
        window.dispatchEvent(new Event('workify:notifications'));
      })
      .catch(() => {});
  }

  useEffect(() => {
    const timer = setInterval(() => {
      if (!busy && document.visibilityState === 'visible') {
        remote.reload().catch(() => {});
      }
    }, 60000);

    return () => clearInterval(timer);
  }, [busy]);

  const filter = new URLSearchParams(getLocation().search).get('read') ?? 'all';

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои уведомления')}</h1>
        </div>
      </div>
      <section className="profile-card">
        <div className="reviews-tabs-toolbar">
          <nav className="invitation-tabs" aria-label={t('Фильтр уведомлений')}>
            {[
              ['all', t('Все')],
              ['unread', t('Непрочитанные')],
              ['read', t('Прочитанные')],
            ].map(([id, label]) => (
              <Link
                key={id}
                className="text-link"
                href={`/me/notifications?read=${id}`}
                aria-current={filter === id ? 'page' : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          <button
            className="text-button"
            disabled={busy}
            onClick={() => remote.reload().catch(() => {})}
          >
            {t('Обновить')}
          </button>
        </div>
        <div className="notifications-meta-row">
          <p className="profile-help">
            {remote.data
              ? t('Непрочитанных: {0}', [remote.data.unreadCount])
              : t('Загружаем счетчик…')}
          </p>
          <button
            className="text-button"
            disabled={busy || !remote.data?.unreadCount}
            onClick={() => mark('/me/notifications/read-all')}
          >
            {t('Прочитать все')}
          </button>
        </div>
        <ErrorMessage error={error} />
      </section>
      <RemoteState remote={remote}>
        {remote.data && (
          <section className="profile-card">
            <p className="profile-help" role="status">
              {t('Всего: {0}', [remote.data.total])}
            </p>
            {!remote.data.total && (
              <div className="portfolio-empty">
                <h2>
                  {filter === 'unread' ? t('Все прочитано') : t('Здесь пока нет уведомлений')}
                </h2>
                <p>{t('Новые события появятся здесь автоматически.')}</p>
              </div>
            )}
            {remote.data.items.length > 0 && (
              <div className="audit-list">
                {remote.data.items.map((item) => {
                  const detail = notificationDetail(item);
                  const contextLabel = notificationContextLabel(item.context?.kind);
                  const directContextLink =
                    item.href && ['order', 'complaint', 'project'].includes(item.context?.kind);

                  return (
                    <details
                      className={`audit-item compact-entry-item context-item notification-item${!item.readAt ? ' notification-unread' : ''}`}
                      key={item.id}
                    >
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">{notificationHeading(item)}</span>
                          <span className="project-status audit-item-badge">
                            {item.readAt ? t('Прочитано') : t('Новое')}
                          </span>
                        </span>
                        <span className="audit-item-meta">
                          {item.context?.title && (
                            <span className="audit-item-actor">{item.context.title}</span>
                          )}
                          <span className="audit-item-date">
                            {new Date(item.createdAt).toLocaleString(locale())}
                          </span>
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          {contextLabel && item.context?.title && (
                            <div>
                              <dt>{contextLabel}</dt>
                              <dd>
                                {directContextLink ? (
                                  <Link
                                    className="text-link"
                                    href={item.href}
                                    onClick={() => markReadOnOpen(item)}
                                  >
                                    &quot;{item.context.title}&quot; ↗
                                  </Link>
                                ) : (
                                  <>&quot;{item.context.title}&quot;</>
                                )}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt>{t('Дата:')}</dt>
                            <dd>{new Date(item.createdAt).toLocaleString(locale())}</dd>
                          </div>
                          {detail && (
                            <div className="admin-user-meta-block">
                              <dt>{notificationDetailLabel(item)}</dt>
                              <dd className="public-description">{detail}</dd>
                            </div>
                          )}
                        </dl>
                        <div className="proposal-actions">
                          {item.href && (
                            <Link
                              className="text-link"
                              href={item.href}
                              onClick={() => markReadOnOpen(item)}
                            >
                              {notificationActionLabel(item)}
                            </Link>
                          )}
                          {!item.readAt && (
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => mark(`/me/notifications/${item.id}/read`)}
                            >
                              {t('Отметить прочитанным')}
                            </button>
                          )}
                        </div>
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
            <Pages data={remote.data} onPage={listPage} />
          </section>
        )}
      </RemoteState>
    </>
  );
}
