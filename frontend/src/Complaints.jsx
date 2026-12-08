import { navigate, getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import { Icon } from './Icon.jsx';
import { StatusBadge } from './Ui.jsx';
import { Pagination, ErrorMessage, CharCounter, AutoScrollList, usePendingUploads } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { FileLink } from './PortfolioPanel.jsx';
import { uploadFile } from './files.js';

const formatDate = (value) =>
  new Date(value).toLocaleString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const statuses = () => ({
  NEW: t('Подана'),
  IN_REVIEW: t('На рассмотрении'),
  RESOLVED: t('Рассмотрена'),
  REJECTED: t('Отклонена'),
});
const showPreviouslyUploadedFiles = false;

function ComplaintActions({ complaint, onSaved }) {
  const [draft, setDraft] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [error, setError] = useState(null);
  const [lockNotice, setLockNotice] = useState('');
  const pendingUploads = usePendingUploads();

  useEffect(() => {
    if (!complaint.canEdit && (draft || confirm)) {
      pendingUploads.discard();
      setDraft(null);
      setConfirm(false);
      setLockNotice(
        uiMessage('Жалоба уже взята на рассмотрение или закрыта. Редактирование недоступно.'),
      );
    }
  }, [complaint.canEdit, draft, confirm, pendingUploads]);

  if (!complaint.canEdit) {
    return lockNotice ? (
      <p role="status" className="profile-help">
        {t(lockNotice)}
      </p>
    ) : null;
  }

  const locked = busy || uploading;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setUploadError(null);

    try {
      await api(`/me/complaints/${complaint.id}`, {
        method: 'PUT',
        body: {
          reason: draft.reason,
          description: draft.description,
          fileIds: draft.files.map((file) => file.id),
        },
      });
      pendingUploads.commit();
      setDraft(null);
      setBusy(false);
      await onSaved();
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);

    try {
      await api(`/me/complaints/${complaint.id}`, { method: 'DELETE' });

      if (/^\/me\/complaints\/?$/.test(getLocation().pathname)) {
        await onSaved();
        setBusy(false);
      } else {
        navigate('/me/complaints');
      }
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  async function upload(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    setUploading(true);
    setUploadError(null);

    try {
      const saved = await uploadFile(file);

      pendingUploads.track(saved.id);
      setDraft((previous) =>
        previous ? { ...previous, files: [...previous.files, saved] } : previous,
      );
    } catch (problem) {
      setUploadError(problem);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <ErrorMessage error={error} />
      {!draft && !confirm && (
        <div className="proposal-actions">
          <button
            className="secondary"
            onClick={() => {
              pendingUploads.discard();
              setUploadError(null);
              setDraft({ ...complaint, files: [...complaint.files] });
            }}
          >
            {t('Изменить жалобу')}
          </button>
          <button className="text-button danger" onClick={() => setConfirm(true)}>
            {t('Удалить жалобу')}
          </button>
        </div>
      )}
      {confirm && (
        <div className="inline-confirm" role="group" aria-label={t('Подтверждение')}>
          <span>{t('Удалить новую жалобу и ее доказательства?')}</span>
          <div className="inline-confirm-actions">
            <button type="button" disabled={busy} onClick={remove}>
              {t('Подтвердить удаление')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              {t('Отмена')}
            </button>
          </div>
        </div>
      )}
      {draft && (
        <form noValidate className="order-work-form" onSubmit={save}>
          <fieldset disabled={locked}>
            <legend>{t('Изменение новой жалобы')}</legend>
            <div className="field">
              <label htmlFor={`complaint-edit-reason-${complaint.id}`}>{t('Причина жалобы')}</label>
              <input
                id={`complaint-edit-reason-${complaint.id}`}
                required
                data-max-length={80}
                value={draft.reason}
                onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
              />
              <CharCounter value={draft.reason} max={80} />
            </div>
            <div className="field">
              <label htmlFor={`complaint-edit-description-${complaint.id}`}>
                {t('Описание ситуации')}
              </label>
              <textarea
                id={`complaint-edit-description-${complaint.id}`}
                className="textarea-fixed"
                required
                data-max-length={5000}
                rows={5}
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
              <CharCounter value={draft.description} max={5000} />
            </div>
            <h3>
              {t('Доказательства: ')}
              {draft.files.length}/8
            </h3>
            {draft.files.length > 0 && (
              <AutoScrollList className="attachment-rows-scroll" count={draft.files.length}>
                {draft.files.map((file) => (
                  <div className="attachment-row" key={file.id}>
                    <FileLink file={file} privateFile />
                    <button
                      type="button"
                      className="text-button danger"
                      onClick={() => {
                        setUploadError(null);
                        pendingUploads.remove(file.id);
                        setDraft({
                          ...draft,
                          files: draft.files.filter((item) => item.id !== file.id),
                        });
                      }}
                    >
                      {t('Убрать')}
                    </button>
                  </div>
                ))}
              </AutoScrollList>
            )}
            <label className="upload-label">
              {uploading ? t('Загружаем…') : t('+ Загрузить доказательство')}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,.txt,.docx,.zip,.mp4"
                disabled={locked || draft.files.length >= 8}
                onChange={upload}
              />
            </label>
            <p className="profile-help">{t('До 8 необязательных файлов по 10 МБ.')}</p>
            <ErrorMessage error={uploadError} />
            <div className="proposal-actions">
              <button type="submit">{busy ? t('Сохраняем…') : t('Сохранить жалобу')}</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  pendingUploads.discard();
                  setDraft(null);
                  setError(null);
                  setUploadError(null);
                }}
              >
                {t('Отмена')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );
}

function ComplaintCard({ complaint, onSaved, compact = false, detailHref }) {
  const body = (
    <>
      <dl className="admin-user-meta complaint-item-meta">
        <div>
          <dt>{t('На участника:')}</dt>
          <dd>
            <Link className="text-link" href={`/users/${complaint.target.id}`}>
              {complaint.target.firstName} {complaint.target.lastName}
            </Link>
          </dd>
        </div>
        <div>
          <dt>{t('Заказ:')}</dt>
          <dd>
            <Link className="text-link" href={`/orders/${complaint.order.id}`}>
              &quot;{complaint.order.title}&quot;
            </Link>
          </dd>
        </div>
        <div>
          <dt>{t('Дата подачи:')}</dt>
          <dd>{formatDate(complaint.createdAt)}</dd>
        </div>
        {complaint.claimedAt && (
          <div>
            <dt>{t('Взята на рассмотрение:')}</dt>
            <dd>{formatDate(complaint.claimedAt)}</dd>
          </div>
        )}
        <div className="admin-user-meta-block">
          <dt>{t('Описание:')}</dt>
          <dd className="public-description">{complaint.description}</dd>
        </div>
      </dl>
      {complaint.files.length > 0 && (
        <div className="attachment-list">
          {complaint.files.map((file) => (
            <FileLink key={file.id} file={file} privateFile />
          ))}
        </div>
      )}
      {complaint.resolutionNote && (
        <div className="order-review-note">
          <strong>{t('Итог рассмотрения')}</strong>
          <dl className="admin-user-meta complaint-item-meta">
            {complaint.resolvedAt && (
              <div>
                <dt>{t('Дата решения:')}</dt>
                <dd>{formatDate(complaint.resolvedAt)}</dd>
              </div>
            )}
            <div className="admin-user-meta-block">
              <dt>{t('Обоснование:')}</dt>
              <dd className="public-description">{complaint.resolutionNote}</dd>
            </div>
          </dl>
        </div>
      )}
      {detailHref && (
        <div className="proposal-actions">
          <Link className="text-link" href={detailHref}>
            {t('Открыть жалобу')}
          </Link>
        </div>
      )}
      <ComplaintActions complaint={complaint} onSaved={onSaved} />
    </>
  );

  if (compact) {
    return (
      <details className="audit-item compact-entry-item context-item">
        <summary className="audit-item-summary">
          <span className="audit-item-main">
            <span className="audit-item-title">{complaint.reason}</span>
            <StatusBadge status={complaint.status} labels={statuses()} />
          </span>
          <span className="audit-item-meta">
            <span className="audit-item-date">{formatDate(complaint.createdAt)}</span>
            <Icon name="chevron-down" className="audit-item-chevron" />
          </span>
        </summary>
        <div className="audit-item-body">{body}</div>
      </details>
    );
  }

  return (
    <article className="complaint-card">
      <div className="project-card-top">
        <h3>{complaint.reason}</h3>
        <StatusBadge status={complaint.status} labels={statuses()} />
      </div>
      {body}
    </article>
  );
}

export function OrderComplaint({ order }) {
  const path = `/orders/${order.id}/complaints`;
  const recipient = order.participantMode === 'customer' ? order.freelancer : order.customer;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState(null);
  const [available, setAvailable] = useState([]);
  const [libraryError, setLibraryError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const pendingUploads = usePendingUploads();

  useEffect(() => {
    let active = true;

    setLoading(true);
    setLoadError(null);
    api(path)
      .then((value) => {
        if (active) {
          setData(value);

          if (value.complaint) {
            pendingUploads.discard();
            setDraft(null);
          }
        }
      })
      .catch((problem) => {
        if (active) {
          setLoadError(problem);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [path, order.status, attempt, pendingUploads]);

  useRealtimeRefresh(
    ['complaints', 'orders'],
    () => {
      api(path)
        .then((value) => {
          setData(value);

          if (value.complaint) {
            pendingUploads.discard();
            setDraft(null);
          }
        })
        .catch(() => {});
    },
    { match: (detail) => !detail.orderId || detail.orderId === order.id },
  );

  async function open() {
    pendingUploads.discard();
    setDraft({ reason: '', description: '', files: [] });
    setError(null);
    setUploadError(null);
    setAvailable([]);
    setLibraryError(null);

    try {
      setAvailable((await api('/files')).files);
    } catch (problem) {
      setLibraryError(problem);
    }
  }

  async function addFile(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    setUploading(true);
    setUploadError(null);

    try {
      const saved = await uploadFile(file);

      pendingUploads.track(saved.id);
      setDraft((value) => (value ? { ...value, files: [...value.files, saved] } : value));
    } catch (problem) {
      setUploadError(problem);
    } finally {
      setUploading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setUploadError(null);
    setMessage('');

    try {
      const result = await api(path, {
        method: 'POST',
        body: {
          reason: draft.reason,
          description: draft.description,
          fileIds: draft.files.map((file) => file.id),
        },
      });

      pendingUploads.commit();
      setData({ ...data, complaint: result.complaint, canComplain: false });
      setDraft(null);
      setMessage(uiMessage('Жалоба подана. Статус доступен в разделе "Жалобы".'));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const locked = busy || uploading;
  const free = available.filter(
    (file) => !file.inUse && !draft?.files.some((value) => value.id === file.id),
  );

  return (
    <section className="profile-card" aria-labelledby="order-complaint-heading">
      <div className="portfolio-heading">
        <div>
          <h2 id="order-complaint-heading">{t('Моя жалоба по заказу')}</h2>
        </div>
        <button
          className="text-button"
          disabled={loading || locked}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t('Обновить')}
        </button>
      </div>
      <p className="save-message" role="status">
        {t(message)}
      </p>
      <ErrorMessage error={error} />
      {loading ? (
        <p role="status">{t('Загружаем обращение…')}</p>
      ) : loadError ? (
        <>
          <ErrorMessage error={loadError} />
          <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить загрузку жалобы')}
          </button>
        </>
      ) : data.complaint ? (
        <>
          <ComplaintCard
            complaint={data.complaint}
            onSaved={() => setAttempt((value) => value + 1)}
          />
          <Link className="text-link" href={`/me/complaints/${data.complaint.id}`}>
            {t('Открыть поданную жалобу')}
          </Link>
        </>
      ) : (
        <>
          <p className="profile-help">{t('Вы еще не подавали жалобу по этому заказу.')}</p>
          {data.canComplain && !draft && (
            <button className="secondary" disabled={locked} onClick={open}>
              {t('Подать жалобу')}
            </button>
          )}
        </>
      )}
      {draft && data?.canComplain && (
        <form noValidate className="order-work-form" onSubmit={submit}>
          <fieldset disabled={locked}>
            <legend>
              {t('Жалоба на участника: ')}
              {recipient.firstName} {recipient.lastName}
            </legend>
            <div className="field">
              <label htmlFor="complaint-reason">{t('Причина жалобы')}</label>
              <input
                id="complaint-reason"
                required
                data-max-length={80}
                value={draft.reason}
                onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
              />
              <CharCounter value={draft.reason} max={80} />
            </div>
            <div className="field">
              <label htmlFor="complaint-description">{t('Описание ситуации')}</label>
              <textarea
                id="complaint-description"
                className="textarea-fixed"
                required
                data-max-length={5000}
                rows={5}
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
              <CharCounter value={draft.description} max={5000} />
            </div>
            <h3>
              {t('Доказательства: ')}
              {draft.files.length}/8
            </h3>
            {draft.files.length > 0 && (
              <AutoScrollList className="attachment-rows-scroll" count={draft.files.length}>
                {draft.files.map((file) => (
                  <div className="attachment-row" key={file.id}>
                    <FileLink file={file} privateFile />
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setUploadError(null);
                        pendingUploads.remove(file.id);
                        setDraft({
                          ...draft,
                          files: draft.files.filter((value) => value.id !== file.id),
                        });
                      }}
                    >
                      {t('Убрать доказательство')}
                    </button>
                  </div>
                ))}
              </AutoScrollList>
            )}
            <label className="upload-label">
              {uploading ? t('Загружаем…') : t('+ Загрузить доказательство')}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,.txt,.docx,.zip,.mp4"
                disabled={locked || draft.files.length >= 8}
                onChange={addFile}
              />
            </label>
            <p className="profile-help">{t('До 8 необязательных файлов по 10 МБ.')}</p>
            <p className="profile-help">
              {t('Укажите те материалы, которые помогут разобраться в ситуации.')}
            </p>
            <ErrorMessage error={uploadError} />
            <ErrorMessage error={libraryError} />
            {showPreviouslyUploadedFiles && draft.files.length < 8 && free.length > 0 && (
              <details className="available-files">
                <summary>{t('Прикрепить свободное доказательство')}</summary>
                {free.map((file) => (
                  <button
                    type="button"
                    className="file-choice"
                    key={file.id}
                    onClick={() => setDraft({ ...draft, files: [...draft.files, file] })}
                  >
                    + {file.originalName}
                  </button>
                ))}
              </details>
            )}
            <div className="proposal-actions">
              <button type="submit">{busy ? t('Отправляем…') : t('Отправить жалобу')}</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  pendingUploads.discard();
                  setDraft(null);
                  setError(null);
                  setUploadError(null);
                }}
              >
                {t('Отменить подачу')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}

export function ComplaintsPage({ user, complaintId }) {
  const query = getLocation().search;
  const params = new URLSearchParams(query);
  const mode = params.get('mode') ?? 'customer';
  const status = params.get('status') ?? '';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user.role !== 'CLIENT') {
      return;
    }

    let active = true;

    setData(null);
    setLoading(true);
    setError(null);
    api(
      complaintId
        ? `/me/complaints/${encodeURIComponent(complaintId)}${query}`
        : `/me/complaints${query}`,
    )
      .then((value) => {
        if (active) {
          setData(value);
        }
      })
      .catch((problem) => {
        if (active) {
          setError(problem);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [complaintId, query, user.id, user.role, attempt]);

  useRealtimeRefresh(user.role === 'CLIENT' ? ['complaints'] : [], () => {
    api(
      complaintId
        ? `/me/complaints/${encodeURIComponent(complaintId)}${query}`
        : `/me/complaints${query}`,
    )
      .then((value) => setData(value))
      .catch(() => {});
  });

  if (user.role !== 'CLIENT') {
    return (
      <section className="profile-card">
        <h1>{t('Жалобы доступны клиенту')}</h1>
      </section>
    );
  }

  function listUrl(nextMode = mode, page = 1, nextStatus = status) {
    const next = new URLSearchParams({ mode: nextMode });

    if (nextStatus) {
      next.set('status', nextStatus);
    }

    if (page > 1) {
      next.set('page', page);
    }

    return `/me/complaints?${next}`;
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{complaintId ? t('Поданная жалоба') : t('Мои жалобы')}</h1>
        </div>
        <Link
          className={complaintId ? 'text-link' : 'button-link'}
          href={complaintId ? '/me/complaints' : '/me/orders?scope=history'}
        >
          {complaintId ? t('← К моим жалобам') : t('История заказов')}
        </Link>
      </div>
      {!complaintId && (
        <section className="profile-card order-controls">
          <nav className="order-switch" aria-label={t('Ваш режим в жалобах')}>
            {['customer', 'freelancer'].map((value) => (
              <Link
                key={value}
                href={listUrl(value)}
                aria-current={mode === value ? 'page' : undefined}
              >
                {value === 'customer' ? t('Как заказчик') : t('Как исполнитель')}
              </Link>
            ))}
          </nav>
          <div className="order-toolbar">
            <div className="field">
              <label htmlFor="complaint-status">{t('Статус жалобы')}</label>
              <select
                id="complaint-status"
                value={status}
                onChange={(event) => navigate(listUrl(mode, 1, event.target.value))}
              >
                <option value="">{t('Все статусы')}</option>
                {Object.entries(statuses()).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <button
              className="text-button"
              disabled={loading}
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t('Обновить')}
            </button>
          </div>
        </section>
      )}
      {complaintId && (
        <button
          className="text-button"
          disabled={loading}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t('Обновить жалобу')}
        </button>
      )}
      {loading ? (
        <section className="profile-card" role="status">
          {t('Загружаем жалобы…')}
        </section>
      ) : error ? (
        <section className="profile-card">
          <ErrorMessage error={error} />
          <Link className="text-link" href="/me/complaints">
            {t('К своим жалобам')}
          </Link>
        </section>
      ) : (
        <section className="profile-card">
          {complaintId ? (
            <ComplaintCard
              complaint={data.complaint}
              onSaved={() => setAttempt((value) => value + 1)}
            />
          ) : (
            <>
              <p className="profile-help" role="status">
                {t('Найдено жалоб: ')}
                {data.total}
              </p>
              {data.items.length > 0 && (
                <div className="audit-list">
                  {data.items.map((item) => (
                    <ComplaintCard
                      key={item.id}
                      complaint={item}
                      compact
                      detailHref={`/me/complaints/${item.id}`}
                      onSaved={() => setAttempt((value) => value + 1)}
                    />
                  ))}
                </div>
              )}
              {!data.items.length && (
                <p className="portfolio-empty">
                  {t(
                    'Жалоб в этом разделе пока нет. Подать обращение можно в завершенном или отмененном заказе.',
                  )}
                </p>
              )}
              <Pagination
                data={data}
                href={(page) => listUrl(mode, page)}
                label={t('Страницы моих жалоб')}
              />
            </>
          )}
        </section>
      )}
    </>
  );
}

export function WarningsPage({ user }) {
  const query = getLocation().search;
  const params = new URLSearchParams(query);
  const type = params.get('type') ?? '';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user.role !== 'CLIENT') {
      return;
    }

    let active = true;

    setData(null);
    setLoading(true);
    setError(null);
    api(`/me/warnings${query}`)
      .then((value) => {
        if (active) {
          setData(value);
        }
      })
      .catch((problem) => {
        if (active) {
          setError(problem);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [query, user.id, user.role, attempt]);

  useRealtimeRefresh(user.role === 'CLIENT' ? ['warnings'] : [], () => {
    api(`/me/warnings${query}`)
      .then((value) => setData(value))
      .catch(() => {});
  });

  if (user.role !== 'CLIENT') {
    return (
      <section className="profile-card">
        <h1>{t('Предупреждения доступны клиенту')}</h1>
      </section>
    );
  }

  const types = {
    WARNING: t('Предупреждение'),
    TEMPORARY_BLOCK: t('Временная блокировка'),
    PERMANENT_BLOCK: t('Постоянная блокировка'),
  };

  function pageUrl(page) {
    const next = new URLSearchParams();

    if (type) {
      next.set('type', type);
    }

    next.set('page', page);

    return `/me/warnings?${next}`;
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои предупреждения')}</h1>
        </div>
      </div>
      <section className="profile-card order-controls">
        <div className="order-toolbar">
          <div className="field">
            <label htmlFor="warning-type">{t('Тип решения')}</label>
            <select
              id="warning-type"
              value={type}
              onChange={(event) =>
                navigate(
                  event.target.value
                    ? `/me/warnings?type=${encodeURIComponent(event.target.value)}`
                    : '/me/warnings',
                )
              }
            >
              <option value="">{t('Все решения')}</option>
              {Object.entries(types).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button
            className="text-button"
            disabled={loading}
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t('Обновить')}
          </button>
        </div>
      </section>
      {loading ? (
        <section className="profile-card" role="status">
          {t('Загружаем предупреждения…')}
        </section>
      ) : error ? (
        <section className="profile-card">
          <ErrorMessage error={error} />
          <Link className="text-link" href="/me/warnings">
            {t('К своим предупреждениям')}
          </Link>
        </section>
      ) : (
        <section className="profile-card">
          <p className="profile-help" role="status">
            {t('Найдено решений: ')}
            {data.total}
          </p>
          {data.items.length > 0 && (
            <div className="audit-list">
              {data.items.map((item) => (
                <details className="audit-item compact-entry-item sanction-item" key={item.id}>
                  <summary className="audit-item-summary">
                    <span className="audit-item-main">
                      <span className="audit-item-title">{types[item.type]}</span>
                      <span className="project-status audit-item-badge">
                        {item.complaintId ? t('По результатам жалобы') : t('Отдельное решение')}
                      </span>
                    </span>
                    <span className="audit-item-meta">
                      <span className="audit-item-date">{formatDate(item.createdAt)}</span>
                      <Icon name="chevron-down" className="audit-item-chevron" />
                    </span>
                  </summary>
                  <div className="audit-item-body">
                    <dl className="sanction-details">
                      <div>
                        <dt>{t('Дата выдачи:')}</dt>
                        <dd>{formatDate(item.createdAt)}</dd>
                      </div>
                      <div>
                        <dt>{t('Конечный срок:')}</dt>
                        <dd>
                          {item.expiresAt
                            ? `${formatDate(item.expiresAt)}${new Date(item.expiresAt) <= new Date() ? t(' · Истек') : ''}`
                            : t('Не указан')}
                        </dd>
                      </div>
                      <div>
                        <dt>{t('Кем выдано:')}</dt>
                        <dd>
                          {item.admin.firstName} {item.admin.lastName}
                        </dd>
                      </div>
                      <div className="sanction-details-full">
                        <dt>{t('Сообщение:')}</dt>
                        <dd className="public-description">{item.message}</dd>
                      </div>
                    </dl>
                  </div>
                </details>
              ))}
            </div>
          )}
          {!data.items.length && (
            <p className="portfolio-empty">{t('У вас пока нет предупреждений или ограничений.')}</p>
          )}
          <Pagination data={data} href={pageUrl} label={t('Страницы предупреждений')} />
        </section>
      )}
    </>
  );
}
