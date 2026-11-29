import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale, notificationTitle } from './i18n.js';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRemote, RemoteState, ErrorMessage, Pages, listPage } from './Ui.jsx';
import { Icon } from './Icon.jsx';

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

export function NotificationsPage() {
  const remote = useRemote(`/me/notifications${getLocation().search}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');

  async function mark(path) {
    setBusy(true);
    setError(null);
    setNotice('');

    let saved = false;

    try {
      await api(path, { method: 'POST', body: {} });
      saved = true;
      window.dispatchEvent(new Event('workify:notifications'));
      await remote.reload();
      setNotice(uiMessage('Отметка прочтения сохранена'));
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
              : t('Загружаем счётчик…')}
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
        {notice && (
          <p className="form-success" role="status">
            {t(notice)}
          </p>
        )}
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
                  {filter === 'unread' ? t('Всё прочитано') : t('Здесь пока нет уведомлений')}
                </h2>
                <p>{t('Новые события появятся здесь автоматически.')}</p>
              </div>
            )}
            {remote.data.items.length > 0 && (
              <div className="audit-list">
                {remote.data.items.map((item) => (
                  <details
                    className={`audit-item compact-entry-item notification-item${!item.readAt ? ' notification-unread' : ''}`}
                    key={item.id}
                  >
                    <summary className="audit-item-summary">
                      <span className="audit-item-main">
                        <span className="audit-item-title">{notificationTitle(item)}</span>
                        <span className="project-status audit-item-badge">
                          {item.readAt ? t('Прочитано') : t('Новое')}
                        </span>
                      </span>
                      <span className="audit-item-meta">
                        <span className="audit-item-date">
                          {new Date(item.createdAt).toLocaleString(locale())}
                        </span>
                        <Icon name="chevron-down" className="audit-item-chevron" />
                      </span>
                    </summary>
                    <div className="audit-item-body">
                      <p className="profile-help">
                        {new Date(item.createdAt).toLocaleString(locale())}
                      </p>
                      <div className="proposal-actions">
                        {item.href && (
                          <Link className="text-link" href={item.href}>
                            {t('Открыть событие →')}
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
                ))}
              </div>
            )}
            <Pages data={remote.data} onPage={listPage} />
          </section>
        )}
      </RemoteState>
    </>
  );
}
