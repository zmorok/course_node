import { getLocation, navigate } from './navigation.js';
import { Link } from './Navigation.jsx';
import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { AuditTransfer, ImportedAudit, auditLabels, auditEntities } from './AuditTransfer.jsx';
import { FilterForm } from './AdminPage.jsx';
import { Pages, listPage, useRemote, RemoteState } from './Ui.jsx';
import { Icon } from './Icon.jsx';

const labels = auditLabels;
const entities = auditEntities;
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

function MainAuditList({ search }) {
  const remote = useRemote(`/admin/audit?${search}`);

  return (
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
                    <span className="audit-item-title">{labels()[item.action] ?? item.action}</span>
                    <span className="project-status audit-item-badge">
                      {entities()[item.entityType] ?? item.entityType}
                    </span>
                  </span>
                  <span className="audit-item-meta">
                    <span className="audit-item-actor">
                      {item.actor ? `${item.actor.firstName} ${item.actor.lastName}` : t('Система')}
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
                            <Link className="text-link" href={`/admin/users/${item.actor.id}`}>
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
  );
}

function AuditList() {
  const rawParams = new URLSearchParams(getLocation().search);
  const showArchive = rawParams.get('archive') === '1';
  const apiParams = new URLSearchParams(rawParams);

  apiParams.delete('archive');

  if (!apiParams.has('pageSize')) {
    apiParams.set('pageSize', '14');
  }

  const query = apiParams.toString();
  const [mainVersion, setMainVersion] = useState(0);
  const [archiveVersion, setArchiveVersion] = useState(0);

  function toggleArchive() {
    const next = new URLSearchParams(getLocation().search);

    next.delete('page');

    if (showArchive) {
      next.delete('archive');
    } else {
      next.set('archive', '1');
    }

    const suffix = next.toString();

    navigate(suffix ? `/admin/audit?${suffix}` : '/admin/audit');
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{showArchive ? t('Импортированный архив') : t('Журнал аудита')}</h1>
        </div>
        <button
          className="text-button"
          onClick={() =>
            showArchive
              ? setArchiveVersion((value) => value + 1)
              : setMainVersion((value) => value + 1)
          }
        >
          {t('Обновить журнал')}
        </button>
      </div>
      <div className="admin-list-layout">
        <div className="admin-list-main">
          {showArchive ? (
            <ImportedAudit key={archiveVersion} search={query} />
          ) : (
            <MainAuditList key={mainVersion} search={query} />
          )}
        </div>
        <aside className="profile-card admin-filter-sidebar" aria-label={t('Фильтры')}>
          <AuditTransfer
            compact
            showArchive={showArchive}
            onToggleArchive={toggleArchive}
            onImported={() => {
              if (showArchive) {
                const next = new URLSearchParams(getLocation().search);

                if (next.has('page')) {
                  next.delete('page');
                  navigate(`/admin/audit?${next}`);
                } else {
                  setArchiveVersion((value) => value + 1);
                }
              } else {
                navigate('/admin/audit?archive=1');
              }
            }}
          />
          <FilterForm
            path="/admin/audit"
            fields={fields()}
            advancedFields={advancedFields()}
            extraParams={showArchive ? { archive: '1' } : null}
          />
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
