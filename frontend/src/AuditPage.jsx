import { getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { AuditTransfer, ImportedAudit } from './AuditTransfer.jsx';
import { FilterForm } from './AdminPage.jsx';
import { Pages, listPage, useRemote, RemoteState } from './Ui.jsx';

const labels = () => ({
  AUTH_REGISTERED: t('Регистрация'),
  AUTH_LOGIN: t('Вход в аккаунт'),
  AUTH_LOGOUT: t('Выход из аккаунта'),
  AUTH_REFRESHED: t('Обновление сессии'),
  AUTH_REFRESH_REPLAY: t('Повторное использование refresh'),
  AUTH_SESSION_REVOKED: t('Отзыв сессии'),
  PROFILE_UPDATED: t('Изменение профиля'),
  SKILLS_CHANGED: t('Изменение навыков'),
  PROJECT_CREATED: t('Создание проекта'),
  PROJECT_UPDATED: t('Изменение проекта'),
  PROJECT_PUBLISHED: t('Публикация проекта'),
  PROJECT_CANCELLED: t('Отмена проекта'),
  PROJECT_REMOVED: t('Удаление черновика'),
  ORDER_CREATED: t('Создание заказа'),
  ORDER_COMPLETED: t('Приёмка результата'),
  ORDER_CANCELLED: t('Отмена заказа'),
  COMPLAINT_CREATED: t('Подача жалобы'),
  COMPLAINT_CLAIMED: t('Назначение жалобы'),
  COMPLAINT_RESOLVED: t('Решение по жалобе'),
  COMPLAINT_REJECTED: t('Отклонение жалобы'),
  MODERATION_ACTION_CREATED: t('Применение санкции'),
  USER_UNBLOCKED: t('Разблокировка'),
  WARNING_ISSUED: t('Выдача предупреждения'),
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
});
const fields = () => [
  ['search', t('Поиск по участнику, действию или объекту')],
  ['actorId', t('ID автора действия')],
  ['action', t('Код действия')],
  ['entityType', t('Тип объекта')],
  ['entityId', t('ID объекта')],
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

function AuditList() {
  const remote = useRemote(`/admin/audit${getLocation().search}`);
  const [showArchive, setShowArchive] = useState(false);
  const [archiveVersion, setArchiveVersion] = useState(0);

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Журнал аудита')}</h1>
        </div>
        <button className="text-button" onClick={() => remote.reload().catch(() => {})}>
          {t('Обновить журнал')}
        </button>
      </div>
      <div className="admin-list-layout">
        <div className="admin-list-main">
          {showArchive && <ImportedAudit key={archiveVersion} />}
          <RemoteState remote={remote}>
            {remote.data && (
              <section className="profile-card">
                <p className="profile-help" role="status">
                  {t('Найдено событий: ')}
                  {remote.data.total}
                </p>
                {remote.data.items.map((item) => (
                  <article className="complaint-card" key={item.id}>
                    <div className="project-card-top">
                      <h2>{labels()[item.action] ?? item.action}</h2>
                      <span className="project-status">
                        {entities()[item.entityType] ?? item.entityType}
                      </span>
                    </div>
                    <p className="profile-help">
                      {new Date(item.createdAt).toLocaleString(locale())} ·{' '}
                      {item.actor ? (
                        <Link className="text-link" href={`/admin/users/${item.actor.id}`}>
                          {item.actor.firstName} {item.actor.lastName} · @{item.actor.username}
                        </Link>
                      ) : (
                        t('Система')
                      )}
                    </p>
                    <p className="profile-help">
                      {t('Код: ')}
                      {item.action}
                      {t(' · Объект: ')}
                      {item.entityId ?? '—'}
                    </p>
                    {item.ip && (
                      <p className="profile-help">
                        {t('Адрес соединения: ')}
                        {item.ip}
                      </p>
                    )}
                    <details className="audit-details">
                      <summary>{t('Данные события')}</summary>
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
                      <h3>{t('Дополнительные данные')}</h3>
                      <pre>{JSON.stringify(item.metadata, null, 2)}</pre>
                    </details>
                  </article>
                ))}
                {!remote.data.total && (
                  <p className="portfolio-empty">{t('По выбранным фильтрам событий нет.')}</p>
                )}
                <Pages data={remote.data} onPage={listPage} />
              </section>
            )}
          </RemoteState>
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
          <FilterForm path="/admin/audit" fields={fields()} />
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
