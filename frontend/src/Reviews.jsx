import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import { Icon } from './Icon.jsx';
import { Pagination as CommonPagination, ErrorMessage, CharCounter } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { ImageAttachments } from './ImageAttachments.jsx';
import { FileLink } from './PortfolioPanel.jsx';

const formatDate = (value) =>
  new Date(value).toLocaleString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const modeName = (mode) => (mode === 'customer' ? t('Как заказчик') : t('Как исполнитель'));
const average = (value) =>
  value === null
    ? t('Пока нет оценок')
    : t('{0} из 5', [
        Number(value).toLocaleString(locale(), {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      ]);

function ReviewCard({ review, compact = false, publicProfile = false, showRecipient = false }) {
  const projectLabel = review.order.title ?? review.projectTitle;
  const body = (
    <>
      <dl className="admin-user-meta complaint-item-meta">
        <div>
          <dt>{t('От кого:')}</dt>
          <dd>
            <Link className="text-link" href={`/users/${review.author.id}`}>
              {review.author.firstName} {review.author.lastName}
            </Link>
          </dd>
        </div>
        {showRecipient && (
          <div>
            <dt>{t('Кому:')}</dt>
            <dd>
              <Link className="text-link" href={`/users/${review.recipient.id}`}>
                {review.recipient.firstName} {review.recipient.lastName}
              </Link>
            </dd>
          </div>
        )}
        {projectLabel && (
          <div>
            <dt>{t('Проект:')}</dt>
            <dd>
              {!publicProfile && review.order.title ? (
                <Link className="text-link" href={`/orders/${review.order.id}`}>
                  &quot;{review.order.title}&quot; ↗
                </Link>
              ) : (
                <>&quot;{projectLabel}&quot;</>
              )}
            </dd>
          </div>
        )}
        <div className="admin-user-meta-block">
          <dt>{t('Отзыв:')}</dt>
          <dd className="public-description">{review.text}</dd>
        </div>
        <div>
          <dt>{t('Дата:')}</dt>
          <dd>
            {formatDate(review.createdAt)}
            {review.updatedAt !== review.createdAt && (
              <>
                {t(' · Изменен ')}
                {formatDate(review.updatedAt)}
              </>
            )}
          </dd>
        </div>
      </dl>
      {(review.files ?? []).map((file) => (
        <div key={file.id}>
          {!review.deletedAt && (
            <img
              className="review-image"
              src={`/api/files/${file.id}`}
              alt={file.originalName}
              loading="lazy"
            />
          )}
          <FileLink file={file} privateFile={Boolean(review.deletedAt)} />
        </div>
      ))}
    </>
  );

  if (compact) {
    const title = projectLabel || `${review.author.firstName} ${review.author.lastName}`;

    return (
      <details className="audit-item compact-entry-item review-item">
        <summary className="audit-item-summary">
          <span className="audit-item-main">
            <span className="audit-item-title">{title}</span>
            <strong
              className="review-rating audit-item-badge"
              aria-label={t('Оценка {0} из 5', [review.rating])}
            >
              {review.rating} / 5
            </strong>
            {review.deletedAt && (
              <span className="project-status audit-item-badge">{t('Скрыт вами')}</span>
            )}
          </span>
          <span className="audit-item-meta">
            <span className="audit-item-date">{formatDate(review.createdAt)}</span>
            <Icon name="chevron-down" className="audit-item-chevron" />
          </span>
        </summary>
        <div className="audit-item-body">{body}</div>
      </details>
    );
  }

  return (
    <article className="review-card">
      <div className="project-card-top">
        <strong className="review-rating" aria-label={t('Оценка {0} из 5', [review.rating])}>
          {review.rating} / 5
        </strong>
        <span className="order-mode">
          {review.recipientMode === 'customer' ? t('Отзыв о заказчике') : t('Отзыв об исполнителе')}
        </span>
        {review.deletedAt && <span className="project-status">{t('Скрыт вами')}</span>}
      </div>
      {body}
    </article>
  );
}

function Pagination({ data, page, setPage, label, disabled = false }) {
  return (
    <CommonPagination data={data} page={page} onPage={setPage} label={label} disabled={disabled} />
  );
}

export function OrderReviews({ order }) {
  const path = `/orders/${order.id}/reviews`;
  const [uploading, setUploading] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setData(null);
    setLoadError(null);
    api(path)
      .then((value) => {
        if (active) {
          setData(value);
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
  }, [path, order.status, attempt]);

  useRealtimeRefresh(
    ['reviews', 'orders'],
    () => {
      api(path)
        .then((value) => setData(value))
        .catch(() => {});
    },
    { match: (detail) => !detail.orderId || detail.orderId === order.id },
  );

  async function refresh() {
    setBusy(true);
    setError(null);

    try {
      setData(await api(path));
      setLoadError(null);
      setNeedsRefresh(false);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function change(url, method, body, success) {
    setBusy(true);
    setError(null);
    setMessage('');

    let saved = false;

    try {
      await api(url, { method, body });
      saved = true;
      setDraft(null);
      setConfirmHide(false);
      setData(await api(path));
      setMessage(success);
    } catch (problem) {
      setError(
        saved
          ? {
              message: uiMessage(
                'Изменение сохранено, но список не удалось обновить. Обновите отзывы.',
              ),
            }
          : problem,
      );

      if (saved) {
        setNeedsRefresh(true);
      }
    } finally {
      setBusy(false);
    }
  }

  const locked = busy || uploading || needsRefresh;
  const recipient = order.participantMode === 'customer' ? order.freelancer : order.customer;

  return (
    <section className="profile-card" aria-labelledby="order-reviews-heading">
      <div className="portfolio-heading">
        <div>
          <h2 id="order-reviews-heading">{t('Отзывы по заказу')}</h2>
        </div>
        <button className="text-button" disabled={busy || loading} onClick={refresh}>
          {t('Обновить')}
        </button>
      </div>
      <ErrorMessage error={error} />
      <p className="save-message" role="status">
        {t(message)}
      </p>
      <p className="profile-help">
        {t('Получатель вашего отзыва: ')}
        {recipient.firstName} {recipient.lastName}.
      </p>
      {loading ? (
        <p role="status">{t('Загружаем отзывы…')}</p>
      ) : loadError ? (
        <>
          <ErrorMessage error={loadError} />
          <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить загрузку отзывов')}
          </button>
        </>
      ) : (
        <>
          {data.items.length > 0 && (
            <div className="audit-list">
              {data.items.map((review) => (
                <ReviewCard key={review.id} review={review} compact titleMode="people" />
              ))}
            </div>
          )}
          {!data.items.length && (
            <p className="portfolio-empty">{t('Публичных отзывов по этому заказу пока нет.')}</p>
          )}
          {data.ownReview?.deletedAt && (
            <>
              <p className="profile-help">
                {t(
                  'Ваш отзыв скрыт. Он не виден другим и не влияет на рейтинг. Восстановление вернет ту же запись.',
                )}
              </p>
              <ReviewCard review={data.ownReview} />
            </>
          )}
          {!draft && data.canReview && (
            <div className="proposal-actions">
              <button
                disabled={locked}
                onClick={() => {
                  setDraft({ rating: 5, text: '', files: [] });
                  setError(null);
                }}
              >
                {t('Оставить отзыв')}
              </button>
            </div>
          )}
          {!draft && data.ownReview && (
            <div className="proposal-actions">
              <button
                className="secondary"
                disabled={locked}
                onClick={() => {
                  setDraft({
                    rating: data.ownReview.rating,
                    text: data.ownReview.text,
                    files: data.ownReview.files ?? [],
                  });
                  setConfirmHide(false);
                  setError(null);
                }}
              >
                {t('Изменить отзыв')}
              </button>
              {data.ownReview.deletedAt ? (
                <button
                  className="secondary"
                  disabled={locked}
                  onClick={() =>
                    change(
                      `/reviews/${data.ownReview.id}/restore`,
                      'POST',
                      {},
                      t('Отзыв восстановлен и снова учитывается в рейтинге.'),
                    )
                  }
                >
                  {t('Восстановить отзыв')}
                </button>
              ) : !confirmHide ? (
                <button
                  className="text-button"
                  disabled={locked}
                  onClick={() => setConfirmHide(true)}
                >
                  {t('Скрыть отзыв')}
                </button>
              ) : (
                <>
                  <span className="profile-help">
                    {t('Скрыть публичный отзыв? Его можно восстановить.')}
                  </span>
                  <button
                    className="secondary"
                    disabled={locked}
                    onClick={() =>
                      change(
                        `/reviews/${data.ownReview.id}`,
                        'DELETE',
                        undefined,
                        t('Отзыв скрыт. Его можно восстановить.'),
                      )
                    }
                  >
                    {t('Подтвердить скрытие')}
                  </button>
                  <button
                    className="text-button"
                    disabled={locked}
                    onClick={() => setConfirmHide(false)}
                  >
                    {t('Оставить видимым')}
                  </button>
                </>
              )}
            </div>
          )}
          {draft && (
            <form
              noValidate
              className="order-work-form"
              onSubmit={(event) => {
                event.preventDefault();
                change(
                  data.ownReview ? `/reviews/${data.ownReview.id}` : path,
                  data.ownReview ? 'PUT' : 'POST',
                  {
                    rating: draft.rating,
                    text: draft.text,
                    fileIds: (draft.files ?? []).map((file) => file.id),
                  },
                  data.ownReview ? t('Отзыв обновлен.') : t('Отзыв опубликован.'),
                );
              }}
            >
              <fieldset disabled={locked}>
                <legend>
                  {data.ownReview ? t('Редактирование отзыва') : t('Новый отзыв второй стороне')}
                </legend>
                <div className="field">
                  <label htmlFor="review-rating">{t('Оценка совместной работы')}</label>
                  <select
                    id="review-rating"
                    value={draft.rating}
                    onChange={(event) => setDraft({ ...draft, rating: Number(event.target.value) })}
                  >
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        {value}
                        {t(' из 5')}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="review-text">{t('Текст отзыва')}</label>
                  <textarea
                    id="review-text"
                    className="textarea-fixed"
                    required
                    data-max-length={5000}
                    rows={4}
                    value={draft.text}
                    onChange={(event) => setDraft({ ...draft, text: event.target.value })}
                  />
                  <CharCounter value={draft.text} max={5000} />
                </div>
                <ImageAttachments
                  files={draft.files}
                  onChange={(files) => setDraft({ ...draft, files })}
                  disabled={busy}
                  onBusy={setUploading}
                />
                {data.ownReview?.deletedAt && (
                  <p className="profile-help">
                    {t('После редактирования отзыв останется скрытым до восстановления.')}
                  </p>
                )}
                <div className="proposal-actions">
                  <button type="submit">
                    {busy
                      ? t('Сохраняем…')
                      : data.ownReview
                        ? t('Сохранить отзыв')
                        : t('Опубликовать отзыв')}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setDraft(null);
                      setError(null);
                    }}
                  >
                    {t('Отменить редактирование')}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </>
      )}
    </section>
  );
}

export function PublicReviews({ userId }) {
  const [mode, setMode] = useState('freelancer');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setData(null);
    setError(null);
    api(`/users/${encodeURIComponent(userId)}/reviews?mode=${mode}&page=${page}`)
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
  }, [userId, mode, page, attempt]);

  useRealtimeRefresh(
    ['public-reviews', 'reviews'],
    () => {
      api(`/users/${encodeURIComponent(userId)}/reviews?mode=${mode}&page=${page}`)
        .then((value) => setData(value))
        .catch(() => {});
    },
    { match: (detail) => !detail.userId || detail.userId === userId },
  );

  return (
    <section className="profile-card" aria-labelledby="public-reviews-heading">
      <div className="portfolio-heading">
        <h2 id="public-reviews-heading">{t('Отзывы о клиенте')}</h2>
        <button
          className="text-button"
          disabled={loading}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t('Обновить публичные отзывы')}
        </button>
      </div>
      <nav className="order-switch" aria-label={t('Контекст публичных отзывов')}>
        {['freelancer', 'customer'].map((value) => (
          <button
            className="text-button"
            key={value}
            aria-pressed={mode === value}
            onClick={() => {
              setMode(value);
              setPage(1);
            }}
          >
            {modeName(value)}
          </button>
        ))}
      </nav>
      {loading ? (
        <p role="status">{t('Загружаем отзывы…')}</p>
      ) : error ? (
        <ErrorMessage error={error} />
      ) : (
        <>
          <p className="profile-help" role="status">
            {t('Отзывов: ')}
            {data.total}
          </p>
          {data.items.length > 0 && (
            <div className="audit-list">
              {data.items.map((review) => (
                <ReviewCard key={review.id} review={review} compact publicProfile />
              ))}
            </div>
          )}
          {!data.items.length && (
            <p className="portfolio-empty">{t('Отзывов в этом контексте пока нет.')}</p>
          )}
          <Pagination
            data={data}
            page={page}
            setPage={setPage}
            label={t('Страницы публичных отзывов')}
          />
        </>
      )}
    </section>
  );
}

export function MyReviewsPage({ user }) {
  const query = getLocation().search;
  const params = new URLSearchParams(query);
  const mode = params.get('mode') ?? 'customer';
  const direction = params.get('direction') ?? 'received';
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
    api(`/me/reviews${query}`)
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

  useRealtimeRefresh(user.role === 'CLIENT' ? ['reviews'] : [], () => {
    api(`/me/reviews${query}`)
      .then((value) => setData(value))
      .catch(() => {});
  });

  if (user.role !== 'CLIENT') {
    return (
      <section className="profile-card">
        <h1>{t('Отзывы доступны клиенту')}</h1>
        <Link className="text-link" href="/projects">
          {t('Каталог проектов')}
        </Link>
      </section>
    );
  }

  function listUrl(nextMode = mode, nextDirection = direction, page = 1) {
    const next = new URLSearchParams({ mode: nextMode, direction: nextDirection });

    if (page > 1) {
      next.set('page', page);
    }

    return `/me/reviews?${next}`;
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои отзывы')}</h1>
        </div>
        <Link className="button-link" href="/me/orders?scope=history">
          {t('История заказов ↗')}
        </Link>
      </div>
      <section className="profile-card order-controls">
        <nav className="order-switch" aria-label={t('Ваш режим в отзывах')}>
          {['customer', 'freelancer'].map((value) => (
            <Link
              key={value}
              href={listUrl(value, direction)}
              aria-current={mode === value ? 'page' : undefined}
            >
              {modeName(value)}
            </Link>
          ))}
        </nav>
        <div className="reviews-tabs-toolbar">
          <nav className="invitation-tabs" aria-label={t('Направление отзывов')}>
            <Link
              href={listUrl(mode, 'received')}
              aria-current={direction === 'received' ? 'page' : undefined}
            >
              {t('Полученные')}
            </Link>
            <Link
              href={listUrl(mode, 'written')}
              aria-current={direction === 'written' ? 'page' : undefined}
            >
              {t('Написанные')}
            </Link>
          </nav>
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
        <div className="profile-card" role="status">
          {t('Загружаем отзывы…')}
        </div>
      ) : error ? (
        <section className="profile-card">
          <ErrorMessage error={error} />
          <div className="proposal-actions">
            <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
              {t('Повторить загрузку')}
            </button>
            <Link className="text-link" href="/me/reviews">
              {t('К своим отзывам')}
            </Link>
          </div>
        </section>
      ) : (
        <section className="profile-card">
          {direction === 'received' && <p className="profile-help">{average(data.rating)}</p>}
          <p className="profile-help" role="status">
            {t('Найдено отзывов: ')}
            {data.total}
          </p>
          {data.items.length > 0 && (
            <div className="audit-list">
              {data.items.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  compact
                  showRecipient={direction === 'written'}
                />
              ))}
            </div>
          )}
          {!data.items.length && (
            <p className="portfolio-empty">
              {t(
                'Отзывов в этом разделе пока нет. Откройте завершенный или отмененный заказ, чтобы оставить отзыв второй стороне.',
              )}
            </p>
          )}
          {data.total > 0 && (
            <nav className="project-pagination" aria-label={t('Страницы моих отзывов')}>
              {data.page > 1 && (
                <Link href={listUrl(mode, direction, data.page - 1)}>{t('← Назад')}</Link>
              )}
              <span>
                {t('Страница ')}
                {data.page}
                {t(' из ')}
                {Math.ceil(data.total / data.pageSize)}
              </span>
              {data.page * data.pageSize < data.total && (
                <Link href={listUrl(mode, direction, data.page + 1)}>{t('Далее →')}</Link>
              )}
            </nav>
          )}
        </section>
      )}
    </>
  );
}
