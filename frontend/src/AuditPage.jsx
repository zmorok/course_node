import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { AuditTransfer, ImportedAudit } from './AuditTransfer.jsx';
import { FilterForm } from './AdminPage.jsx';
import { Pages, listPage, useRemote, RemoteState } from './Ui.jsx';
import { Icon } from './Icon.jsx';

const labels = () => ({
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
const entities = () => ({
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
const fields = () => [
  ['search', t('Поиск'), null, 'text', t('Участник, действие или объект')],
  ['action', t('Событие'), Object.entries(labels()), null, null, t('Все события')],
  ['entityType', t('Тип события'), Object.entries(entities()), null, null, t('Все типы')],
  ['createdFrom', t('Дата с'), null, 'datetime-local'],
  ['createdTo', t('Дата до'), null, 'datetime-local'],
  [
    'sort',
    t('Порядок'),
    [
      ['newest', t('Сначала новые')],
      ['oldest', t('Сначала старые')],
    ],
  ],
];
const advancedFields = () => [
  ['actorId', t('ID автора действия')],
  ['entityId', t('ID объекта')],
];

function AuditList() {
  const params = new URLSearchParams(getLocation().search);

  if (!params.has('pageSize')) {
    params.set('pageSize', '24');
  }

  const remote = useRemote(`/admin/audit?${params}`);
  const [showArchive, setShowArchive] = useState(false);
  const [archiveVersion, setArchiveVersion] = useState(0);

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Журнал аудита')}</h1>
        </div>
        <button
          className="text-button"
          onClick={() =>
            showArchive ? setArchiveVersion((value) => value + 1) : remote.reload().catch(() => {})
          }
        >
          {t('Обновить журнал')}
        </button>
      </div>
      <div className="admin-list-layout">
        <div className="admin-list-main">
          {showArchive ? (
            <ImportedAudit key={archiveVersion} />
          ) : (
            <RemoteState remote={remote}>
              {remote.data && (
                <section className="profile-card">
                  <p className="profile-help" role="status">
                    {t('Найдено событий: ')}
                    {remote.data.total}
                  </p>
                  <div className="audit-list">
                    {remote.data.items.map((item) => (
                      <details className="audit-item audit-log-item" key={item.id}>
                        <summary className="audit-item-summary">
                          <span className="audit-item-main">
                            <span className="audit-item-title">
                              {labels()[item.action] ?? item.action}
                            </span>
                            <span className="project-status audit-item-badge">
                              {entities()[item.entityType] ?? item.entityType}
                            </span>
                          </span>
                          <span className="audit-item-meta">
                            <span className="audit-item-actor">
                              {item.actor
                                ? `${item.actor.firstName} ${item.actor.lastName}`
                                : t('Система')}
                            </span>
                            <span className="audit-item-date">
                              {new Date(item.createdAt).toLocaleString(locale())}
                            </span>
                            <Icon name="chevron-down" className="audit-item-chevron" />
                          </span>
                        </summary>
                        <div className="audit-item-body">
                          <dl className="admin-user-meta complaint-item-meta">
                            <div>
                              <dt>{t('Дата:')}</dt>
                              <dd>{new Date(item.createdAt).toLocaleString(locale())}</dd>
                            </div>
                            <div>
                              <dt>{t('Кем выполнено:')}</dt>
                              <dd>
                                {item.actor ? (
                                  <>
                                    <Link
                                      className="text-link"
                                      href={`/admin/users/${item.actor.id}`}
                                    >
                                      {item.actor.firstName} {item.actor.lastName}
                                    </Link>{' '}
                                    <span className="admin-role-tag">(@{item.actor.username})</span>
                                  </>
                                ) : (
                                  t('Система')
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>{t('Код события:')}</dt>
                              <dd>{item.action}</dd>
                            </div>
                            <div>
                              <dt>{t('Объект:')}</dt>
                              <dd>{item.entityId ?? '–'}</dd>
                            </div>
                            {item.ip && (
                              <div>
                                <dt>{t('Адрес соединения:')}</dt>
                                <dd>{item.ip}</dd>
                              </div>
                            )}
                          </dl>
                          <details className="audit-details">
                            <summary>{t('Дополнительные данные')}</summary>
                            {item.oldData && (
                              <>
                                <h3>{t('До изменения')}</h3>
                                <pre>{JSON.stringify(item.oldData, null, 2)}</pre>
                              </>
                            )}
                            {item.newData && (
                              <>
                                <h3>{t('После изменения')}</h3>
                                <pre>{JSON.stringify(item.newData, null, 2)}</pre>
                              </>
                            )}
                            {(item.oldData || item.newData) && <h3>{t('Метаданные')}</h3>}
                            <pre>{JSON.stringify(item.metadata, null, 2)}</pre>
                          </details>
                        </div>
                      </details>
                    ))}
                  </div>
                  {!remote.data.total && (
                    <p className="portfolio-empty">{t('По выбранным фильтрам событий нет.')}</p>
                  )}
                  <Pages data={remote.data} onPage={listPage} />
                </section>
              )}
            </RemoteState>
          )}
        </div>
        <aside className="profile-card admin-filter-sidebar" aria-label={t('Фильтры')}>
          <AuditTransfer
            compact
            showArchive={showArchive}
            onToggleArchive={() => setShowArchive((value) => !value)}
            onImported={() => {
              setArchiveVersion((value) => value + 1);
              setShowArchive(true);
            }}
          />
          {!showArchive && (
            <FilterForm path="/admin/audit" fields={fields()} advancedFields={advancedFields()} />
          )}
        </aside>
      </div>
    </>
  );
}

export function AuditPage({ user }) {
  return user.role === 'ADMIN' ? (
    <AuditList />
  ) : (
    <section className="profile-card">
      <h1>{t('Журнал доступен администратору')}</h1>
      <Link className="text-link" href="/projects">
        {t('В каталог проектов')}
      </Link>
    </section>
  );
}
