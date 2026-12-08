import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import React, { useEffect, useState } from 'react';
import { ApiError, api } from './api.js';
import { Icon } from './Icon.jsx';
import { useRemote, RemoteState, Pages, listPage, ErrorMessage } from './Ui.jsx';

let pendingImportNotice = '';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const auditLabels = () => ({
  AUTH_REGISTERED: t('Регистрация'),
  USER_REGISTERED: t('Регистрация пользователя'),
  AUTH_LOGIN: t('Вход в аккаунт'),
  AUTH_LOGOUT: t('Выход из аккаунта'),
  AUTH_REFRESHED: t('Обновление сессии'),
  AUTH_REFRESH_REPLAY: t('Повторное использование refresh'),
  AUTH_SESSION_REVOKED: t('Отзыв сессии'),
  PASSWORD_CHANGED: t('Смена пароля'),
  PROFILE_UPDATED: t('Изменение профиля'),
  AVATAR_CHANGED: t('Смена аватара'),
  SKILLS_CHANGED: t('Изменение навыков'),
  ADMIN_GRANTED: t('Назначение администратора'),
  ADMIN_USER_CREATED: t('Создание пользователя'),
  ADMIN_USER_UPDATED: t('Изменение пользователя'),
  ADMIN_USER_DELETED: t('Удаление пользователя'),
  MODERATION_ACTION_CREATED: t('Применение санкции'),
  USER_TEMPORARILY_BLOCKED: t('Временная блокировка'),
  USER_UNBLOCKED: t('Разблокировка'),
  WARNING_ISSUED: t('Выдача предупреждения'),
  AUDIT_IMPORTED: t('Импорт журнала аудита'),
  PROJECT_CREATED: t('Создание проекта'),
  PROJECT_UPDATED: t('Изменение проекта'),
  PROJECT_PUBLISHED: t('Публикация проекта'),
  PROJECT_CANCELLED: t('Отмена проекта'),
  PROJECT_REMOVED: t('Удаление черновика'),
  PROPOSAL_CREATED: t('Подача отклика'),
  PROPOSAL_STATUS_CHANGED: t('Изменение статуса отклика'),
  INVITATION_CREATED: t('Отправка приглашения'),
  INVITATION_STATUS_CHANGED: t('Изменение статуса приглашения'),
  ORDER_CREATED: t('Создание заказа'),
  SUBMISSION_CREATED: t('Сдача результата'),
  REVISION_REQUESTED: t('Запрос доработки'),
  ORDER_COMPLETED: t('Приемка результата'),
  ORDER_CANCELLED: t('Отмена заказа'),
  DEADLINE_REQUESTED: t('Запрос изменения срока'),
  DEADLINE_APPROVED: t('Одобрение нового срока'),
  DEADLINE_REJECTED: t('Отклонение нового срока'),
  DEADLINE_EXPIRED: t('Закрытие запроса срока'),
  COMPLAINT_CREATED: t('Подача жалобы'),
  COMPLAINT_UPDATED: t('Изменение жалобы'),
  COMPLAINT_REMOVED: t('Удаление жалобы'),
  COMPLAINT_CLAIMED: t('Назначение жалобы'),
  COMPLAINT_RESOLVED: t('Решение по жалобе'),
  COMPLAINT_REJECTED: t('Отклонение жалобы'),
  REVIEW_CREATED: t('Создание отзыва'),
  REVIEW_UPDATED: t('Изменение отзыва'),
  REVIEW_DELETED: t('Удаление отзыва'),
  REVIEW_HIDDEN: t('Скрытие отзыва'),
  REVIEW_RESTORED: t('Восстановление отзыва'),
  PORTFOLIO_CREATED: t('Добавление работы в портфолио'),
  PORTFOLIO_UPDATED: t('Изменение работы в портфолио'),
  PORTFOLIO_REMOVED: t('Удаление работы из портфолио'),
  FILE_UPLOADED: t('Загрузка файла'),
  FILE_REMOVED: t('Удаление файла'),
});

export const auditEntities = () => ({
  user: t('Аккаунт'),
  project: t('Проект'),
  proposal: t('Отклик'),
  invitation: t('Приглашение'),
  order: t('Заказ'),
  complaint: t('Жалоба'),
  moderation_action: t('Санкция'),
  review: t('Отзыв'),
  file: t('Файл'),
  portfolio: t('Портфолио'),
  audit_archive: t('Архив аудита'),
});

export function ImportedAudit({ search }) {
  const [page, setPage] = useState(1);
  const path =
    search !== undefined
      ? `/admin/audit/imported?${search}`
      : `/admin/audit/imported?page=${page}&pageSize=14`;
  const remote = useRemote(path);
  const labels = auditLabels();
  const entities = auditEntities();

  return (
    <section className="profile-card">
      {search === undefined && <h2>{t('Импортированный архив')}</h2>}
      <RemoteState remote={remote}>
        {remote.data && (
          <>
            <p className="profile-help" role="status">
              {t('Записей: ')}
              {remote.data.total}
            </p>
            {remote.data.items.length > 0 && (
              <div className="audit-list">
                {remote.data.items.map((item) => {
                  const data = item.original_data ?? {};
                  const action = data.action ?? data.event_type ?? data.EventType ?? '';
                  const summaryTitle = (action && labels[action]) ?? (action || t('Запись архива'));
                  const entityType = data.entityType ?? data.table_name ?? null;
                  const entityLabel = entityType ? (entities[entityType] ?? entityType) : null;
                  const eventDate = data.createdAt ?? data.changed_at ?? item.imported_at;
                  const actor = data.actor ?? null;
                  const actorLabel = actor
                    ? `${actor.firstName ?? ''} ${actor.lastName ?? ''}`.trim() ||
                      actor.username ||
                      t('Система')
                    : data.user_id != null
                      ? `#${data.user_id}`
                      : t('Система');
                  const entityId =
                    data.entityId ?? (!data.entityType && data.id != null ? String(data.id) : null);
                  const oldData = data.oldData ?? data.old_data ?? null;
                  const newData = data.newData ?? data.new_data ?? null;
                  const metadata = data.metadata ?? null;
                  const hasStructuredDetails = Boolean(oldData || newData || metadata);

                  return (
                    <details className="audit-item audit-log-item" key={item.id}>
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">{summaryTitle}</span>
                          {entityLabel && (
                            <span className="project-status audit-item-badge">{entityLabel}</span>
                          )}
                        </span>
                        <span className="audit-item-meta">
                          <span className="audit-item-actor">{actorLabel}</span>
                          <span className="audit-item-date">
                            {new Date(eventDate).toLocaleString(locale())}
                          </span>
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Дата:')}</dt>
                            <dd>{new Date(eventDate).toLocaleString(locale())}</dd>
                          </div>
                          <div>
                            <dt>{t('Импортировано:')}</dt>
                            <dd>{new Date(item.imported_at).toLocaleString(locale())}</dd>
                          </div>
                          <div>
                            <dt>{t('Кем выполнено:')}</dt>
                            <dd>
                              {typeof actor?.id === 'string' && UUID_RE.test(actor.id) ? (
                                <>
                                  <Link className="text-link" href={`/admin/users/${actor.id}`}>
                                    {actorLabel}
                                  </Link>
                                  {actor.username && (
                                    <>
                                      {' '}
                                      <span className="admin-role-tag">(@{actor.username})</span>
                                    </>
                                  )}
                                </>
                              ) : (
                                actorLabel
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt>{t('Код события:')}</dt>
                            <dd>{action || '–'}</dd>
                          </div>
                          <div>
                            <dt>{t('Объект:')}</dt>
                            <dd>{entityId ?? '–'}</dd>
                          </div>
                          {data.ip && (
                            <div>
                              <dt>{t('Адрес соединения:')}</dt>
                              <dd>{data.ip}</dd>
                            </div>
                          )}
                        </dl>
                        <details className="audit-details">
                          <summary>{t('Дополнительные данные')}</summary>
                          {hasStructuredDetails ? (
                            <>
                              {oldData && (
                                <>
                                  <h3>{t('До изменения')}</h3>
                                  <pre>{JSON.stringify(oldData, null, 2)}</pre>
                                </>
                              )}
                              {newData && (
                                <>
                                  <h3>{t('После изменения')}</h3>
                                  <pre>{JSON.stringify(newData, null, 2)}</pre>
                                </>
                              )}
                              {(oldData || newData) && metadata && <h3>{t('Метаданные')}</h3>}
                              {metadata && <pre>{JSON.stringify(metadata, null, 2)}</pre>}
                            </>
                          ) : (
                            <pre>{JSON.stringify(data, null, 2)}</pre>
                          )}
                        </details>
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
            {!remote.data.total && (
              <p className="portfolio-empty">{t('По выбранным фильтрам событий нет.')}</p>
            )}
            <Pages data={remote.data} onPage={search !== undefined ? listPage : setPage} />
          </>
        )}
      </RemoteState>
    </section>
  );
}

export function AuditTransfer({ showArchive, onToggleArchive, onImported, compact = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(() => pendingImportNotice);

  useEffect(() => {
    pendingImportNotice = '';
  }, []);
  const [internalShow, setInternalShow] = useState(false);
  const [internalVersion, setInternalVersion] = useState(0);
  const managed = typeof onToggleArchive === 'function';
  const show = managed ? Boolean(showArchive) : internalShow;

  async function download() {
    setBusy(true);
    setError(null);

    try {
      const params = new URLSearchParams(getLocation().search);

      params.delete('archive');
      params.delete('page');
      params.delete('pageSize');

      const suffix = params.toString() ? `?${params}` : '';
      const blob = await api(`/admin/audit/export${suffix}`, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');

      link.href = url;
      link.download = 'workify-audit.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function upload(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setError(
        new ApiError(413, {
          error: {
            code: 'INVALID_AUDIT_UPLOAD',
            message: 'Отправьте один JSON-файл размером до 2 МБ',
          },
        }),
      );
      setNotice('');

      return;
    }

    setBusy(true);
    setError(null);
    setNotice('');

    try {
      const form = new FormData();

      form.append('file', file);

      const result = await api('/admin/audit/import', { method: 'POST', body: form });

      const noticeMessage = uiMessage('Импортировано: {0}. Повторных записей: {1}.', [
        result.imported,
        result.duplicates,
      ]);

      if (managed) {
        pendingImportNotice = noticeMessage;
        setNotice(noticeMessage);
        onImported?.();
      } else {
        setNotice(noticeMessage);
        setInternalVersion((value) => value + 1);
        setInternalShow(true);
      }
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <>
      <h2 className={compact ? 'admin-filters-title' : undefined}>{t('Обмен журналом аудита')}</h2>
      {!compact && (
        <p className="profile-help">
          {t(
            'Экспорт учитывает текущие фильтры: до 5000 событий и 2 МБ. Импорт принимает JSON Workify и прежней WPF-версии; повторные события не добавляются.',
          )}
        </p>
      )}
      <div className={compact ? 'admin-audit-transfer-actions' : 'proposal-actions'}>
        {!show && (
          <button disabled={busy} onClick={download}>
            {t('Экспортировать JSON')}
          </button>
        )}
        <label className="upload-label">
          {t('Импортировать JSON')}
          <input type="file" accept=".json,application/json" disabled={busy} onChange={upload} />
        </label>
        <button
          className="secondary"
          onClick={() => (managed ? onToggleArchive() : setInternalShow((value) => !value))}
        >
          {show ? t('Скрыть архив') : t('Открыть импортированный архив')}
        </button>
      </div>
      <ErrorMessage error={error} />
      {notice && (
        <p role="status" className="save-message">
          {t(notice)}
        </p>
      )}
    </>
  );

  if (compact) {
    return <div className="admin-audit-transfer">{content}</div>;
  }

  return (
    <>
      <section className="profile-card">{content}</section>
      {show && <ImportedAudit key={internalVersion} />}
    </>
  );
}
