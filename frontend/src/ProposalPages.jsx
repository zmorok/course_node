import { Link } from './Navigation.jsx';
import { uiMessage, t, locale, formatByn } from './i18n.js';
import { ErrorMessage, CharCounter } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { FileLink } from './PortfolioPanel.jsx';
import { Icon } from './Icon.jsx';

const getProposalStatusLabels = () => ({
  PENDING: t('Ожидает решения'),
  ACCEPTED: t('Принят'),
  REJECTED: t('Отклонен'),
  WITHDRAWN: t('Отозван'),
});
const reasons = () => ({
  AUTHOR_WITHDRAWN: t('Отозван исполнителем'),
  CUSTOMER_REJECTED: t('Отклонен заказчиком'),
  TERMS_CHANGED: t('Условия проекта изменились'),
  PROJECT_CANCELLED: t('Проект отменен'),
  OTHER_SOURCE_ACCEPTED: t('Выбран другой исполнитель'),
  TERMS_EXPIRED: t('Предложенный срок истек'),
});
const formatPrice = (value) => formatByn(value, t('Не указана'));
const formatDate = (value) =>
  new Date(value).toLocaleString(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Agreement({ order }) {
  return (
    <section className="proposal-agreement" aria-label={t('Согласованные условия заказа')}>
      <p className="eyebrow">
        {
          {
            IN_PROGRESS: t('Заказ в работе'),
            SUBMITTED: t('Результат на проверке'),
            REVISION_REQUESTED: t('Ожидается доработка'),
            COMPLETED: t('Заказ завершен'),
            CANCELLED: t('Заказ отменен'),
          }[order.status]
        }
      </p>
      <h3>{order.title}</h3>
      <p className="profile-help">{t('Условия и вложения зафиксированы при создании заказа.')}</p>
      <dl className="proposal-terms">
        <div>
          <dt>{t('Согласованная цена')}</dt>
          <dd>{formatPrice(order.agreedPrice)}</dd>
        </div>
        <div>
          <dt>{t('Согласованный срок')}</dt>
          <dd>{formatDate(order.initialDeadlineAt)}</dd>
        </div>
      </dl>
      <details>
        <summary>{t('Описание и файлы задания')}</summary>
        <p className="public-description">{order.description}</p>
        {order.files.length ? (
          <div className="attachment-list">
            {order.files.map((file) => (
              <FileLink key={file.id} file={file} privateFile />
            ))}
          </div>
        ) : (
          <p className="profile-help">{t('Вложений нет.')}</p>
        )}
      </details>
      <Link className="text-link order-agreement-link" href={`/orders/${order.id}`}>
        {t('Открыть заказ ↗')}
      </Link>
    </section>
  );
}

function ProposalCard({ proposal, onChange, compact = false, titleMode = 'project' }) {
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function decide(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const result = await api(`/proposals/${proposal.id}/${action}`, {
        method: 'POST',
        body: action === 'reject' && reason.trim() ? { reason } : {},
      });

      setAction(null);
      setReason('');
      onChange(result.proposal);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const choose = (kind) => {
    setAction(kind);
    setError(null);
  };

  const statusLabel = proposal.expired
    ? t('Срок истек')
    : getProposalStatusLabels()[proposal.status];

  const onProjectPage = titleMode === 'freelancer';
  const details = (
    <>
      <dl className="admin-user-meta complaint-item-meta">
        {!onProjectPage && (
          <div>
            <dt>{t('Проект:')}</dt>
            <dd>
              {proposal.project.status === 'OPEN' ? (
                <Link className="text-link" href={`/projects/${proposal.project.id}`}>
                  &quot;{proposal.project.title}&quot; ↗
                </Link>
              ) : (
                <>&quot;{proposal.project.title}&quot;</>
              )}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Исполнитель:')}</dt>
          <dd>
            <Link className="text-link" href={`/users/${proposal.freelancer.id}`}>
              {proposal.freelancer.firstName} {proposal.freelancer.lastName}
            </Link>
          </dd>
        </div>
        {!onProjectPage && (
          <div>
            <dt>{t('Заказчик:')}</dt>
            <dd>
              <Link className="text-link" href={`/users/${proposal.customer.id}`}>
                {proposal.customer.firstName} {proposal.customer.lastName}
              </Link>
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Дата отправки:')}</dt>
          <dd>{formatDate(proposal.createdAt)}</dd>
        </div>
        <div>
          <dt>{t('Предложенная цена:')}</dt>
          <dd>{formatPrice(proposal.offeredPrice)}</dd>
        </div>
        <div>
          <dt>{t('Предложенный срок:')}</dt>
          <dd>{formatDate(proposal.offeredDeadlineAt)}</dd>
        </div>
        {proposal.message && (
          <div className="admin-user-meta-block">
            <dt>{t('Сообщение:')}</dt>
            <dd className="public-description">{proposal.message}</dd>
          </div>
        )}
      </dl>
      {proposal.closureReason && (
        <p className="proposal-reason">
          {reasons()[proposal.closureReason] ?? proposal.closureReason}
        </p>
      )}
      {proposal.expired && (
        <p className="profile-help">
          {t(
            'Этот отклик уже нельзя принять. Исполнитель может отправить новый с актуальным сроком.',
          )}
        </p>
      )}
      {proposal.order && (
        <div className="proposal-actions">
          <Link className="text-link" href={`/orders/${proposal.order.id}`}>
            {t('Открыть заказ ↗')}
          </Link>
        </div>
      )}
      {!action && (
        <div className="proposal-actions">
          {proposal.canDecide && (
            <>
              <button disabled={busy} onClick={() => choose('accept')}>
                {t('Принять отклик ↗')}
              </button>
              <button className="secondary" disabled={busy} onClick={() => choose('reject')}>
                {t('Отклонить')}
              </button>
            </>
          )}
          {proposal.canWithdraw && (
            <button className="text-button" disabled={busy} onClick={() => choose('withdraw')}>
              {t('Отозвать отклик')}
            </button>
          )}
        </div>
      )}
      {action && (
        <form noValidate className="proposal-confirm" onSubmit={decide}>
          <fieldset disabled={busy}>
            {action === 'accept' ? (
              <>
                <h4>{t('Принять предложение?')}</h4>
                <p>
                  {t('Исполнитель: ')}
                  {proposal.freelancer.firstName} {proposal.freelancer.lastName}
                  {t('. Цена: ')}
                  {formatPrice(proposal.offeredPrice)}
                  {t('. Срок: ')}
                  {formatDate(proposal.offeredDeadlineAt)}.
                </p>
                <p>
                  {t(
                    'Будет создан заказ, проект перейдет в работу, остальные ожидающие предложения закроются.',
                  )}
                </p>
              </>
            ) : action === 'withdraw' ? (
              <p>
                {t(
                  'Отозвать предложение? Оно останется в истории, и вы сможете откликнуться снова.',
                )}
              </p>
            ) : (
              <div className="field">
                <label htmlFor={`reject-${proposal.id}`}>
                  {t('Причина отклонения (необязательно)')}
                </label>
                <textarea
                  id={`reject-${proposal.id}`}
                  className="textarea-fixed"
                  rows={3}
                  data-max-length={1000}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <CharCounter value={reason} max={1000} />
              </div>
            )}
            <div className="proposal-actions">
              <button type="submit">
                {busy
                  ? t('Сохраняем…')
                  : action === 'accept'
                    ? t('Подтвердить и создать заказ')
                    : action === 'reject'
                      ? t('Подтвердить отклонение')
                      : t('Подтвердить отзыв')}
              </button>
              <button type="button" className="secondary" onClick={() => setAction(null)}>
                {t('Назад')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <ErrorMessage error={error} />
    </>
  );

  if (compact) {
    const title =
      titleMode === 'freelancer'
        ? `${proposal.freelancer.firstName} ${proposal.freelancer.lastName}`
        : proposal.project.title;

    return (
      <details className="audit-item compact-entry-item offer-item">
        <summary className="audit-item-summary">
          <span className="audit-item-main">
            <span className="audit-item-title">{title}</span>
            <span
              className={`project-status status-${proposal.status.toLowerCase()} audit-item-badge`}
            >
              {statusLabel}
            </span>
          </span>
          <span className="audit-item-meta">
            <span className="compact-entry-price">{formatPrice(proposal.offeredPrice)}</span>
            <span className="audit-item-date">{formatDate(proposal.createdAt)}</span>
            <Icon name="chevron-down" className="audit-item-chevron" />
          </span>
        </summary>
        <div className="audit-item-body">{details}</div>
      </details>
    );
  }

  return (
    <article className="proposal-card">
      <div className="project-card-top">
        <span className={`project-status status-${proposal.status.toLowerCase()}`}>
          {statusLabel}
        </span>
        <span className="proposal-created">{formatDate(proposal.createdAt)}</span>
      </div>
      <h3>
        {proposal.project.status === 'OPEN' ? (
          <Link className="text-link" href={`/projects/${proposal.project.id}`}>
            {proposal.project.title}
          </Link>
        ) : (
          proposal.project.title
        )}
      </h3>
      {details}
    </article>
  );
}

function ProposalList({
  path,
  onChange,
  pendingOnly = false,
  compact = false,
  titleMode = 'project',
  revision,
}) {
  const [status, setStatus] = useState(pendingOnly ? 'PENDING' : '');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [completed, setCompleted] = useState(null);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError(null);

    const params = new URLSearchParams(path.includes('?') ? path.split('?')[1] : '');

    params.set('page', page);

    if (status) {
      params.set('status', status);
    }

    api(`${path.split('?')[0]}?${params}`)
      .then((result) => {
        if (active) {
          setData(result);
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
  }, [path, status, page, attempt, revision]);

  useRealtimeRefresh(['proposals'], () => {
    const params = new URLSearchParams(path.includes('?') ? path.split('?')[1] : '');

    params.set('page', page);

    if (status) {
      params.set('status', status);
    }

    api(`${path.split('?')[0]}?${params}`)
      .then((result) => setData(result))
      .catch(() => {});
  });

  function changed(proposal) {
    setCompleted(proposal);
    setAttempt((value) => value + 1);
    onChange?.(proposal);
  }

  return (
    <div className="proposal-list">
      {!pendingOnly && (
        <div className="proposal-toolbar">
          <div className="field">
            <label htmlFor="proposal-status">{t('Статус откликов')}</label>
            <select
              id="proposal-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('Все статусы')}</option>
              {Object.entries(getProposalStatusLabels()).map(([value, label]) => (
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
      )}
      {completed && (
        <p className="save-message" role="status">
          {completed.order
            ? t('Отклик принят. Заказ создан, проект в работе.')
            : completed.status === 'WITHDRAWN'
              ? t('Отклик отозван.')
              : t('Отклик отклонен.')}
        </p>
      )}
      {completed?.order && (loading || !data?.items.some((item) => item.id === completed.id)) && (
        <Agreement order={completed.order} />
      )}
      {loading ? (
        <p role="status">{t('Загружаем отклики…')}</p>
      ) : error ? (
        <>
          <ErrorMessage error={error} />
          <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить загрузку')}
          </button>
        </>
      ) : (
        <>
          {!data.items.length && (
            <p className="portfolio-empty">
              {data.total
                ? t('На этой странице откликов нет. Вернитесь назад.')
                : pendingOnly
                  ? t('Ожидающих откликов нет.')
                  : t('Откликов пока нет. Здесь появятся предложения и история решений.')}
            </p>
          )}
          {compact
            ? data.items.length > 0 && (
                <div className="audit-list">
                  {data.items.map((proposal) => (
                    <ProposalCard
                      key={proposal.id}
                      proposal={proposal}
                      onChange={changed}
                      compact
                      titleMode={titleMode}
                    />
                  ))}
                </div>
              )
            : data.items.map((proposal) => (
                <ProposalCard key={proposal.id} proposal={proposal} onChange={changed} />
              ))}
          {data.total > 0 && (
            <nav className="project-pagination" aria-label={t('Страницы откликов')}>
              {page > 1 && (
                <button className="text-button" onClick={() => setPage(page - 1)}>
                  {t('← Назад')}
                </button>
              )}
              <span>
                {t('Страница ')}
                {data.page}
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
    </div>
  );
}

export function ProjectProposals({ project, user, onProjectChange }) {
  const [pending, setPending] = useState(null);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState({ message: '', offeredPrice: '', offeredDeadlineAt: '' });
  const eligible = user?.role === 'CLIENT' && !project.isOwn && project.status === 'OPEN';

  useEffect(() => {
    if (!eligible) {
      return;
    }

    let active = true;

    setLoading(true);
    setChecked(false);
    setError(null);
    api(`/me/proposals?projectId=${project.id}&status=PENDING&pageSize=1`)
      .then((data) => {
        if (active) {
          setPending(data.items[0] ?? null);
          setChecked(true);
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
  }, [project.id, user?.id, eligible, attempt]);

  useRealtimeRefresh(
    eligible ? ['proposals', 'projects'] : [],
    () => {
      api(`/me/proposals?projectId=${project.id}&status=PENDING&pageSize=1`)
        .then((result) => {
          setPending(result.items[0] ?? null);
          setChecked(true);
        })
        .catch(() => {});
    },
    { match: (detail) => !detail.projectId || detail.projectId === project.id },
  );

  if (project.isOwn && user?.role === 'CLIENT') {
    return (
      <section className="profile-card">
        <h2>{t('Отклики на проект')}</h2>
        <ProposalList
          path={`/projects/${project.id}/proposals`}
          revision={project.status}
          compact
          titleMode="freelancer"
          onChange={(proposal) => {
            if (proposal.order) {
              onProjectChange();
            }
          }}
        />
      </section>
    );
  }

  if (!user && project.status === 'OPEN') {
    return (
      <section className="profile-card">
        <h2>{t('Готовы взяться за проект?')}</h2>
        <p className="profile-help">{t('Войдите в аккаунт, чтобы предложить свои условия.')}</p>
        <Link
          className="text-link"
          href={`/?returnTo=${encodeURIComponent(`/projects/${project.id}`)}`}
        >
          {t('Войти или зарегистрироваться ↗')}
        </Link>
      </section>
    );
  }

  if (!eligible) {
    return null;
  }

  async function send(event) {
    event.preventDefault();

    if (!Number.isFinite(new Date(draft.offeredDeadlineAt).getTime())) {
      setError({ message: uiMessage('Укажите дату и время выполнения.') });

      return;
    }

    setBusy(true);
    setError(null);
    setMessage('');

    try {
      const result = await api(`/projects/${project.id}/proposals`, {
        method: 'POST',
        body: {
          message: draft.message,
          offeredPrice: draft.offeredPrice || null,
          offeredDeadlineAt: new Date(draft.offeredDeadlineAt).toISOString(),
        },
      });

      setPending(result.proposal);
      setDraft({ message: '', offeredPrice: '', offeredDeadlineAt: '' });
      setMessage(uiMessage('Отклик отправлен заказчику.'));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="profile-card">
      <h2>{t('Откликнуться на проект')}</h2>
      {loading ? (
        <p role="status">{t('Проверяем ваши отклики…')}</p>
      ) : pending && !pending.expired ? (
        <ProposalCard
          proposal={pending}
          onChange={(value) => {
            setPending(value.status === 'PENDING' ? value : null);
            setMessage(uiMessage('Отклик отозван. Можно отправить новое предложение.'));
          }}
        />
      ) : (
        checked && (
          <form noValidate className="proposal-form" onSubmit={send}>
            <fieldset disabled={busy}>
              <div className="field">
                <label htmlFor="proposal-message">{t('Сопроводительное сообщение')}</label>
                <textarea
                  id="proposal-message"
                  className="textarea-fixed"
                  required
                  data-max-length={5000}
                  rows={4}
                  value={draft.message}
                  onChange={(event) => setDraft({ ...draft, message: event.target.value })}
                />
                <CharCounter value={draft.message} max={5000} />
              </div>
              <div className="profile-fields">
                <div className="field">
                  <label htmlFor="proposal-price">{t('Предлагаемая цена (необязательно)')}</label>
                  <input
                    id="proposal-price"
                    type="number"
                    min="0.01"
                    max="9999999999.99"
                    step="0.01"
                    value={draft.offeredPrice}
                    onChange={(event) => setDraft({ ...draft, offeredPrice: event.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="proposal-deadline">{t('Предлагаемый срок')}</label>
                  <input
                    id="proposal-deadline"
                    type="datetime-local"
                    required
                    value={draft.offeredDeadlineAt}
                    onChange={(event) =>
                      setDraft({ ...draft, offeredDeadlineAt: event.target.value })
                    }
                  />
                </div>
              </div>
              <button type="submit">{busy ? t('Отправляем…') : t('Отправить отклик ↗')}</button>
            </fieldset>
          </form>
        )
      )}
      <ErrorMessage error={error} />
      {error && !pending && (
        <button className="text-button" onClick={() => setAttempt((value) => value + 1)}>
          {t('Проверить состояние и продолжить')}
        </button>
      )}
      <p className="save-message" role="status">
        {t(message)}
      </p>
      <Link className="text-link" href="/me/proposals">
        {t('История моих откликов ↗')}
      </Link>
    </section>
  );
}

export function OwnProposalsPage({ user }) {
  if (user.role !== 'CLIENT') {
    return (
      <section className="profile-card">
        <h1>{t('Отклики доступны клиенту')}</h1>
        <Link className="text-link" href="/projects">
          {t('Перейти в каталог')}
        </Link>
      </section>
    );
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои отклики')}</h1>
        </div>
        <Link className="button-link" href="/projects">
          {t('Найти проект ↗')}
        </Link>
      </div>
      <section className="profile-card">
        <ProposalList path="/me/proposals" compact />
      </section>
    </>
  );
}
