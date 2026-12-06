import { uiMessage, t, locale } from './i18n.js';
import { Icon } from './Icon.jsx';
import { ErrorMessage, CharCounter } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';

const titles = () => ({
  ORDER_CREATED: t('Заказ создан'),
  SUBMISSION_CREATED: t('Результат передан на проверку'),
  REVISION_REQUESTED: t('Запрошена доработка'),
  ORDER_COMPLETED: t('Работа принята, заказ завершен'),
  ORDER_CANCELLED: t('Заказ отменен, проект снова открыт'),
  DEADLINE_REQUESTED: t('Предложен новый срок'),
  DEADLINE_APPROVED: t('Новый срок согласован'),
  DEADLINE_REJECTED: t('Изменение срока отклонено'),
  DEADLINE_EXPIRED: t('Запрос срока закрыт'),
});
const reasons = () => ({
  ORDER_SUBMITTED: t('Работа передана на проверку'),
  ORDER_COMPLETED: t('Заказ завершен'),
  ORDER_CANCELLED: t('Заказ отменен'),
  TIME_EXPIRED: t('Предложенная дата прошла'),
  DEADLINE_CHANGED: t('Исходный срок изменился'),
});
const formatDate = (value) =>
  new Date(value).toLocaleString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function OrderHistoryPanel({ order, onChange, section = 'all' }) {
  const showCancel = section === 'all' || section === 'cancel';
  const showEvents = section === 'all' || section === 'events';
  const path = `/orders/${order.id}`;
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(showEvents);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);

  useEffect(() => {
    if (!showEvents) {
      return;
    }

    let active = true;

    if (!data) {
      setLoading(true);
    }
    setLoadError(null);
    api(`${path}/events?page=${page}`)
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
  }, [path, order, page, attempt, showEvents]);

  useRealtimeRefresh(
    showEvents ? ['orders'] : [],
    () => {
      api(`${path}/events?page=${page}`)
        .then((value) => setData(value))
        .catch(() => {});
    },
    { match: (detail) => !detail.orderId || detail.orderId === order.id },
  );

  async function refresh() {
    setBusy(true);
    setError(null);

    try {
      await onChange();
      setAttempt((value) => value + 1);
      setNeedsRefresh(false);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    let saved = false;

    try {
      await api(`${path}/cancel`, { method: 'POST', body: { reason } });
      saved = true;
      setConfirm(false);
      setReason('');
      await onChange();
      setPage(1);
      setMessage(uiMessage('Заказ отменен. Соглашение и результаты сохранены в истории.'));
    } catch (problem) {
      setError(
        saved
          ? {
              message: uiMessage(
                'Отмена сохранена, но карточку не удалось обновить. Обновите данные.',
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

  return (
    <>
      {showCancel && (order.permissions.cancel || message || error) && (
        <section className="profile-card">
          <h2>
            {order.participantMode === 'customer' ? t('Отмена заказа') : t('Отказ от заказа')}
          </h2>
          <p className="profile-help">
            {t(
              'При отмене заказ сохранится в истории, а проект снова станет доступен для выбора исполнителя.',
            )}
          </p>
          <ErrorMessage error={error} />
          <p className="save-message" role="status">
            {t(message)}
          </p>
          {order.permissions.cancel &&
            (!confirm ? (
              <button
                className="secondary danger"
                disabled={busy || needsRefresh}
                onClick={() => setConfirm(true)}
              >
                {order.participantMode === 'customer'
                  ? t('Отменить заказ')
                  : t('Отказаться от заказа')}
              </button>
            ) : (
              <form noValidate className="order-work-form" onSubmit={cancel}>
                <fieldset disabled={busy || needsRefresh}>
                  <legend>{t('Подтверждение отмены')}</legend>
                  <p className="profile-help">
                    {t(
                      'Текущий заказ закроется. Для новой договоренности потребуется новый отклик или приглашение.',
                    )}
                  </p>
                  <div className="field">
                    <label htmlFor="order-cancel-reason">{t('Причина отмены заказа')}</label>
                    <textarea
                      id="order-cancel-reason"
                      className="textarea-fixed"
                      required
                      data-max-length={1000}
                      rows={3}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                    <CharCounter value={reason} max={1000} />
                  </div>
                  <div className="proposal-actions">
                    <button type="submit">
                      {busy ? t('Отменяем…') : t('Подтвердить отмену заказа')}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setConfirm(false);
                        setError(null);
                      }}
                    >
                      {t('Вернуться к работе')}
                    </button>
                  </div>
                </fieldset>
              </form>
            ))}
          {error && (
            <button className="text-button" disabled={busy} onClick={refresh}>
              {t('Обновить состояние заказа')}
            </button>
          )}
        </section>
      )}
      {showEvents && (
        <section className="profile-card" aria-labelledby="order-events-heading">
          <div className="portfolio-heading">
            <div>
              <h2 id="order-events-heading">{t('События заказа')}</h2>
            </div>
            <button
              className="text-button"
              disabled={loading || busy}
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t('Обновить')}
            </button>
          </div>
          {loading ? (
            <p role="status">{t('Загружаем события…')}</p>
          ) : loadError ? (
            <>
              <ErrorMessage error={loadError} />
              <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
                {t('Повторить загрузку событий')}
              </button>
            </>
          ) : (
            <>
              {!data.items.length && (
                <p className="profile-help">{t('На этой странице событий нет.')}</p>
              )}
              {data.items.length > 0 && (
                <div className="audit-list">
                  {data.items.map((item) => (
                    <details className="audit-item compact-entry-item context-item" key={item.id}>
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">
                            {titles()[item.type] ?? t('Состояние заказа изменилось')}
                          </span>
                        </span>
                        <span className="audit-item-meta">
                          <span className="audit-item-actor">
                            {item.actor
                              ? `${item.actor.firstName} ${item.actor.lastName}`
                              : t('Система')}
                          </span>
                          <span className="audit-item-date">{formatDate(item.createdAt)}</span>
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Дата:')}</dt>
                            <dd>{formatDate(item.createdAt)}</dd>
                          </div>
                          <div>
                            <dt>{t('Кем выполнено:')}</dt>
                            <dd>
                              {item.actor ? (
                                <>
                                  {item.actor.firstName} {item.actor.lastName}{' '}
                                  <span className="admin-role-tag">
                                    (
                                    {item.actor.participantMode === 'customer'
                                      ? t('заказчик')
                                      : t('исполнитель')}
                                    )
                                  </span>
                                </>
                              ) : (
                                t('Система')
                              )}
                            </dd>
                          </div>
                          {item.metadata.version && (
                            <div>
                              <dt>{t('Версия:')}</dt>
                              <dd>{item.metadata.version}</dd>
                            </div>
                          )}
                          {item.metadata.proposedDeadlineAt && (
                            <div>
                              <dt>{t('Изменение срока:')}</dt>
                              <dd>
                                {formatDate(item.metadata.previousDeadlineAt)} →{' '}
                                {formatDate(item.metadata.proposedDeadlineAt)}
                              </dd>
                            </div>
                          )}
                          {item.metadata.reason && (
                            <div className="admin-user-meta-block">
                              <dt>{t('Причина:')}</dt>
                              <dd className="public-description">
                                {item.type === 'DEADLINE_EXPIRED'
                                  ? (reasons()[item.metadata.reason] ?? t('Запрос закрыт'))
                                  : item.metadata.reason}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    </details>
                  ))}
                </div>
              )}
              {data.total > data.pageSize && (
                <nav className="project-pagination" aria-label={t('Страницы событий заказа')}>
                  {page > 1 && (
                    <button className="text-button" onClick={() => setPage(page - 1)}>
                      {t('← Назад')}
                    </button>
                  )}
                  <span>
                    {t('Страница ')}
                    {page}
                    {t(' из ')}
                    {Math.ceil(data.total / data.pageSize)}
                  </span>
                  {page * data.pageSize < data.total && (
                    <button className="text-button" onClick={() => setPage(page + 1)}>
                      {t('Далее →')}
                    </button>
                  )}
                </nav>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
