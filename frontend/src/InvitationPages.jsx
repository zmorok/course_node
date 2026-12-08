import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale, formatByn } from './i18n.js';
import { ErrorMessage, CharCounter } from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { Agreement } from './ProposalPages.jsx';
import { Icon } from './Icon.jsx';
import {
  normalizeMoneyInput,
  setControlError,
  clearControlError,
  MIN_DATE_YEAR,
  MAX_DATE_YEAR,
  MIN_DATETIME_LOCAL,
  MAX_DATETIME_LOCAL,
} from './formValidation.js';

const getInvitationStatusLabels = () => ({
  PENDING: t('Ожидает ответа'),
  ACCEPTED: t('Принято'),
  DECLINED: t('Отклонено'),
  EXPIRED: t('Закрыто'),
});
const reasons = () => ({
  RECIPIENT_DECLINED: t('Исполнитель отклонил приглашение'),
  TERMS_CHANGED: t('Условия проекта изменились'),
  PROJECT_CANCELLED: t('Проект отменен'),
  OTHER_SOURCE_ACCEPTED: t('На проект выбран исполнитель'),
  TERMS_EXPIRED: t('Предложенный срок работы истек'),
  TIME_EXPIRED: t('Срок ответа истек'),
});
const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString(locale(), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : t('Не ограничен');
const formatPrice = (value) => formatByn(value, t('Не указана'));
const localDate = (value) =>
  value
    ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : '';

export function InvitationComposer({ profile, user }) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [draft, setDraft] = useState({
    projectId: '',
    message: '',
    offeredPrice: '',
    offeredDeadlineAt: '',
    expiresAt: '',
  });
  const eligible = user?.role === 'CLIENT' && user.id !== profile.id;

  useEffect(() => {
    if (!eligible) {
      return;
    }

    let active = true;

    setLoading(true);
    setLoadError(null);
    api(`/freelancers/${profile.id}/projects`)
      .then((result) => {
        if (active) {
          setProjects(result.projects);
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
  }, [profile.id, user?.id, eligible, attempt]);

  if (!user) {
    return (
      <section className="profile-card">
        <h2>{t('Предложите совместную работу')}</h2>
        <p className="profile-help">
          {t('Войдите, чтобы пригласить специалиста в свой открытый проект.')}
        </p>
        <Link
          className="text-link"
          href={`/?returnTo=${encodeURIComponent(`/users/${profile.id}`)}`}
        >
          {t('Войти в аккаунт')}
        </Link>
      </section>
    );
  }

  if (!eligible) {
    return null;
  }

  if (!open) {
    return (
      <section className="profile-card invitation-entry">
        <div>
          <h2>{t('Пригласить в проект')}</h2>
          <p className="profile-help">
            {t(
              'Предложите специалисту задание, цену и срок. Заказ появится после принятия приглашения исполнителем.',
            )}
          </p>
        </div>
        <button onClick={() => setOpen(true)}>{t('Пригласить в проект')}</button>
      </section>
    );
  }

  async function send(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const deadlineInput = form.querySelector('#invitation-deadline');
    const expiresInput = form.querySelector('#invitation-expires');
    const offeredDate = new Date(draft.offeredDeadlineAt);
    const expiresDate = draft.expiresAt ? new Date(draft.expiresAt) : null;

    if (deadlineInput) {
      clearControlError(deadlineInput);
    }

    if (expiresInput) {
      clearControlError(expiresInput);
    }

    const reportFieldError = (input, message) => {
      if (input) {
        setControlError(input, message);
        input.focus({ preventScroll: false });
      } else {
        setError({ message });
      }
    };

    const dateChecks = [
      { date: offeredDate, input: deadlineInput },
      ...(expiresDate ? [{ date: expiresDate, input: expiresInput }] : []),
    ];

    for (const check of dateChecks) {
      if (!Number.isFinite(check.date.getTime())) {
        reportFieldError(
          check.input,
          uiMessage('Введите корректную дату и время (максимальный год: {0})', [MAX_DATE_YEAR]),
        );

        return;
      }

      const year = check.date.getUTCFullYear();

      if (year > MAX_DATE_YEAR) {
        reportFieldError(
          check.input,
          uiMessage('Дата не может быть позже {0} года', [MAX_DATE_YEAR]),
        );

        return;
      }

      if (year < MIN_DATE_YEAR) {
        reportFieldError(
          check.input,
          uiMessage('Дата не может быть раньше {0} года', [MIN_DATE_YEAR]),
        );

        return;
      }
    }

    if (expiresDate && expiresDate.getTime() > offeredDate.getTime()) {
      reportFieldError(
        expiresInput,
        uiMessage('Срок действия приглашения не может быть позже срока выполнения'),
      );

      return;
    }

    setBusy(true);
    setError(null);

    try {
      await api(`/projects/${draft.projectId}/invitations`, {
        method: 'POST',
        body: {
          freelancerId: profile.id,
          message: draft.message,
          offeredPrice: normalizeMoneyInput(draft.offeredPrice) || null,
          offeredDeadlineAt: new Date(draft.offeredDeadlineAt).toISOString(),
          expiresAt: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null,
        },
      });
      setSent(true);
      setAttempt((value) => value + 1);
      setDraft({
        ...draft,
        projectId: '',
        message: '',
        offeredPrice: '',
        offeredDeadlineAt: '',
        expiresAt: '',
      });
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  function choose(projectId) {
    const project = projects.find((item) => item.id === projectId);

    setSent(false);
    setDraft({
      ...draft,
      projectId,
      offeredPrice: project?.budget ?? '',
      offeredDeadlineAt:
        project?.desiredDeadlineAt && new Date(project.desiredDeadlineAt) > new Date()
          ? localDate(project.desiredDeadlineAt)
          : '',
    });
  }

  return (
    <section className="profile-card">
      <div className="portfolio-heading">
        <div>
          <h2>{t('Пригласить в проект')}</h2>
        </div>
        <button className="text-button" onClick={() => setOpen(false)}>
          {t('Закрыть')}
        </button>
      </div>
      <p className="profile-help">
        {t(
          'Предложите специалисту задание, цену и срок. Заказ появится после принятия приглашения исполнителем.',
        )}
      </p>
      {sent && (
        <p className="save-message" role="status">
          {t('Приглашение отправлено. Ответ появится в разделе "Приглашения".')}
        </p>
      )}
      {loading ? (
        <p role="status">{t('Загружаем ваши открытые проекты…')}</p>
      ) : loadError ? (
        <>
          <ErrorMessage error={loadError} />
          <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить загрузку')}
          </button>
        </>
      ) : projects.length ? (
        <form noValidate className="proposal-form" onSubmit={send}>
          <fieldset disabled={busy}>
            <div className="field">
              <label htmlFor="invitation-project">{t('Ваш открытый проект')}</label>
              <select
                id="invitation-project"
                required
                value={draft.projectId}
                onChange={(event) => choose(event.target.value)}
              >
                <option value="">{t('Выберите проект')}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="invitation-message">{t('Сообщение исполнителю')}</label>
              <textarea
                id="invitation-message"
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
                <label htmlFor="invitation-price">{t('Предлагаемая цена (необязательно)')}</label>
                <input
                  id="invitation-price"
                  type="number"
                  min="0.01"
                  max="9999999999.99"
                  step="0.01"
                  value={draft.offeredPrice}
                  onChange={(event) => setDraft({ ...draft, offeredPrice: event.target.value })}
                />
                <small>{t('Пустое поле означает, что цена не указана.')}</small>
              </div>
              <div className="field">
                <label htmlFor="invitation-deadline">{t('Срок выполнения работы')}</label>
                <input
                  id="invitation-deadline"
                  type="datetime-local"
                  min={MIN_DATETIME_LOCAL}
                  max={MAX_DATETIME_LOCAL}
                  required
                  value={draft.offeredDeadlineAt}
                  onChange={(event) => {
                    const nextDeadline = event.target.value;
                    const expiresInput =
                      event.currentTarget.form?.querySelector('#invitation-expires');

                    if (
                      expiresInput &&
                      (!draft.expiresAt ||
                        new Date(draft.expiresAt).getTime() <= new Date(nextDeadline).getTime())
                    ) {
                      clearControlError(expiresInput);
                    }

                    setDraft({ ...draft, offeredDeadlineAt: nextDeadline });
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="invitation-expires">{t('Ответить до (необязательно)')}</label>
                <input
                  id="invitation-expires"
                  type="datetime-local"
                  min={MIN_DATETIME_LOCAL}
                  max={MAX_DATETIME_LOCAL}
                  value={draft.expiresAt}
                  onChange={(event) => {
                    const nextExpires = event.target.value;

                    if (
                      !nextExpires ||
                      !draft.offeredDeadlineAt ||
                      new Date(nextExpires).getTime() <= new Date(draft.offeredDeadlineAt).getTime()
                    ) {
                      clearControlError(event.currentTarget);
                    }

                    setDraft({ ...draft, expiresAt: nextExpires });
                  }}
                />
                <small>{t('Оставьте пустым, чтобы не ограничивать время ответа отдельно.')}</small>
              </div>
            </div>
            <button type="submit">{busy ? t('Отправляем…') : t('Отправить приглашение')}</button>
          </fieldset>
        </form>
      ) : (
        <p className="portfolio-empty">
          {t(
            'Нет доступных проектов: опубликуйте задание или дождитесь ответа на уже отправленное приглашение.',
          )}
        </p>
      )}
      <ErrorMessage error={error} />
      <div className="proposal-actions">
        <Link className="text-link" href="/me/invitations?box=sent">
          {t('Отправленные приглашения')}
        </Link>
        <Link className="text-link" href="/projects/new">
          {t('Создать проект')}
        </Link>
      </div>
    </section>
  );
}

function InvitationCard({ invitation, onChange, compact = false, titleMode = 'project' }) {
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function decide(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const result = await api(`/invitations/${invitation.id}/${action}`, {
        method: 'POST',
        body: action === 'decline' && reason.trim() ? { reason } : {},
      });

      setAction(null);
      onChange(result.invitation);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const statusLabel = invitation.expired
    ? t('Срок истек')
    : getInvitationStatusLabels()[invitation.status];

  const onProjectPage = titleMode === 'freelancer';
  const details = (
    <>
      <dl className="admin-user-meta complaint-item-meta">
        {!onProjectPage && (
          <div>
            <dt>{t('Проект:')}</dt>
            <dd>
              {invitation.project.status === 'OPEN' ? (
                <Link className="text-link" href={`/projects/${invitation.project.id}`}>
                  &quot;{invitation.project.title}&quot;
                </Link>
              ) : (
                <>&quot;{invitation.project.title}&quot;</>
              )}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Исполнитель:')}</dt>
          <dd>
            <Link className="text-link" href={`/users/${invitation.freelancer.id}`}>
              {invitation.freelancer.firstName} {invitation.freelancer.lastName}
            </Link>
          </dd>
        </div>
        {!onProjectPage && (
          <div>
            <dt>{t('Заказчик:')}</dt>
            <dd>
              <Link className="text-link" href={`/users/${invitation.customer.id}`}>
                {invitation.customer.firstName} {invitation.customer.lastName}
              </Link>
            </dd>
          </div>
        )}
        <div>
          <dt>{t('Дата отправки:')}</dt>
          <dd>{formatDate(invitation.createdAt)}</dd>
        </div>
        <div>
          <dt>{t('Предложенная цена:')}</dt>
          <dd>{formatPrice(invitation.offeredPrice)}</dd>
        </div>
        <div>
          <dt>{t('Срок работы:')}</dt>
          <dd>{formatDate(invitation.offeredDeadlineAt)}</dd>
        </div>
        <div>
          <dt>{t('Срок ответа:')}</dt>
          <dd>{formatDate(invitation.expiresAt)}</dd>
        </div>
        {invitation.message && (
          <div className="admin-user-meta-block">
            <dt>{t('Сообщение:')}</dt>
            <dd className="public-description">{invitation.message}</dd>
          </div>
        )}
      </dl>
      {invitation.closureReason && (
        <p className="proposal-reason">
          {reasons()[invitation.closureReason] ?? invitation.closureReason}
        </p>
      )}
      {invitation.expired && (
        <p className="profile-help">
          {t('Срок истек. Для начала работы потребуется новое приглашение.')}
        </p>
      )}
      {invitation.order && (
        <div className="proposal-actions">
          <Link className="text-link" href={`/orders/${invitation.order.id}`}>
            {t('Открыть заказ')}
          </Link>
        </div>
      )}
      {!action && invitation.canRespond && (
        <div className="proposal-actions">
          <button
            onClick={() => {
              setAction('accept');
              setError(null);
            }}
          >
            {t('Принять приглашение')}
          </button>
          <button
            className="secondary"
            onClick={() => {
              setAction('decline');
              setError(null);
            }}
          >
            {t('Отклонить приглашение')}
          </button>
        </div>
      )}
      {action && (
        <form noValidate className="proposal-confirm" onSubmit={decide}>
          <fieldset disabled={busy}>
            {action === 'accept' ? (
              <>
                <h4>{t('Принять приглашение?')}</h4>
                <p>
                  {t('Цена: ')}
                  {formatPrice(invitation.offeredPrice)}
                  {t('. Срок работы: ')}
                  {formatDate(invitation.offeredDeadlineAt)}.
                </p>
                <p>
                  {t(
                    'Будет создан заказ между вами и заказчиком. Проект перейдет в работу, остальные ожидающие предложения закроются.',
                  )}
                </p>
              </>
            ) : (
              <div className="field">
                <label htmlFor={`decline-${invitation.id}`}>
                  {t('Причина отказа (необязательно)')}
                </label>
                <textarea
                  id={`decline-${invitation.id}`}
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
                    ? t('Принять и создать заказ')
                    : t('Подтвердить отказ')}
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
        ? `${invitation.freelancer.firstName} ${invitation.freelancer.lastName}`
        : invitation.project.title;

    return (
      <details className="audit-item compact-entry-item offer-item">
        <summary className="audit-item-summary">
          <span className="audit-item-main">
            <span className="audit-item-title">{title}</span>
            <span
              className={`project-status status-${invitation.status.toLowerCase()} audit-item-badge`}
            >
              {statusLabel}
            </span>
          </span>
          <span className="audit-item-meta">
            <span className="compact-entry-price">{formatPrice(invitation.offeredPrice)}</span>
            <span className="audit-item-date">{formatDate(invitation.createdAt)}</span>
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
        <span className={`project-status status-${invitation.status.toLowerCase()}`}>
          {statusLabel}
        </span>
        <span className="proposal-created">{formatDate(invitation.createdAt)}</span>
      </div>
      <h3>
        {invitation.project.status === 'OPEN' ? (
          <Link className="text-link" href={`/projects/${invitation.project.id}`}>
            {invitation.project.title}
          </Link>
        ) : (
          invitation.project.title
        )}
      </h3>
      {details}
    </article>
  );
}

export function InvitationList({ path, compact = false, titleMode = 'project', revision }) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [completed, setCompleted] = useState(null);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError(null);

    const params = new URLSearchParams(path.split('?')[1] ?? '');

    if (status) {
      params.set('status', status);
    }

    params.set('page', page);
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

  useRealtimeRefresh(['invitations'], () => {
    const params = new URLSearchParams(path.split('?')[1] ?? '');

    if (status) {
      params.set('status', status);
    }

    params.set('page', page);
    api(`${path.split('?')[0]}?${params}`)
      .then((result) => setData(result))
      .catch(() => {});
  });

  return (
    <div className="proposal-list">
      <div className="proposal-toolbar">
        <div className="field">
          <label htmlFor="invitation-status">{t('Статус приглашений')}</label>
          <select
            id="invitation-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('Все статусы')}</option>
            {Object.entries(getInvitationStatusLabels()).map(([value, label]) => (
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
      {completed && (
        <p className="save-message" role="status">
          {completed.order ? t('Приглашение принято. Заказ создан.') : t('Приглашение отклонено.')}
        </p>
      )}
      {completed?.order && (loading || !data?.items.some((row) => row.id === completed.id)) && (
        <Agreement order={completed.order} />
      )}
      {loading ? (
        <p role="status">{t('Загружаем приглашения…')}</p>
      ) : error ? (
        <>
          <ErrorMessage error={error} />
          <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить')}
          </button>
        </>
      ) : (
        <>
          {!data.items.length && (
            <p className="portfolio-empty">
              {data.total
                ? t('На этой странице приглашений нет. Вернитесь назад.')
                : t('Приглашений пока нет. Здесь появятся предложения и ответы на них.')}
            </p>
          )}
          {compact
            ? data.items.length > 0 && (
                <div className="audit-list">
                  {data.items.map((invitation) => (
                    <InvitationCard
                      key={invitation.id}
                      invitation={invitation}
                      compact
                      titleMode={titleMode}
                      onChange={(value) => {
                        setCompleted(value);
                        setAttempt((attempt) => attempt + 1);
                      }}
                    />
                  ))}
                </div>
              )
            : data.items.map((invitation) => (
                <InvitationCard
                  key={invitation.id}
                  invitation={invitation}
                  onChange={(value) => {
                    setCompleted(value);
                    setAttempt((attempt) => attempt + 1);
                  }}
                />
              ))}
          {data.total > 0 && (
            <nav className="project-pagination" aria-label={t('Страницы приглашений')}>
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

export function OwnInvitationsPage({ user }) {
  if (user.role !== 'CLIENT') {
    return (
      <section className="profile-card">
        <h1>{t('Приглашения доступны клиенту')}</h1>
        <Link className="text-link" href="/freelancers">
          {t('Найти исполнителя')}
        </Link>
      </section>
    );
  }

  const box = new URLSearchParams(getLocation().search).get('box') ?? 'incoming';

  if (!['incoming', 'sent'].includes(box)) {
    return (
      <section className="profile-card">
        <h1>{t('Неизвестный список приглашений')}</h1>
        <Link className="text-link" href="/me/invitations">
          {t('К входящим')}
        </Link>
      </section>
    );
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Мои приглашения')}</h1>
        </div>
        <Link className="button-link" href="/freelancers">
          {t('Найти исполнителя')}
        </Link>
      </div>
      <section className="profile-card">
        <nav className="invitation-tabs" aria-label={t('Списки приглашений')}>
          <Link href="/me/invitations" aria-current={box === 'incoming' ? 'page' : undefined}>
            {t('Входящие')}
          </Link>
          <Link href="/me/invitations?box=sent" aria-current={box === 'sent' ? 'page' : undefined}>
            {t('Отправленные')}
          </Link>
        </nav>
        <InvitationList key={box} path={`/me/invitations?box=${box}`} compact />
      </section>
    </>
  );
}
