import { navigate, getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { t, locale } from './i18n.js';
import { Icon } from './Icon.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { deleteUnusedFile } from './files.js';
import { useRealtimeRefresh } from './realtime.js';

export function ErrorMessage({ error, autoHideMs = 6000, dismissible = true, onDismiss }) {
  const [dismissed, setDismissed] = useState(null);
  const onDismissRef = useRef(onDismiss);

  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!error || autoHideMs <= 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setDismissed(error);
      onDismissRef.current?.();
    }, autoHideMs);

    return () => window.clearTimeout(timer);
  }, [error, autoHideMs]);

  if (!error || dismissed === error) {
    return null;
  }

  const details = [...new Set(error.details?.map((issue) => t(issue.message)) ?? [])];

  return (
    <div className="form-error" role="alert">
      <div className="form-error-body">
        <strong>{t(error.message)}</strong>
        {details.length > 0 && (
          <ul>
            {details.map((message) => (
              <li key={message}>{t(message)}</li>
            ))}
          </ul>
        )}
      </div>
      {dismissible && (
        <button
          type="button"
          className="icon-button form-error-close"
          aria-label={t('Закрыть уведомление')}
          onClick={() => {
            setDismissed(error);
            onDismissRef.current?.();
          }}
        >
          <Icon name="x-mark" />
        </button>
      )}
    </div>
  );
}

export function StatusBadge({ status, labels }) {
  return (
    <span className={`project-status status-${String(status).toLowerCase()}`}>
      {labels?.[status] ?? status}
    </span>
  );
}

export function CharCounter({ value, max }) {
  const count = String(value ?? '').length;
  return (
    <small className={`char-counter${count > max ? ' is-over' : ''}`}>
      {count} / {max}
    </small>
  );
}

export function AutoScrollList({ count, className, children }) {
  const listRef = useRef(null);
  const prevCountRef = useRef(count);

  useEffect(() => {
    if (count > prevCountRef.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }

    prevCountRef.current = count;
  }, [count]);

  return (
    <div ref={listRef} className={className}>
      {children}
    </div>
  );
}

export function usePendingUploads() {
  const idsRef = useRef(new Set());
  const actionsRef = useRef(null);

  if (!actionsRef.current) {
    actionsRef.current = {
      track(id) {
        if (id) {
          idsRef.current.add(id);
        }
      },
      remove(id) {
        if (id && idsRef.current.delete(id)) {
          deleteUnusedFile(id);
        }
      },
      commit() {
        idsRef.current.clear();
      },
      discard() {
        const ids = [...idsRef.current];

        idsRef.current.clear();

        for (const id of ids) {
          deleteUnusedFile(id);
        }
      },
    };
  }

  useEffect(() => () => actionsRef.current.discard(), []);

  return actionsRef.current;
}

export function Pagination({
  data,
  page = data.page,
  onPage,
  href,
  label = t('Страницы списка'),
  disabled = false,
}) {
  if (!data.total) {
    return null;
  }

  const pages = Math.ceil(data.total / data.pageSize);
  const renderPageLink = (next, text) =>
    href ? (
      <Link href={href(next)}>{text}</Link>
    ) : (
      <button className="text-button" disabled={disabled} onClick={() => onPage(next)}>
        {text}
      </button>
    );

  if (page > pages) {
    return (
      <nav className="project-pagination" aria-label={label}>
        <span>{t('На этой странице записей нет')}</span>
        {renderPageLink(1, t('В начало списка'))}
      </nav>
    );
  }

  return (
    <nav className="project-pagination" aria-label={label}>
      {page > 1 && renderPageLink(page - 1, t('← Назад'))}
      <span aria-live="polite">
        {t('Страница ')}
        {page}
        {t(' из ')}
        {pages}
      </span>
      {page * data.pageSize < data.total && renderPageLink(page + 1, t('Далее →'))}
    </nav>
  );
}

export function listPage(page) {
  const next = new URLSearchParams(getLocation().search);

  next.set('page', page);
  navigate(`${getLocation().pathname}?${next}`);
}

function remoteScopes(path) {
  if (path.startsWith('/me/notifications')) {
    return ['notifications'];
  }

  if (path.startsWith('/admin/users')) {
    return ['admin-users'];
  }

  if (path.startsWith('/admin/complaints')) {
    return ['admin-complaints'];
  }

  if (path.startsWith('/admin/audit')) {
    return ['admin-audit'];
  }

  return [];
}

export function useRemote(path) {
  const [entry, setEntry] = useState({ path, data: null, error: null, loading: true });

  useEffect(() => {
    let active = true;

    setEntry({ path, data: null, error: null, loading: true });
    api(path)
      .then((data) => {
        if (active) {
          setEntry({ path, data, error: null, loading: false });
        }
      })
      .catch((error) => {
        if (active) {
          setEntry({ path, data: null, error, loading: false });
        }
      });

    return () => {
      active = false;
    };
  }, [path]);

  async function reload({ silent = false } = {}) {
    try {
      const data = await api(path);

      setEntry({ path, data, error: null, loading: false });
    } catch (error) {
      if (!silent) {
        setEntry({ path, data: null, error, loading: false });
      }

      throw error;
    }
  }

  useRealtimeRefresh(remoteScopes(path), () => {
    reload({ silent: true }).catch(() => {});
  });

  const currentEntry = entry.path === path ? entry : { data: null, error: null, loading: true };

  return { ...currentEntry, reload };
}

export function RemoteState({ remote, children }) {
  return remote.loading ? (
    <section className="profile-card" role="status">
      {t('Загружаем данные…')}
    </section>
  ) : remote.error ? (
    <section className="profile-card">
      <ErrorMessage error={remote.error} autoHideMs={0} dismissible={false} />
      <button className="secondary" onClick={() => remote.reload().catch(() => {})}>
        {t('Повторить загрузку')}
      </button>
    </section>
  ) : (
    children
  );
}

export function Pages({ data, onPage }) {
  return <Pagination data={data} onPage={onPage} />;
}

export function ScrollToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => {
      setVisible(window.scrollY > 240);
    };

    update();
    window.addEventListener('scroll', update, { passive: true });

    return () => {
      window.removeEventListener('scroll', update);
    };
  }, []);

  if (!visible) {
    return null;
  }

  return (
    <button
      type="button"
      className="scroll-to-top"
      aria-label={t('Наверх')}
      title={t('Наверх')}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <Icon name="arrow-up" />
    </button>
  );
}
