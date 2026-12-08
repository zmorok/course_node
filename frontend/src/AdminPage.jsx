import { navigate, getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale, formatByn } from './i18n.js';
import { StatusBadge } from './Ui.jsx';
import { ErrorMessage, useRemote, RemoteState, Pages, listPage, CharCounter } from './Ui.jsx';

export { ErrorMessage, useRemote, RemoteState, Pages, listPage } from './Ui.jsx';

import { AdminAccountEditor } from './AdminAccountEditor.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { FileLink } from './PortfolioPanel.jsx';
import { Icon } from './Icon.jsx';
import {
  clearFormErrors,
  setControlError,
  clearControlError,
  MIN_DATETIME_LOCAL,
  MAX_DATETIME_LOCAL,
} from './formValidation.js';

const formatDate = (value) => (value ? new Date(value).toLocaleString(locale()) : '–');
const formatDateMinutes = (value) =>
  value
    ? new Date(value).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })
    : '–';
// Зарезервировано для будущей доработки (диплом): карточный стиль вложений (attachment-preview-list + FileLink preview).
// Переключите на true, чтобы вернуть интерактивные карточки вложений.
const useAttachmentPreviewCards = false;
const statuses = () => ({
  NEW: t('Новая'),
  IN_REVIEW: t('На рассмотрении'),
  RESOLVED: t('Рассмотрена'),
  REJECTED: t('Отклонена'),
});
const actionNames = () => ({
  WARNING: t('Предупреждение'),
  TEMPORARY_BLOCK: t('Временная блокировка'),
  PERMANENT_BLOCK: t('Постоянная блокировка'),
  REJECT: t('Отказ'),
});
const orderStatuses = () => ({
  IN_PROGRESS: t('В работе'),
  SUBMITTED: t('На проверке'),
  REVISION_REQUESTED: t('На доработке'),
  COMPLETED: t('Завершен'),
  CANCELLED: t('Отменен'),
  OPEN: t('Открыт'),
  DRAFT: t('Черновик'),
});
const submissionStatuses = () => ({
  SUBMITTED: t('На проверке'),
  REVISION_REQUESTED: t('На доработке'),
  ACCEPTED: t('Принята'),
  CANCELLED: t('Закрыта'),
});
const deadlineStatuses = () => ({
  PENDING: t('Ожидает решения'),
  APPROVED: t('Одобрен'),
  REJECTED: t('Отклонен'),
  EXPIRED: t('Закрыт'),
});
const reasonNames = () => ({
  ORDER_SUBMITTED: t('Результат передан на проверку'),
  ORDER_COMPLETED: t('Заказ завершен'),
  ORDER_CANCELLED: t('Заказ отменен'),
  TIME_EXPIRED: t('Предложенный срок истек'),
  DEADLINE_CHANGED: t('Исходный срок изменился'),
});
const reasonText = (value) => reasonNames()[value] ?? value;
const name = (user) => `${user.firstName} ${user.lastName}`;
const formatMoney = (value, emptyLabel) => formatByn(value, emptyLabel);

function AdminAvatar({ user, className }) {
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
    <div className={className} aria-hidden="true">
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <>
          {user.firstName.slice(0, 1)}
          {user.lastName.slice(0, 1)}
        </>
      )}
    </div>
  );
}

function useCommand(onSaved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);

  async function run(path, body, success) {
    setBusy(true);
    setError(null);
    setMessage('');

    let saved = false;

    try {
      await api(path, { method: 'POST', body });
      saved = true;
      await onSaved();
      setMessage(success);
      setVersion((value) => value + 1);

      return true;
    } catch (problem) {
      setError(
        saved
          ? {
              message: uiMessage(
                'Решение сохранено, но данные не удалось обновить. Обновите страницу.',
              ),
            }
          : problem,
      );

      return false;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, error, message, version };
}

export function FilterForm({ path, fields, advancedFields = [], extraParams = null }) {
  const search = getLocation().search;
  const params = new URLSearchParams(search);
  const [expanded, setExpanded] = useState(false);
  const hasAdvancedActive = advancedFields.some(([key]) => Boolean(params.get(key)));
  const resetHref = extraParams ? `${path}?${new URLSearchParams(extraParams)}` : path;

  function renderField([key, label, options, type, placeholder, emptyLabel]) {
    const value =
      params.get(key) ?? (key === 'sort' ? 'newest' : key === 'assignment' ? 'all' : '');
    const isUuidField = [
      'id',
      'orderId',
      'projectId',
      'categoryId',
      'userId',
      'assignedAdminId',
      'actorId',
      'entityId',
    ].includes(key);
    const local =
      type === 'datetime-local' && Number.isFinite(Date.parse(value))
        ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16)
        : type === 'datetime-local'
          ? ''
          : value;

    return (
      <div className="field" key={key}>
        <label htmlFor={`admin-${key}`}>{label}</label>
        {options ? (
          <select id={`admin-${key}`} name={key} defaultValue={value}>
            <option value="">{emptyLabel ?? t('Все')}</option>
            {options.map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`admin-${key}`}
            name={key}
            type={type ?? 'text'}
            min={type === 'datetime-local' ? MIN_DATETIME_LOCAL : undefined}
            max={type === 'datetime-local' ? MAX_DATETIME_LOCAL : undefined}
            placeholder={placeholder}
            defaultValue={local}
            data-max-length={type === 'datetime-local' ? undefined : 100}
            pattern={
              isUuidField
                ? '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
                : undefined
            }
            data-pattern-message={isUuidField ? 'Ожидается UUID' : undefined}
            onInput={
              key === 'createdFrom' || key === 'createdTo'
                ? (event) => {
                    const form = event.currentTarget.form;
                    const fromVal = form?.querySelector('#admin-createdFrom')?.value;
                    const toInput = form?.querySelector('#admin-createdTo');

                    if (
                      toInput &&
                      (!fromVal ||
                        !toInput.value ||
                        new Date(fromVal).getTime() <= new Date(toInput.value).getTime())
                    ) {
                      clearControlError(toInput);
                    }
                  }
                : undefined
            }
          />
        )}
      </div>
    );
  }

  return (
    <form
      key={search}
      noValidate
      className="admin-filters"
      action={path}
      onSubmit={(event) => {
        event.preventDefault();

        const form = event.currentTarget;
        const fromInput = form.querySelector('#admin-createdFrom');
        const toInput = form.querySelector('#admin-createdTo');

        if (
          fromInput?.value &&
          toInput?.value &&
          new Date(fromInput.value).getTime() > new Date(toInput.value).getTime()
        ) {
          setControlError(toInput, uiMessage('Конец периода должен быть не раньше начала'));
          toInput.focus({ preventScroll: false });

          return;
        }

        if (toInput) {
          clearControlError(toInput);
        }

        const query = new URLSearchParams(new FormData(form));

        for (const [key, value] of [...query]) {
          if (!value) {
            query.delete(key);
          } else if (key === 'createdFrom' || key === 'createdTo') {
            query.set(key, new Date(value).toISOString());
          }
        }

        if (!query.has('sort') && params.get('sort')) {
          query.set('sort', params.get('sort'));
        }

        for (const [key, value] of Object.entries(extraParams ?? {})) {
          query.set(key, value);
        }

        navigate(`${path}?${query}`);
      }}
    >
      <h2 className="admin-filters-title">{t('Фильтры')}</h2>
      <button
        type="button"
        className="secondary filter-toggle"
        aria-expanded={expanded}
        aria-controls="admin-filter-fields"
        onClick={() => setExpanded((value) => !value)}
      >
        <Icon name="ellipsis-horizontal" />
        {t('Фильтры')}
        <Icon name="chevron-down" />
      </button>
      <div id="admin-filter-fields" className={`filter-fields${expanded ? ' is-open' : ''}`}>
        <div className="admin-filter-inputs">{fields.map(renderField)}</div>
        {advancedFields.length > 0 && (
          <details className="admin-filter-advanced" open={hasAdvancedActive}>
            <summary>{t('Дополнительные фильтры')}</summary>
            <div className="admin-filter-inputs">{advancedFields.map(renderField)}</div>
          </details>
        )}
        <div className="admin-filter-actions">
          <button className="secondary">{t('Применить фильтры')}</button>
          <Link
            className="text-link filter-reset"
            href={resetHref}
            onClick={(event) => clearFormErrors(event.currentTarget.closest('form'))}
          >
            {t('Сбросить')}
          </Link>
        </div>
      </div>
    </form>
  );
}

function UserLink({ user }) {
  return (
    <Link className="text-link" href={`/admin/users/${user.id}`}>
      {user.firstName ? name(user) : `@${user.username}`}
    </Link>
  );
}

function ComplaintSummary({ item }) {
  return (
    <details className="audit-item complaint-item">
      <summary className="audit-item-summary">
        <span className="audit-item-main">
          <span className="audit-item-title">{item.reason}</span>
          <StatusBadge status={item.status} labels={statuses()} />
        </span>
        <span className="audit-item-meta">
          <span className="audit-item-date">{formatDate(item.createdAt)}</span>
          <Icon name="chevron-down" className="audit-item-chevron" />
        </span>
      </summary>
      <div className="audit-item-body">
        <dl className="admin-user-meta complaint-item-meta">
          <div>
            <dt>{t('Заявитель:')}</dt>
            <dd>
              <UserLink user={item.reporter} />
            </dd>
          </div>
          <div>
            <dt>{t('Адресат:')}</dt>
            <dd>
              <UserLink user={item.target} />
            </dd>
          </div>
          <div>
            <dt>{t('Заказ:')}</dt>
            <dd>&quot;{item.order.title}&quot;</dd>
          </div>
          <div>
            <dt>{t('Дата подачи:')}</dt>
            <dd>{formatDate(item.createdAt)}</dd>
          </div>
          <div>
            <dt>{t('Кому назначена:')}</dt>
            <dd>
              {item.assignedAdmin ? <UserLink user={item.assignedAdmin} /> : t('не назначено')}
            </dd>
          </div>
        </dl>
        <Link className="text-link" href={`/admin/complaints/${item.id}`}>
          {t('Разобрать жалобу')}
        </Link>
      </div>
    </details>
  );
}

function AdminList({ kind }) {
  const path = `/admin/${kind}`;
  const users = kind === 'users';
  const params = new URLSearchParams(getLocation().search);
  const query = params.toString();
  const remote = useRemote(query ? `${path}?${query}` : path);
  const fields = users
    ? [
        ['search', t('Имя, логин или email'), null, 'text', t('Имя, @логин или email')],
        [
          'role',
          t('Роль'),
          [
            ['CLIENT', t('Клиент')],
            ['ADMIN', t('Администратор')],
          ],
        ],
        [
          'status',
          t('Состояние'),
          [
            ['ACTIVE', t('Активен')],
            ['BLOCKED', t('Заблокирован')],
          ],
        ],
        [
          'sort',
          t('Порядок'),
          [
            ['newest', t('Сначала новые')],
            ['name', t('По имени')],
          ],
        ],
      ]
    : [
        ['search', t('Поиск'), null, 'text', t('Причина, заказ, @логин или ID')],
        ['status', t('Статус'), Object.entries(statuses())],
        [
          'assignment',
          t('Назначение'),
          [
            ['all', t('Вся очередь')],
            ['mine', t('Назначены мне')],
            ['unassigned', t('Без обработчика')],
          ],
        ],
        ['createdFrom', t('Подана с'), null, 'datetime-local'],
        ['createdTo', t('Подана до'), null, 'datetime-local'],
      ];
  const advancedFields = users
    ? []
    : [
        ['reporter', t('Логин заявителя')],
        ['target', t('Логин адресата')],
        ['reason', t('Причина')],
        ['id', t('ID жалобы')],
        ['orderId', t('ID заказа')],
        ['projectId', t('ID проекта')],
        ['categoryId', t('ID категории проекта')],
        ['userId', t('Любая сторона: ID клиента')],
        ['assignedAdminId', t('ID администратора')],
      ];

  const locationSearch = getLocation().search;
  const complaintSort =
    new URLSearchParams(locationSearch).get('sort') === 'newest' ? 'newest' : 'oldest';

  function toggleComplaintSort() {
    const next = new URLSearchParams(locationSearch);

    if (complaintSort === 'newest') {
      next.delete('sort');
    } else {
      next.set('sort', 'newest');
    }

    next.delete('page');

    const qs = next.toString();

    navigate(qs ? `${path}?${qs}` : path);
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{users ? t('Пользователи') : t('Очередь жалоб')}</h1>
        </div>
        <button className="text-button" onClick={() => remote.reload().catch(() => {})}>
          {t('Обновить список')}
        </button>
      </div>
      <div className="admin-list-layout">
        <div className="admin-list-main">
          <RemoteState remote={remote}>
            {remote.data && (
              <section className="profile-card">
                <div className="admin-list-bar">
                  <p className="profile-help" role="status">
                    {t('Найдено: ')}
                    {remote.data.total}
                  </p>
                  {!users && (
                    <button type="button" className="text-button" onClick={toggleComplaintSort}>
                      {complaintSort === 'newest' ? t('Сначала новые ↓') : t('Сначала старые ↑')}
                    </button>
                  )}
                </div>
                {users ? (
                  <div className="admin-user-list">
                    {remote.data.items.map((item) => (
                      <article className="admin-user-row" key={item.id}>
                        <AdminAvatar user={item} className="admin-user-avatar" />
                        <div className="admin-user-info">
                          <div className="admin-user-top">
                            <h2>
                              <UserLink user={item} />
                            </h2>
                            <span className="project-status">
                              {item.role === 'ADMIN'
                                ? t('Администратор')
                                : item.status === 'BLOCKED'
                                  ? t('Заблокирован')
                                  : t('Клиент')}
                            </span>
                          </div>
                          <p className="profile-help">
                            @{item.username} · {item.email}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="audit-list">
                    {remote.data.items.map((item) => (
                      <ComplaintSummary item={item} key={item.id} />
                    ))}
                  </div>
                )}
                {!remote.data.items.length && (
                  <p className="portfolio-empty">{t('По выбранным фильтрам записей нет.')}</p>
                )}
                <Pages data={remote.data} onPage={listPage} />
              </section>
            )}
          </RemoteState>
        </div>
        <aside className="profile-card admin-filter-sidebar" aria-label={t('Фильтры')}>
          <FilterForm path={path} fields={fields} advancedFields={advancedFields} />
        </aside>
      </div>
    </>
  );
}

function SanctionFields({
  value,
  onChange,
  allowNone = false,
  permanentlyBlocked = false,
  prefix,
  label = t('Мера'),
}) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${prefix}-type`}>{label}</label>
        <select
          id={`${prefix}-type`}
          value={value.type}
          onChange={(event) => onChange({ ...value, type: event.target.value, expiresAt: '' })}
        >
          {allowNone && <option value="">{t('Без санкции')}</option>}
          {Object.entries(actionNames())
            .filter(
              ([key]) =>
                key !== 'REJECT' &&
                (!permanentlyBlocked || (key !== 'TEMPORARY_BLOCK' && key !== 'PERMANENT_BLOCK')),
            )
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </select>
        {permanentlyBlocked && (
          <small>
            {t('Аккаунт уже заблокирован навсегда. Чтобы изменить блокировку, сначала снимите её.')}
          </small>
        )}
      </div>
      {value.type && (
        <>
          <div className="field">
            <label htmlFor={`${prefix}-reason`}>{t('Обоснование санкции')}</label>
            <textarea
              id={`${prefix}-reason`}
              className="textarea-fixed"
              rows={3}
              required
              data-max-length={5000}
              value={value.reason}
              onChange={(event) => onChange({ ...value, reason: event.target.value })}
            />
            <CharCounter value={value.reason} max={5000} />
          </div>
          {value.type !== 'PERMANENT_BLOCK' && (
            <div className="field">
              <label htmlFor={`${prefix}-expiry`}>
                {value.type === 'TEMPORARY_BLOCK'
                  ? t('Действует до')
                  : t('Срок предупреждения (необязательно)')}
              </label>
              <input
                id={`${prefix}-expiry`}
                type="datetime-local"
                min={MIN_DATETIME_LOCAL}
                max={MAX_DATETIME_LOCAL}
                required={value.type === 'TEMPORARY_BLOCK'}
                value={value.expiresAt}
                onInput={(event) => onChange({ ...value, expiresAt: event.target.value })}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}

const actionBody = (value) => ({
  type: value.type,
  reason: value.reason,
  expiresAt:
    value.type === 'PERMANENT_BLOCK' || !value.expiresAt
      ? null
      : new Date(value.expiresAt).toISOString(),
});

function SanctionsHistory({ userId }) {
  const [page, setPage] = useState(1);
  const remote = useRemote(`/admin/users/${userId}/sanctions?page=${page}`);

  return (
    <section className="profile-card">
      <h2>{t('История санкций')}</h2>
      <RemoteState remote={remote}>
        {remote.data && (
          <>
            <p className="profile-help">
              {t('Записей: ')}
              {remote.data.total}
            </p>
            {remote.data.items.length > 0 && (
              <div className="audit-list">
                {remote.data.items.map((item) => (
                  <details className="audit-item compact-entry-item sanction-item" key={item.id}>
                    <summary className="audit-item-summary">
                      <span className="audit-item-main">
                        <span className="audit-item-title">{actionNames()[item.action_type]}</span>
                        {(item.action_type !== 'WARNING' || item.expires_at) && (
                          <span className="project-status audit-item-badge">
                            {item.current
                              ? item.action_type === 'PERMANENT_BLOCK'
                                ? t('Действует')
                                : t('Срок не истек')
                              : t('Не действует')}
                          </span>
                        )}
                      </span>
                      <span className="audit-item-meta">
                        <span className="audit-item-actor">
                          {item.first_name} {item.last_name}
                        </span>
                        <span className="audit-item-date">{formatDate(item.created_at)}</span>
                        <Icon name="chevron-down" className="audit-item-chevron" />
                      </span>
                    </summary>
                    <div className="audit-item-body">
                      <dl className="sanction-details">
                        <div>
                          <dt>{t('Дата выдачи:')}</dt>
                          <dd>{formatDate(item.created_at)}</dd>
                        </div>
                        <div>
                          <dt>{t('Конечный срок:')}</dt>
                          <dd>
                            {item.expires_at
                              ? `${formatDateMinutes(item.expires_at)}${new Date(item.expires_at) <= new Date() ? t(' · Истек') : ''}`
                              : t('Не указан')}
                          </dd>
                        </div>
                        <div>
                          <dt>{t('Кем выдано:')}</dt>
                          <dd>
                            {item.first_name} {item.last_name}
                          </dd>
                        </div>
                        <div className="sanction-details-full">
                          <dt>{t('Сообщение:')}</dt>
                          <dd className="public-description">{item.reason}</dd>
                        </div>
                      </dl>
                      {item.complaint_id && (
                        <div className="proposal-actions">
                          <Link
                            className="text-link"
                            href={`/admin/complaints/${item.complaint_id}`}
                          >
                            {t('Связанная жалоба')}
                          </Link>
                        </div>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            )}
            {!remote.data.total && <p className="portfolio-empty">{t('Санкций пока нет.')}</p>}
            <Pages data={remote.data} onPage={setPage} />
          </>
        )}
      </RemoteState>
    </section>
  );
}

function AdminUser({ id, currentAdminId }) {
  const remote = useRemote(`/admin/users/${id}`);
  const command = useCommand(remote.reload);
  const [draft, setDraft] = useState(null);
  const [unblock, setUnblock] = useState('');
  const [confirmUnblock, setConfirmUnblock] = useState(false);
  const user = remote.data?.user;

  return (
    <>
      <div className="profile-page-heading">
        <h1>{t('Карточка пользователя')}</h1>
        <Link className="text-link" href="/admin/users">
          {t('← Пользователи')}
        </Link>
      </div>
      <RemoteState remote={remote}>
        {user && (
          <>
            <section className="profile-card order-controls">
              <div className="admin-user-card-header">
                <div className="admin-user-card-details">
                  <h2>{name(user)}</h2>
                  <dl className="admin-user-meta">
                    <div>
                      <dt>{t('Username:')}</dt>
                      <dd>@{user.username}</dd>
                    </div>
                    <div>
                      <dt>{t('Почта:')}</dt>
                      <dd>{user.email}</dd>
                    </div>
                    <div>
                      <dt>{t('Статус аккаунта:')}</dt>
                      <dd>
                        {user.deletedAt
                          ? t('удален')
                          : user.status === 'BLOCKED'
                            ? t('заблокирован')
                            : user.role === 'ADMIN'
                              ? t('администратор')
                              : t('активен')}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('Дата регистрации:')}</dt>
                      <dd>{formatDate(user.createdAt)}</dd>
                    </div>
                    {user.phone && (
                      <div>
                        <dt>{t('Контакт:')}</dt>
                        <dd>{user.phone}</dd>
                      </div>
                    )}
                    {user.role !== 'ADMIN' && (
                      <div className="admin-user-meta-ratings">
                        <dt>{t('Оценки:')}</dt>
                        <dd>
                          <ul className="admin-user-ratings">
                            <li>
                              {t('– как заказчик ')}
                              {user.customerRating ?? '–'}
                            </li>
                            <li>
                              {t('– как исполнитель ')}
                              {user.freelancerRating ?? '–'}
                            </li>
                          </ul>
                        </dd>
                      </div>
                    )}
                  </dl>
                  {user.status === 'BLOCKED' && user.blockReason && (
                    <div className="order-review-note">
                      <p className="public-description">{user.blockReason}</p>
                      <small>
                        {t('Блокировка: ')}
                        {formatDate(user.blockedAt)} –{' '}
                        {user.blockedUntil
                          ? formatDateMinutes(user.blockedUntil)
                          : t('без конечного срока')}
                      </small>
                    </div>
                  )}
                  {user.role !== 'ADMIN' && (
                    <Link className="text-link" href={`/admin/complaints?userId=${id}`}>
                      {t('Все жалобы с участием клиента')}
                    </Link>
                  )}
                </div>
                <AdminAvatar
                  user={user}
                  className={`admin-user-card-avatar${user.role === 'ADMIN' ? ' admin-user-card-avatar-compact' : ''}`}
                />
              </div>
            </section>
            <AdminAccountEditor
              user={user}
              currentAdminId={currentAdminId}
              onSaved={() => remote.reload()}
              middleAction={
                user.role === 'CLIENT' ? (
                  <button
                    disabled={command.busy}
                    onClick={() => {
                      setDraft({ type: 'WARNING', reason: '', expiresAt: '' });
                      setConfirmUnblock(false);
                    }}
                  >
                    {t('Применить наказание')}
                  </button>
                ) : null
              }
              extraAction={
                user.role === 'CLIENT' && user.status === 'BLOCKED' ? (
                  <button
                    className="text-button"
                    disabled={command.busy}
                    onClick={() => {
                      setConfirmUnblock(true);
                      setDraft(null);
                    }}
                  >
                    {t('Разблокировать')}
                  </button>
                ) : null
              }
              extraOpen={Boolean(draft || confirmUnblock)}
              extraPanel={
                user.role === 'CLIENT' ? (
                  <>
                    <ErrorMessage error={command.error} />
                    {command.message && (
                      <p role="status" className="save-message">
                        {t(command.message)}
                      </p>
                    )}
                    {draft && (
                      <form
                        noValidate
                        className="order-work-form"
                        onSubmit={(event) => {
                          event.preventDefault();

                          const body = actionBody(draft);

                          command
                            .run(
                              `/admin/users/${id}/${draft.type === 'WARNING' ? 'warnings' : 'block'}`,
                              draft.type === 'WARNING'
                                ? { message: body.reason, expiresAt: body.expiresAt }
                                : body,
                              uiMessage('Наказание сохранено.'),
                            )
                            .then((saved) => {
                              if (saved) {
                                setDraft(null);
                              }
                            });
                        }}
                      >
                        <fieldset disabled={command.busy}>
                          <legend>
                            {t('Применить наказание к ')}
                            {name(user)}
                          </legend>
                          <SanctionFields
                            prefix="user-sanction"
                            label={t('Наказание')}
                            value={draft}
                            permanentlyBlocked={user.status === 'BLOCKED' && !user.blockedUntil}
                            onChange={setDraft}
                          />
                          <div className="proposal-actions">
                            <button type="submit">{t('Подтвердить наказание')}</button>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setDraft(null)}
                            >
                              {t('Отменить')}
                            </button>
                          </div>
                        </fieldset>
                      </form>
                    )}
                    {confirmUnblock && (
                      <form
                        noValidate
                        className="order-work-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          command
                            .run(
                              `/admin/users/${id}/unblock`,
                              { reason: unblock },
                              uiMessage('Блокировка снята.'),
                            )
                            .then((saved) => {
                              if (saved) {
                                setConfirmUnblock(false);
                              }
                            });
                        }}
                      >
                        <fieldset disabled={command.busy}>
                          <legend>{t('Снять блокировку?')}</legend>
                          <div className="field">
                            <label htmlFor="unblock-reason">{t('Причина разблокировки')}</label>
                            <textarea
                              required
                              id="unblock-reason"
                              className="textarea-fixed"
                              data-max-length={5000}
                              value={unblock}
                              onChange={(event) => setUnblock(event.target.value)}
                            />
                            <CharCounter value={unblock} max={5000} />
                          </div>
                          <div className="proposal-actions">
                            <button>{t('Подтвердить разблокировку')}</button>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setConfirmUnblock(false)}
                            >
                              {t('Отменить')}
                            </button>
                          </div>
                        </fieldset>
                      </form>
                    )}
                  </>
                ) : null
              }
            />
            <SanctionsHistory key={`${id}-${user.status}-${command.version}`} userId={id} />
          </>
        )}
      </RemoteState>
    </>
  );
}

const eventNames = () => ({
  ORDER_CREATED: t('Заказ создан'),
  SUBMISSION_CREATED: t('Сдача результата'),
  REVISION_REQUESTED: t('Запрошена доработка'),
  ORDER_COMPLETED: t('Работа принята'),
  ORDER_CANCELLED: t('Заказ отменен'),
  DEADLINE_REQUESTED: t('Запрошен новый срок'),
  DEADLINE_APPROVED: t('Срок одобрен'),
  DEADLINE_REJECTED: t('Срок отклонен'),
  DEADLINE_EXPIRED: t('Запрос закрыт'),
});

function ComplaintContext({ id, customer, freelancer }) {
  const [section, setSection] = useState('submissions');
  const [page, setPage] = useState(1);
  const remote = useRemote(`/admin/complaints/${id}/${section}?page=${page}`);

  return (
    <section className="profile-card order-controls">
      <h2>{t('История заказа')}</h2>
      <nav className="invitation-tabs" aria-label={t('Контекст жалобы')}>
        {[
          ['submissions', t('Версии результата')],
          ['deadline-requests', t('Согласование срока')],
          ['events', t('События')],
          ['reviews', t('Отзывы')],
        ].map(([key, label]) => (
          <button
            key={key}
            className="text-button"
            aria-pressed={section === key}
            onClick={() => {
              setSection(key);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <RemoteState remote={remote}>
        {remote.data && (
          <>
            <p className="profile-help">
              {t('Записей: ')}
              {remote.data.total}
            </p>
            {remote.data.items.length > 0 && (
              <div className="audit-list">
                {remote.data.items.map((item) => {
                  const reviewAuthor =
                    section === 'reviews'
                      ? item.author_id === customer?.id
                        ? customer
                        : item.author_id === freelancer?.id
                          ? freelancer
                          : null
                      : null;

                  return (
                    <details className="audit-item compact-entry-item context-item" key={item.id}>
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          {section === 'submissions' ? (
                            <>
                              <span className="audit-item-title">
                                {t('Версия ')}
                                {item.version}
                              </span>
                              <span
                                className={`project-status status-${item.status.toLowerCase()} audit-item-badge`}
                              >
                                {submissionStatuses()[item.status]}
                              </span>
                            </>
                          ) : section === 'deadline-requests' ? (
                            <>
                              <span className="audit-item-title">
                                {formatDateMinutes(item.previousDeadlineAt)} →{' '}
                                {formatDateMinutes(item.proposedDeadlineAt)}
                              </span>
                              <span
                                className={`project-status status-${item.status.toLowerCase()} audit-item-badge`}
                              >
                                {deadlineStatuses()[item.status]}
                              </span>
                            </>
                          ) : section === 'events' ? (
                            <span className="audit-item-title">
                              {eventNames()[item.event_type] ?? item.event_type}
                            </span>
                          ) : (
                            <>
                              <strong className="review-rating audit-item-badge">
                                {item.rating} / 5
                              </strong>
                              <span className="audit-item-title">
                                {item.text.length > 70 ? `${item.text.slice(0, 70)}…` : item.text}
                              </span>
                              {item.deleted_at && (
                                <span className="project-status audit-item-badge">
                                  {t('Удален автором')}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                        <span className="audit-item-meta">
                          {section === 'events' && (
                            <span className="audit-item-actor">
                              {item.first_name
                                ? `${item.first_name} ${item.last_name}`
                                : t('Система')}
                            </span>
                          )}
                          <span className="audit-item-date">
                            {formatDate(item.createdAt ?? item.created_at)}
                          </span>
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        {section === 'submissions' ? (
                          <>
                            <dl className="admin-user-meta complaint-item-meta">
                              <div>
                                <dt>{t('Дата передачи:')}</dt>
                                <dd>{formatDate(item.createdAt)}</dd>
                              </div>
                              {item.reviewedAt && (
                                <div>
                                  <dt>{t('Дата рассмотрения:')}</dt>
                                  <dd>{formatDate(item.reviewedAt)}</dd>
                                </div>
                              )}
                              {item.comment && (
                                <div className="admin-user-meta-block">
                                  <dt>{t('Комментарий:')}</dt>
                                  <dd className="public-description">{item.comment}</dd>
                                </div>
                              )}
                              {item.reviewComment && (
                                <div className="admin-user-meta-block">
                                  <dt>{t('Решение:')}</dt>
                                  <dd className="public-description">{item.reviewComment}</dd>
                                </div>
                              )}
                            </dl>
                            {item.links.map((link) => (
                              <p key={link}>
                                <Link
                                  className="text-link"
                                  href={link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {link}
                                </Link>
                              </p>
                            ))}
                            {item.files.length > 0 && (
                              <div
                                className={
                                  useAttachmentPreviewCards
                                    ? 'attachment-preview-list'
                                    : 'attachment-list'
                                }
                              >
                                {item.files.map((file) => (
                                  <FileLink
                                    key={file.id}
                                    file={file}
                                    privateFile
                                    preview={useAttachmentPreviewCards}
                                  />
                                ))}
                              </div>
                            )}
                          </>
                        ) : section === 'deadline-requests' ? (
                          <dl className="admin-user-meta complaint-item-meta">
                            <div>
                              <dt>{t('Дата запроса:')}</dt>
                              <dd>{formatDate(item.createdAt)}</dd>
                            </div>
                            {item.decidedAt && (
                              <div>
                                <dt>{t('Дата рассмотрения:')}</dt>
                                <dd>{formatDate(item.decidedAt)}</dd>
                              </div>
                            )}
                            <div className="admin-user-meta-block">
                              <dt>{t('Причина:')}</dt>
                              <dd className="public-description">{item.reason}</dd>
                            </div>
                            {item.decisionReason && (
                              <div className="admin-user-meta-block">
                                <dt>{t('Решение:')}</dt>
                                <dd className="public-description">
                                  {reasonText(item.decisionReason)}
                                </dd>
                              </div>
                            )}
                          </dl>
                        ) : section === 'events' ? (
                          <dl className="admin-user-meta complaint-item-meta">
                            <div>
                              <dt>{t('Дата:')}</dt>
                              <dd>{formatDate(item.created_at)}</dd>
                            </div>
                            {item.deleted_at && (
                              <div>
                                <dt>{t('Дата удаления:')}</dt>
                                <dd>{formatDate(item.deleted_at)}</dd>
                              </div>
                            )}
                            <div>
                              <dt>{t('Кем выполнено:')}</dt>
                              <dd>
                                {item.first_name
                                  ? `${item.first_name} ${item.last_name}`
                                  : t('Система')}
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
                                  {formatDateMinutes(item.metadata.previousDeadlineAt)} →{' '}
                                  {formatDateMinutes(item.metadata.proposedDeadlineAt)}
                                </dd>
                              </div>
                            )}
                            {item.metadata.reason && (
                              <div className="admin-user-meta-block">
                                <dt>{t('Причина:')}</dt>
                                <dd className="public-description">
                                  {reasonText(item.metadata.reason)}
                                </dd>
                              </div>
                            )}
                          </dl>
                        ) : (
                          <dl className="admin-user-meta complaint-item-meta">
                            <div>
                              <dt>{t('Дата:')}</dt>
                              <dd>{formatDate(item.created_at)}</dd>
                            </div>
                            {item.deleted_at && (
                              <div>
                                <dt>{t('Дата удаления:')}</dt>
                                <dd>{formatDate(item.deleted_at)}</dd>
                              </div>
                            )}
                            <div>
                              <dt>{t('Автор:')}</dt>
                              <dd>
                                {reviewAuthor ? (
                                  <UserLink user={reviewAuthor} />
                                ) : (
                                  <Link
                                    className="text-link"
                                    href={`/admin/users/${item.author_id}`}
                                  >
                                    {t('Автор отзыва')}
                                  </Link>
                                )}
                              </dd>
                            </div>
                            <div className="admin-user-meta-block">
                              <dt>{t('Отзыв:')}</dt>
                              <dd className="public-description">{item.text}</dd>
                            </div>
                          </dl>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
            {!remote.data.total && <p className="portfolio-empty">{t('Записей пока нет.')}</p>}
            <Pages data={remote.data} onPage={setPage} />
          </>
        )}
      </RemoteState>
    </section>
  );
}

function AdminComplaint({ id, user }) {
  const remote = useRemote(`/admin/complaints/${id}`);
  const command = useCommand(remote.reload);
  const [decision, setDecision] = useState(null);
  const [note, setNote] = useState('');
  const [customerAction, setCustomerAction] = useState({ type: '', reason: '', expiresAt: '' });
  const [freelancerAction, setFreelancerAction] = useState({ type: '', reason: '', expiresAt: '' });
  const data = remote.data;
  const c = data?.complaint;

  async function submit(event) {
    event.preventDefault();

    const body = { resolutionNote: note };

    if (decision === 'resolve') {
      body.actions = [
        [customerAction, data.customer.id],
        [freelancerAction, data.freelancer.id],
      ]
        .filter(([value]) => value.type)
        .map(([value, targetId]) => ({ ...actionBody(value), targetId }));
    }

    await command.run(`/admin/complaints/${id}/${decision}`, body, uiMessage('Решение сохранено.'));
  }

  return (
    <>
      <div className="profile-page-heading">
        <h1>{t('Разбор жалобы')}</h1>
        <div className="proposal-actions">
          <button className="text-button" onClick={() => remote.reload().catch(() => {})}>
            {t('Обновить жалобу')}
          </button>
          <Link className="text-link" href="/admin/complaints">
            {t('← Очередь жалоб')}
          </Link>
        </div>
      </div>
      <RemoteState remote={remote}>
        {data &&
          (() => {
            const reporterIsCustomer = c.reporterId === data.customer.id;
            const targetIsCustomer = c.targetId === data.customer.id;
            const reporterUser = reporterIsCustomer ? data.customer : data.freelancer;
            const targetUser = targetIsCustomer ? data.customer : data.freelancer;

            return (
              <>
                <section className="profile-card order-controls">
                  <div className="project-card-top">
                    <h2>{c.reason}</h2>
                    <StatusBadge status={c.status} labels={statuses()} />
                  </div>
                  <dl className="admin-user-meta">
                    <div>
                      <dt>{t('Заявитель:')}</dt>
                      <dd>
                        <UserLink user={reporterUser} />{' '}
                        <span className="admin-role-tag">
                          ({reporterIsCustomer ? t('заказчик') : t('исполнитель')})
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>{t('Адресат:')}</dt>
                      <dd>
                        <UserLink user={targetUser} />{' '}
                        <span className="admin-role-tag">
                          ({targetIsCustomer ? t('заказчик') : t('исполнитель')})
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>{t('Дата подачи:')}</dt>
                      <dd>{formatDate(c.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>{t('Кому назначена:')}</dt>
                      <dd>
                        {c.assignedAdmin ? (
                          <>
                            <UserLink user={c.assignedAdmin} />
                            {c.assignedAdminId === user.id && (
                              <span className="admin-role-tag"> ({t('вы')})</span>
                            )}
                          </>
                        ) : (
                          t('не назначено')
                        )}
                      </dd>
                    </div>
                    <div className="admin-user-meta-block">
                      <dt>{t('Описание:')}</dt>
                      <dd className="public-description">{c.description}</dd>
                    </div>
                  </dl>
                  {c.files.length > 0 && (
                    <div className="complaint-detail-files">
                      <p className="complaint-detail-label">{t('Доказательства:')}</p>
                      <div
                        className={
                          useAttachmentPreviewCards ? 'attachment-preview-list' : 'attachment-list'
                        }
                      >
                        {c.files.map((file) => (
                          <FileLink
                            key={file.id}
                            file={file}
                            privateFile
                            preview={useAttachmentPreviewCards}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  {c.resolutionNote && (
                    <div className="order-review-note">
                      <strong>{t('Итог рассмотрения')}</strong>
                      <dl className="admin-user-meta complaint-item-meta">
                        {c.resolvedAt && (
                          <div>
                            <dt>{t('Дата решения:')}</dt>
                            <dd>{formatDate(c.resolvedAt)}</dd>
                          </div>
                        )}
                        <div className="admin-user-meta-block">
                          <dt>{t('Обоснование:')}</dt>
                          <dd className="public-description">{c.resolutionNote}</dd>
                        </div>
                      </dl>
                    </div>
                  )}
                  <ErrorMessage error={command.error} />
                  {command.message && (
                    <p role="status" className="save-message">
                      {t(command.message)}
                    </p>
                  )}
                  {data.permissions.claim && (
                    <button
                      disabled={command.busy}
                      onClick={() =>
                        command.run(
                          `/admin/complaints/${id}/claim`,
                          {},
                          uiMessage('Жалоба назначена вам.'),
                        )
                      }
                    >
                      {t('Взять на рассмотрение')}
                    </button>
                  )}
                  {data.permissions.resolve && (
                    <>
                      {!decision && (
                        <div className="proposal-actions">
                          <button disabled={command.busy} onClick={() => setDecision('resolve')}>
                            {t('Подтвердить нарушение')}
                          </button>
                          <button
                            className="secondary"
                            disabled={command.busy}
                            onClick={() => setDecision('reject')}
                          >
                            {t('Отклонить жалобу')}
                          </button>
                        </div>
                      )}
                      {decision && (
                        <form noValidate className="order-work-form" onSubmit={submit}>
                          <fieldset disabled={command.busy}>
                            <legend>
                              {decision === 'reject'
                                ? t('Отклонение без санкций')
                                : t('Решение с санкциями')}
                            </legend>
                            <div className="field">
                              <label htmlFor="resolution-note">{t('Итоговое обоснование')}</label>
                              <textarea
                                id="resolution-note"
                                className="textarea-fixed"
                                rows={4}
                                data-max-length={5000}
                                required
                                value={note}
                                onChange={(event) => setNote(event.target.value)}
                              />
                              <CharCounter value={note} max={5000} />
                            </div>
                            {decision === 'resolve' && (
                              <div className="admin-action-grid">
                                <div>
                                  <h3>
                                    {targetIsCustomer
                                      ? t('Адресат (заказчик): ')
                                      : t('Адресат (исполнитель): ')}
                                    {name(targetUser)}
                                  </h3>
                                  <SanctionFields
                                    prefix={
                                      targetIsCustomer ? 'customer-action' : 'freelancer-action'
                                    }
                                    label={t('Наказание')}
                                    value={targetIsCustomer ? customerAction : freelancerAction}
                                    permanentlyBlocked={Boolean(
                                      targetUser?.status === 'BLOCKED' && !targetUser?.blockedUntil,
                                    )}
                                    onChange={
                                      targetIsCustomer ? setCustomerAction : setFreelancerAction
                                    }
                                    allowNone
                                  />
                                </div>
                                <div>
                                  <h3>
                                    {targetIsCustomer
                                      ? t('Заявитель (исполнитель): ')
                                      : t('Заявитель (заказчик): ')}
                                    {name(reporterUser)}
                                  </h3>
                                  <SanctionFields
                                    prefix={
                                      targetIsCustomer ? 'freelancer-action' : 'customer-action'
                                    }
                                    label={t('Наказание')}
                                    value={targetIsCustomer ? freelancerAction : customerAction}
                                    permanentlyBlocked={Boolean(
                                      reporterUser?.status === 'BLOCKED' &&
                                      !reporterUser?.blockedUntil,
                                    )}
                                    onChange={
                                      targetIsCustomer ? setFreelancerAction : setCustomerAction
                                    }
                                    allowNone
                                  />
                                </div>
                              </div>
                            )}
                            <div className="proposal-actions">
                              <button type="submit">{t('Подтвердить решение')}</button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => setDecision(null)}
                              >
                                {t('Отменить решение')}
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}
                    </>
                  )}
                </section>
                <section className="profile-card order-controls">
                  <div className="project-card-top">
                    <h2>{t('Заказ "{0}"', [data.order.title])}</h2>
                    <StatusBadge status={data.order.status} labels={orderStatuses()} />
                  </div>
                  <dl className="admin-user-meta">
                    <div>
                      <dt>{t('Заказчик:')}</dt>
                      <dd>
                        <UserLink user={data.customer} />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('Исполнитель:')}</dt>
                      <dd>
                        <UserLink user={data.freelancer} />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('Стоимость:')}</dt>
                      <dd>{formatMoney(data.order.price, t('Не указана'))}</dd>
                    </div>
                    <div>
                      <dt>{t('Первоначальный срок:')}</dt>
                      <dd>{formatDateMinutes(data.order.initialDeadlineAt)}</dd>
                    </div>
                    <div>
                      <dt>{t('Текущий срок:')}</dt>
                      <dd>{formatDateMinutes(data.order.deadlineAt)}</dd>
                    </div>
                    {data.order.completedAt && (
                      <div>
                        <dt>{t('Дата завершения:')}</dt>
                        <dd>{formatDate(data.order.completedAt)}</dd>
                      </div>
                    )}
                    <div className="admin-user-meta-block">
                      <dt>{t('Описание:')}</dt>
                      <dd className="public-description">{data.order.description}</dd>
                    </div>
                  </dl>
                  {data.order.cancellationReason && (
                    <div className="order-review-note">
                      <strong>{t('Причина отмены')}</strong>
                      <dl className="admin-user-meta complaint-item-meta">
                        <div>
                          <dt>{t('Дата отмены:')}</dt>
                          <dd>{formatDate(data.order.cancelledAt)}</dd>
                        </div>
                        <div>
                          <dt>{t('Кем отменен:')}</dt>
                          <dd>
                            <UserLink
                              user={
                                data.order.cancelledBy === data.customer.id
                                  ? data.customer
                                  : data.freelancer
                              }
                            />{' '}
                            <span className="admin-role-tag">
                              (
                              {data.order.cancelledBy === data.customer.id
                                ? t('заказчик')
                                : t('исполнитель')}
                              )
                            </span>
                          </dd>
                        </div>
                        <div className="admin-user-meta-block">
                          <dt>{t('Причина:')}</dt>
                          <dd className="public-description">{data.order.cancellationReason}</dd>
                        </div>
                      </dl>
                    </div>
                  )}
                  {data.order.files.length > 0 && (
                    <div className="complaint-detail-files">
                      <p className="complaint-detail-label">{t('Вложения заказа:')}</p>
                      <div
                        className={
                          useAttachmentPreviewCards ? 'attachment-preview-list' : 'attachment-list'
                        }
                      >
                        {data.order.files.map((file) => (
                          <FileLink
                            key={file.id}
                            file={file}
                            privateFile
                            preview={useAttachmentPreviewCards}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="audit-list">
                    <details className="audit-item compact-entry-item">
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">
                            {data.order.source.type === 'proposal'
                              ? t('Принятый отклик')
                              : t('Принятое приглашение')}
                          </span>
                        </span>
                        <span className="audit-item-meta">
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Цена:')}</dt>
                            <dd>{formatMoney(data.order.source.price, t('Не указана'))}</dd>
                          </div>
                          <div>
                            <dt>{t('Предложенный срок:')}</dt>
                            <dd>{formatDateMinutes(data.order.source.offered_deadline_at)}</dd>
                          </div>
                          <div>
                            <dt>{t('Дата принятия:')}</dt>
                            <dd>{formatDate(data.order.source.decided_at)}</dd>
                          </div>
                          {data.order.source.message && (
                            <div className="admin-user-meta-block">
                              <dt>{t('Сообщение:')}</dt>
                              <dd className="public-description">{data.order.source.message}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    </details>
                    <details className="audit-item compact-entry-item">
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">{t('Текущее состояние проекта')}</span>
                          <StatusBadge status={data.project.status} labels={orderStatuses()} />
                        </span>
                        <span className="audit-item-meta">
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Проект:')}</dt>
                            <dd>&quot;{data.project.title}&quot;</dd>
                          </div>
                          <div>
                            <dt>{t('Категория:')}</dt>
                            <dd>{t(data.project.category_name) ?? t('Не указана')}</dd>
                          </div>
                          <div>
                            <dt>{t('Бюджет:')}</dt>
                            <dd>{formatMoney(data.project.budget, t('Не указан'))}</dd>
                          </div>
                          <div>
                            <dt>{t('Желаемый срок:')}</dt>
                            <dd>{formatDateMinutes(data.project.desired_deadline_at)}</dd>
                          </div>
                          <div className="admin-user-meta-block">
                            <dt>{t('Описание:')}</dt>
                            <dd className="public-description">{data.project.description}</dd>
                          </div>
                        </dl>
                        {data.project.files.length > 0 && (
                          <div
                            className={
                              useAttachmentPreviewCards
                                ? 'attachment-preview-list'
                                : 'attachment-list'
                            }
                          >
                            {data.project.files.map((file) => (
                              <FileLink
                                key={file.id}
                                file={file}
                                privateFile
                                preview={useAttachmentPreviewCards}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </details>
                  </div>
                </section>
                <ComplaintContext id={id} customer={data.customer} freelancer={data.freelancer} />
              </>
            );
          })()}
      </RemoteState>
    </>
  );
}

export function AdminPage({ user }) {
  if (user.role !== 'ADMIN') {
    return (
      <section className="profile-card">
        <h1>{t('Доступ только администратору')}</h1>
        <Link className="text-link" href="/projects">
          {t('В каталог проектов')}
        </Link>
      </section>
    );
  }

  const match = /^\/admin\/(users|complaints)(?:\/([^/]+))?\/?$/.exec(getLocation().pathname);

  return (
    <>
      {!match ? (
        <section className="profile-card">
          <h1>{t('Административная часть')}</h1>
          <p>{t('Выберите раздел.')}</p>
        </section>
      ) : match[2] ? (
        match[1] === 'users' ? (
          match[2] === 'new' ? (
            <AdminAccountEditor />
          ) : (
            <AdminUser id={match[2]} currentAdminId={user.id} />
          )
        ) : (
          <AdminComplaint id={match[2]} user={user} />
        )
      ) : (
        <AdminList kind={match[1]} />
      )}
    </>
  );
}
