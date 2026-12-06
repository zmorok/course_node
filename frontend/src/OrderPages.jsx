import { navigate, getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { t, locale, formatByn } from './i18n.js';
import { Icon } from './Icon.jsx';
import { Pagination, ErrorMessage, StatusBadge } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { FileLink } from './PortfolioPanel.jsx';
import { OrderWorkPanel } from './OrderWorkPanel.jsx';
import { OrderHistoryPanel } from './OrderHistoryPanel.jsx';
import { OrderReviews } from './Reviews.jsx';
import { OrderComplaint } from './Complaints.jsx';

const statuses = () => ({
  IN_PROGRESS: t('В работе'),
  SUBMITTED: t('На проверке'),
  REVISION_REQUESTED: t('На доработке'),
  COMPLETED: t('Завершен'),
  CANCELLED: t('Отменен'),
});
const historyStatuses = ['COMPLETED', 'CANCELLED'];
const active = ['IN_PROGRESS', 'SUBMITTED', 'REVISION_REQUESTED'];
const formatPrice = (value) => formatByn(value, t('Цена не указана'));
const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString(locale(), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : t('Не указан');
const modeName = (mode) => (mode === 'customer' ? t('Как заказчик') : t('Как исполнитель'));

function ClientOnly() {
  return (
    <section className="profile-card">
      <h1>{t('Заказы доступны клиенту')}</h1>
      <p className="profile-help">
        {t('Режим заказчика или исполнителя определяется участием в конкретном заказе.')}
      </p>
      <Link className="text-link" href="/projects">
        {t('Каталог проектов')}
      </Link>
    </section>
  );
}

function OrderBadges({ order }) {
  return (
    <div className="project-card-top">
      <StatusBadge status={order.status} labels={statuses()} />
      <span className="order-mode">{modeName(order.participantMode)}</span>
      {order.isOverdue && <span className="order-overdue">{t('Срок истек')}</span>}
    </div>
  );
}

function OrderCard({ order }) {
  const counterpart = order.participantMode === 'customer' ? order.freelancer : order.customer;

  return (
    <details className="audit-item compact-entry-item offer-item">
      <summary className="audit-item-summary">
        <span className="audit-item-main">
          <span className="audit-item-title">{order.title}</span>
          <StatusBadge status={order.status} labels={statuses()} />
          {order.isOverdue && (
            <span className="order-overdue audit-item-badge">{t('Срок истек')}</span>
          )}
        </span>
        <span className="audit-item-meta">
          <span className="compact-entry-price">{formatPrice(order.agreedPrice)}</span>
          <span className="audit-item-date">{formatDate(order.deadlineAt)}</span>
          <Icon name="chevron-down" className="audit-item-chevron" />
        </span>
      </summary>
      <div className="audit-item-body">
        <dl className="admin-user-meta complaint-item-meta">
          <div>
            <dt>{order.participantMode === 'customer' ? t('Исполнитель:') : t('Заказчик:')}</dt>
            <dd>
              <Link className="text-link" href={`/users/${counterpart.id}`}>
                {counterpart.firstName} {counterpart.lastName}
              </Link>
            </dd>
          </div>
          <div>
            <dt>{t('Цена:')}</dt>
            <dd>{formatPrice(order.agreedPrice)}</dd>
          </div>
          <div>
            <dt>{t('Срок работы:')}</dt>
            <dd>{formatDate(order.deadlineAt)}</dd>
          </div>
          {order.completedAt && (
            <div>
              <dt>{t('Дата завершения:')}</dt>
              <dd>{formatDate(order.completedAt)}</dd>
            </div>
          )}
          {order.cancelledAt && (
            <div>
              <dt>{t('Дата отмены:')}</dt>
              <dd>{formatDate(order.cancelledAt)}</dd>
            </div>
          )}
        </dl>
        <div className="proposal-actions">
          <Link className="text-link" href={`/orders/${order.id}`}>
            {t('Открыть заказ ↗')}
          </Link>
        </div>
      </div>
    </details>
  );
}

export function OrderListPage({ user }) {
  const query = getLocation().search;
  const params = new URLSearchParams(query);
  const mode = params.get('mode') ?? 'customer';
  const scope = params.get('scope') ?? 'active';
  const filtered = Boolean(params.get('status'));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const status = params.get('status') ?? '';

  useEffect(() => {
    if (user.role !== 'CLIENT') {
      return;
    }

    let mounted = true;

    setLoading(true);
    setData(null);
    setError(null);
    api(`/me/orders${query}`)
      .then((result) => {
        if (mounted) {
          setData(result);
        }
      })
      .catch((problem) => {
        if (mounted) {
          setError(problem);
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [query, user.id, user.role, attempt]);

  useRealtimeRefresh(user.role === 'CLIENT' ? ['orders'] : [], () => {
    api(`/me/orders${query}`)
      .then((result) => setData(result))
      .catch(() => {});
  });

  if (user.role !== 'CLIENT') {
    return <ClientOnly />;
  }

  function buildOrderListUrl(
    nextMode = mode,
    nextScope = scope,
    page = 1,
    nextStatus = params.get('status') ?? '',
  ) {
    const next = new URLSearchParams({ mode: nextMode, scope: nextScope });

    if (nextStatus) {
      next.set('status', nextStatus);
    }

    if (page > 1) {
      next.set('page', page);
    }

    if (params.has('pageSize')) {
      next.set('pageSize', params.get('pageSize'));
    }

    return `/me/orders?${next}`;
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои заказы')}</h1>
        </div>
        <Link className="button-link" href="/projects">
          {t('Каталог проектов ↗')}
        </Link>
      </div>
      <section className="profile-card order-controls">
        <nav className="order-switch" aria-label={t('Ваше участие в заказе')}>
          <Link
            href={buildOrderListUrl('customer', scope)}
            aria-current={mode === 'customer' ? 'page' : undefined}
          >
            {t('Как заказчик')}
          </Link>
          <Link
            href={buildOrderListUrl('freelancer', scope)}
            aria-current={mode === 'freelancer' ? 'page' : undefined}
          >
            {t('Как исполнитель')}
          </Link>
        </nav>
        <nav className="invitation-tabs" aria-label={t('Состояние заказов')}>
          <Link
            href={buildOrderListUrl(mode, 'active', 1, '')}
            aria-current={scope === 'active' ? 'page' : undefined}
          >
            {t('Активные')}
          </Link>
          <Link
            href={buildOrderListUrl(mode, 'history', 1, '')}
            aria-current={scope === 'history' ? 'page' : undefined}
          >
            {t('История')}
          </Link>
        </nav>
        <div className="order-toolbar">
          <div className="field">
            <label htmlFor="order-status">{t('Статус заказа')}</label>
            <select
              id="order-status"
              value={status}
              onChange={(event) => navigate(buildOrderListUrl(mode, scope, 1, event.target.value))}
            >
              <option value="">{t('Все статусы')}</option>
              {(scope === 'history' ? historyStatuses : active).map((value) => (
                <option key={value} value={value}>
                  {statuses()[value]}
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
      <section
        className="profile-card"
        aria-label={scope === 'history' ? t('История заказов') : t('Активные заказы')}
      >
        {loading ? (
          <p role="status">{t('Загружаем заказы…')}</p>
        ) : error ? (
          <>
            <ErrorMessage error={error} />
            <div className="proposal-actions">
              <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
                {t('Повторить загрузку')}
              </button>
              <Link className="text-link" href="/me/orders">
                {t('К списку заказов')}
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="profile-help" role="status">
              {t('Найдено заказов: ')}
              {data.total}
            </p>
            {data.items.length > 0 && (
              <div className="audit-list">
                {data.items.map((order) => (
                  <OrderCard key={order.id} order={order} />
                ))}
              </div>
            )}
            {!data.items.length && (
              <div className="portfolio-empty">
                <h2>
                  {data.total
                    ? t('На этой странице заказов нет')
                    : filtered
                      ? t('Заказов с таким статусом нет')
                      : scope === 'history'
                        ? t('История пока пуста')
                        : t('Активных заказов пока нет')}
                </h2>
                <p className="profile-help">
                  {data.total
                    ? t('Вернитесь на предыдущую страницу.')
                    : filtered
                      ? t('Выберите другой статус или покажите все заказы этого раздела.')
                      : scope === 'history'
                        ? t('Здесь сохраняются завершенные и отмененные заказы.')
                        : mode === 'customer'
                          ? t(
                              'Выберите исполнителя через отклик или приглашение, чтобы начать работу.',
                            )
                          : t(
                              'Заказ появится после принятия вашего отклика или приглашения заказчика.',
                            )}
                </p>
                <Link
                  className="text-link"
                  href={
                    data.total
                      ? buildOrderListUrl(mode, scope)
                      : filtered
                        ? buildOrderListUrl(mode, scope, 1, '')
                        : mode === 'customer'
                          ? '/me/projects'
                          : '/projects'
                  }
                >
                  {data.total
                    ? t('Первая страница')
                    : filtered
                      ? t('Показать все заказы')
                      : t('Перейти к проектам ↗')}
                </Link>
              </div>
            )}
            <Pagination
              data={data}
              href={(page) => buildOrderListUrl(mode, scope, page)}
              label={t('Страницы заказов')}
            />
          </>
        )}
      </section>
    </>
  );
}

export function OrderDetailsPage({ orderId, user }) {
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState('brief');
  const [tabRevision, setTabRevision] = useState(0);

  useEffect(() => {
    setTab('brief');
    setTabRevision(0);
  }, [orderId]);

  useEffect(() => {
    if (user.role !== 'CLIENT') {
      return;
    }

    let mounted = true;

    setOrder(null);
    setLoading(true);
    setError(null);
    api(`/orders/${encodeURIComponent(orderId)}`)
      .then((result) => {
        if (mounted) {
          setOrder(result.order);
        }
      })
      .catch((problem) => {
        if (mounted) {
          setError(problem);
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [orderId, user.id, user.role, attempt]);

  useRealtimeRefresh(
    user.role === 'CLIENT' ? ['orders'] : [],
    () => {
      api(`/orders/${encodeURIComponent(orderId)}`)
        .then((result) => setOrder(result.order))
        .catch(() => {});
    },
    { match: (detail) => !detail.orderId || detail.orderId === orderId },
  );

  if (user.role !== 'CLIENT') {
    return <ClientOnly />;
  }

  if (loading) {
    return (
      <div className="profile-card" role="status">
        {t('Загружаем заказ…')}
      </div>
    );
  }

  if (!order) {
    return (
      <section className="profile-card">
        <h1>{t('Не удалось открыть заказ')}</h1>
        <ErrorMessage error={error} />
        <div className="proposal-actions">
          {error?.status !== 404 && (
            <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
              {t('Повторить')}
            </button>
          )}
          <Link className="text-link" href="/me/orders">
            {t('К своим заказам')}
          </Link>
        </div>
      </section>
    );
  }

  const messages = {
    IN_PROGRESS: t('Исполнитель выполняет согласованное задание.'),
    SUBMITTED: t('Результат передан заказчику на проверку.'),
    REVISION_REQUESTED: t('Результат возвращен исполнителю на доработку.'),
    COMPLETED: t('Заказчик принял работу. Соглашение сохранено в истории.'),
    CANCELLED: t('Работа по заказу прекращена. Согласованные условия сохранены в истории.'),
  };
  const back = `/me/orders?mode=${order.participantMode}&scope=${historyStatuses.includes(order.status) ? 'history' : 'active'}`;

  async function refreshWork() {
    const result = await api(`/orders/${encodeURIComponent(orderId)}`);

    setOrder(result.order);
  }

  function selectTab(nextTab) {
    setTab(nextTab);
    setTabRevision((value) => value + 1);
    refreshWork().catch(() => {});
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1 className="project-title">{order.title}</h1>
        </div>
        <Link className="text-link" href={back}>
          {t('← К своим заказам')}
        </Link>
      </div>
      <OrderWorkPanel
        key={order.id}
        order={order}
        activeTab={tab}
        onChange={refreshWork}
        onOpenTab={selectTab}
        refreshRevision={tabRevision}
        renderLayout={({ actions, feedback, submissions, deadlines }) => (
          <div className="order-detail-layout">
            <section className="profile-card order-lead">
              <OrderBadges order={order} />
              <h2>{t('Состояние работы')}</h2>
              <p className="public-description">{messages[order.status]}</p>
              {order.isOverdue && (
                <p className="order-overdue-note">
                  {t('Согласованный срок истек. Заказ остается активным.')}
                </p>
              )}
              {order.lastSubmission && (
                <p className="profile-help">
                  {t('Последняя версия результата: ')}
                  {order.lastSubmission.version}
                  {t('. Передана ')}
                  {formatDate(order.lastSubmission.createdAt)}.
                </p>
              )}
              {order.pendingDeadlineRequest && (
                <p className="profile-help">
                  {order.pendingDeadlineRequest.isCurrent
                    ? t('Есть запрос изменения срока до')
                    : t(
                        'Прежний запрос изменения срока больше не актуален. Предлагалась дата',
                      )}{' '}
                  {formatDate(order.pendingDeadlineRequest.proposedDeadlineAt)}.
                </p>
              )}
              {actions}
              {feedback}
            </section>
            <aside className="profile-card project-summary order-summary">
              <p className="eyebrow">{t('Стоимость заказа')}</p>
              <p className="project-budget">{formatPrice(order.agreedPrice)}</p>
              <dl>
                <dt>{t('Текущий срок')}</dt>
                <dd>{formatDate(order.deadlineAt)}</dd>
                <dt>{t('Первоначальный срок')}</dt>
                <dd>{formatDate(order.initialDeadlineAt)}</dd>
                <dt>{t('Заказчик')}</dt>
                <dd>
                  <Link className="text-link" href={`/users/${order.customer.id}`}>
                    {order.customer.firstName} {order.customer.lastName}
                  </Link>
                </dd>
                <dt>{t('Исполнитель')}</dt>
                <dd>
                  <Link className="text-link" href={`/users/${order.freelancer.id}`}>
                    {order.freelancer.firstName} {order.freelancer.lastName}
                  </Link>
                </dd>
                <dt>{t('Создан')}</dt>
                <dd>{formatDate(order.createdAt)}</dd>
                {order.completedAt && (
                  <>
                    <dt>{t('Завершен')}</dt>
                    <dd>{formatDate(order.completedAt)}</dd>
                  </>
                )}
              </dl>
              <div className="project-owner-actions">
                <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
                  {t('Обновить')}
                </button>
                {(order.participantMode === 'customer' || order.project.status === 'OPEN') && (
                  <Link className="text-link" href={`/projects/${order.project.id}`}>
                    {t('Карточка проекта ↗')}
                  </Link>
                )}
              </div>
            </aside>
            <div className="profile-editor order-rest">
              <nav className="invitation-tabs order-tabs" aria-label={t('Разделы заказа')}>
                {[
                  ['brief', t('Задание')],
                  ['results', t('Результаты')],
                  ['deadlines', t('Сроки')],
                  ['events', t('События')],
                  ['feedback', t('Отзывы и жалоба')],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="text-button"
                    aria-pressed={tab === key}
                    onClick={() => selectTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              {tab === 'brief' && (
                <>
                  <section className="profile-card order-brief">
                    <h2>{t('Согласованное задание')}</h2>
                    <p className="public-description project-description-scroll">
                      {order.description}
                    </p>
                    <h3>{t('Файлы задания')}</h3>
                    {order.files.length ? (
                      <div className="attachment-list">
                        {order.files.map((file) => (
                          <FileLink key={file.id} file={file} privateFile />
                        ))}
                      </div>
                    ) : (
                      <p className="profile-help">{t('Вложений нет.')}</p>
                    )}
                  </section>
                  {order.cancellationReason && (
                    <section className="profile-card">
                      <h2>{t('Причина отмены')}</h2>
                      <p className="public-description">{order.cancellationReason}</p>
                      <p className="profile-help">
                        {order.cancelledBy === order.customer.id
                          ? t('Отменил заказчик')
                          : t('Отказался исполнитель')}{' '}
                        · {formatDate(order.cancelledAt)}
                      </p>
                    </section>
                  )}
                  <OrderHistoryPanel
                    key={`cancel-${order.id}`}
                    order={order}
                    onChange={refreshWork}
                    section="cancel"
                  />
                </>
              )}
              {tab === 'results' && submissions}
              {tab === 'deadlines' && deadlines}
              {tab === 'events' && (
                <OrderHistoryPanel
                  key={`events-${order.id}`}
                  order={order}
                  onChange={refreshWork}
                  section="events"
                />
              )}
              {tab === 'feedback' && (
                <>
                  <OrderReviews key={`reviews-${order.id}`} order={order} />
                  <OrderComplaint key={`complaint-${order.id}`} order={order} />
                </>
              )}
            </div>
          </div>
        )}
      />
    </>
  );
}
