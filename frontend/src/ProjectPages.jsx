import { navigate, getLocation } from './navigation.js';
import { Link } from './Navigation.jsx';
import { uiMessage, t, locale, formatByn } from './i18n.js';
import {
  Pagination,
  ErrorMessage,
  StatusBadge,
  CharCounter,
  AutoScrollList,
  usePendingUploads,
} from './Ui.jsx';
import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { uploadFile } from './files.js';
import { FileLink } from './PortfolioPanel.jsx';
import { ProjectProposals } from './ProposalPages.jsx';
import { InvitationList } from './InvitationPages.jsx';
import { Icon } from './Icon.jsx';
import {
  clearFormErrors,
  setControlError,
  clearControlError,
  normalizeMoneyInput,
  MIN_DATETIME_LOCAL,
  MAX_DATETIME_LOCAL,
} from './formValidation.js';

const getProjectStatusLabels = () => ({
  DRAFT: t('Черновик'),
  OPEN: t('Открыт'),
  IN_PROGRESS: t('В работе'),
  COMPLETED: t('Завершен'),
  CANCELLED: t('Отменен'),
});
const formatMoney = (value) => formatByn(value, t('Бюджет не указан'));
const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString(locale(), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : t('Не указан');

function AccessDenied() {
  return (
    <section className="profile-card">
      <h1>{t('Раздел доступен клиенту')}</h1>
      <Link className="text-link" href="/projects">
        {t('Перейти в каталог')}
      </Link>
    </section>
  );
}

function Badge({ status }) {
  return <StatusBadge status={status} labels={getProjectStatusLabels()} />;
}

function Tags({ skills }) {
  return (
    <div className="profile-tags">
      {skills.map((skill) => (
        <span key={skill.id}>{t(skill.name)}</span>
      ))}
    </div>
  );
}

function ProjectCard({ project }) {
  return (
    <article className="profile-card project-card">
      <div className="project-card-heading">
        <div>
          <h2>
            <Link href={`/projects/${project.id}`}>{project.title}</Link>
          </h2>
          <p className="project-excerpt">
            {project.description.slice(0, 200) || t('Описание пока не добавлено.')}
          </p>
        </div>
        <div className="project-card-badges">
          <Badge status={project.status} />
          {project.isOwn && <span className="project-own">{t('Ваш проект')}</span>}
        </div>
      </div>
      <div className="project-card-facts">
        <dl>
          <div>
            <dt>{t('Категория')}</dt>
            <dd>{t(project.category?.name) ?? t('Категория не выбрана')}</dd>
          </div>
          <div>
            <dt>{t('Бюджет')}</dt>
            <dd>{formatMoney(project.budget)}</dd>
          </div>
          <div>
            <dt>{t('Желаемый срок')}</dt>
            <dd>{formatDate(project.desiredDeadlineAt)}</dd>
          </div>
        </dl>
        <Tags skills={project.skills} />
      </div>
    </article>
  );
}

export function ProjectListPage({ user, mine = false }) {
  const path = mine ? '/me/projects' : '/projects';
  const query = getLocation().search;
  const initial = Object.fromEntries(new URLSearchParams(query));
  const [filters, setFilters] = useState({
    search: initial.search ?? '',
    category: initial.category ?? '',
    skill: initial.skill ?? '',
    minBudget: initial.minBudget ?? '',
    maxBudget: initial.maxBudget ?? '',
    sort: initial.sort ?? 'newest',
    status: initial.status ?? '',
  });
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [data, setData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [skills, setSkills] = useState([]);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (mine && user?.role !== 'CLIENT') {
      return;
    }

    let active = true;

    setLoading(true);
    setError(null);
    Promise.all([api(`${path}${query}`), api('/categories'), api('/skills')])
      .then(([result, reference, catalog]) => {
        if (active) {
          setData(result);
          setCategories(reference.categories);
          setSkills(catalog.skills);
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
  }, [path, query, user?.id, user?.role, mine, attempt]);

  useRealtimeRefresh(
    mine && user?.role !== 'CLIENT' ? [] : mine ? ['projects', 'orders'] : ['projects'],
    () => {
      api(`${path}${query}`)
        .then((result) => setData(result))
        .catch(() => {});
    },
  );

  if (mine && user?.role !== 'CLIENT') {
    return <AccessDenied />;
  }

  function filter(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const normalizedFilters = {
      ...filters,
      minBudget: filters.minBudget ? normalizeMoneyInput(filters.minBudget) : '',
      maxBudget: filters.maxBudget ? normalizeMoneyInput(filters.maxBudget) : '',
    };
    const maxBudgetInput = form.querySelector('#filter-maxBudget');

    if (
      normalizedFilters.minBudget &&
      normalizedFilters.maxBudget &&
      Number(normalizedFilters.minBudget) > Number(normalizedFilters.maxBudget)
    ) {
      setControlError(maxBudgetInput, uiMessage('Верхняя граница меньше нижней'));
      maxBudgetInput?.focus({ preventScroll: false });

      return;
    }

    if (maxBudgetInput) {
      clearControlError(maxBudgetInput);
    }

    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(normalizedFilters)) {
      if (value) {
        params.set(key, value);
      }
    }

    navigate(`${path}?${params}`);
  }

  function pageUrl(page) {
    const params = new URLSearchParams(query);

    params.set('page', page);

    return `${path}?${params}`;
  }

  const field = (key, label, type = 'text') => (
    <div className="field">
      <label htmlFor={`filter-${key}`}>{label}</label>
      <input
        id={`filter-${key}`}
        type={type}
        value={filters[key]}
        min={type === 'number' ? '0' : undefined}
        max={type === 'number' ? '9999999999.99' : undefined}
        step={type === 'number' ? '0.01' : undefined}
        data-max-length={key === 'search' ? 100 : undefined}
        onChange={(event) => {
          const nextFilters = { ...filters, [key]: event.target.value };

          setFilters(nextFilters);

          if (key === 'minBudget' || key === 'maxBudget') {
            const maxInput = event.currentTarget.form?.querySelector('#filter-maxBudget');
            const min = normalizeMoneyInput(nextFilters.minBudget);
            const max = normalizeMoneyInput(nextFilters.maxBudget);

            if (maxInput && (!min || !max || Number(min) <= Number(max))) {
              clearControlError(maxInput);
            }
          }
        }}
      />
    </div>
  );
  const select = (key, label, options) => (
    <div className="field">
      <label htmlFor={`filter-${key}`}>{label}</label>
      <select
        id={`filter-${key}`}
        value={filters[key]}
        onChange={(event) => setFilters({ ...filters, [key]: event.target.value })}
      >
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{mine ? t('Мои проекты') : t('Каталог проектов')}</h1>
        </div>
        {user?.role === 'CLIENT' && (
          <Link className="button-link" href="/projects/new">
            {t('Создать проект')}
          </Link>
        )}
      </div>
      <div className={`projects-layout${mine ? ' projects-layout-mine' : ''}`}>
        {!mine && (
          <aside className="profile-card project-filters project-filters-sticky">
            <form noValidate onSubmit={filter}>
              <h2>{t('Поиск и фильтры')}</h2>
              {field('search', t('Поиск по проектам'))}
              <button
                type="button"
                className="secondary filter-toggle"
                aria-expanded={filtersExpanded}
                aria-controls="project-filter-fields"
                onClick={() => setFiltersExpanded((value) => !value)}
              >
                <Icon name="ellipsis-horizontal" />
                {t('Поиск и фильтры')}
                <Icon name="chevron-down" />
              </button>
              <div
                id="project-filter-fields"
                className={`filter-fields${filtersExpanded ? ' is-open' : ''}`}
              >
                {select('category', t('Категория'), [
                  ['', t('Все категории')],
                  ...categories.map((category) => [category.slug, t(category.name)]),
                ])}
                {select('skill', t('Навык'), [
                  ['', t('Любой навык')],
                  ...skills.map((skill) => [skill.slug, t(skill.name)]),
                ])}
                <div className="budget-filters">
                  {field('minBudget', t('Бюджет от'), 'number')}
                  {field('maxBudget', t('Бюджет до'), 'number')}
                </div>
                {select('sort', t('Сортировка'), [
                  ['newest', t('Сначала новые')],
                  ['oldest', t('Сначала старые')],
                  ['budget_desc', t('Бюджет по убыванию')],
                  ['budget_asc', t('Бюджет по возрастанию')],
                  ['deadline_asc', t('Ближайший срок')],
                ])}
                <button type="submit" className="submit">
                  {t('Применить фильтры')}
                </button>
                <Link
                  className="filter-reset text-link"
                  href={path}
                  onClick={(event) => clearFormErrors(event.currentTarget.closest('form'))}
                >
                  {t('Сбросить')}
                </Link>
              </div>
            </form>
          </aside>
        )}
        <section
          className="project-results"
          aria-label={mine ? t('Ваши проекты') : t('Открытые проекты')}
        >
          {loading ? (
            <div className="profile-card" role="status">
              {t('Загружаем проекты…')}
            </div>
          ) : error ? (
            <div className="profile-card">
              <ErrorMessage error={error} />
              <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
                {t('Повторить')}
              </button>
            </div>
          ) : (
            <>
              <p className="project-result-count" role="status">
                {t('Найдено проектов: ')}
                {data.total}
              </p>
              {data.items.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
              {!data.items.length && (
                <div className="profile-card project-empty">
                  <h2>
                    {data.total ? t('На этой странице нет проектов') : t('Проекты не найдены')}
                  </h2>
                  <p className="profile-help">
                    {mine && !query
                      ? t('Создайте черновик, добавьте описание и опубликуйте задание.')
                      : t('Попробуйте изменить фильтры или вернуться на первую страницу.')}
                  </p>
                  {!mine && (
                    <Link className="text-link" href={path}>
                      {t('Вернуться к списку')}
                    </Link>
                  )}
                </div>
              )}
              <Pagination data={data} href={pageUrl} label={t('Страницы проектов')} />
            </>
          )}
        </section>
        {mine && (
          <aside className="profile-card project-filters project-filters-sticky">
            <form noValidate onSubmit={filter}>
              <h2>{t('Поиск и фильтры')}</h2>
              {field('search', t('Поиск по проектам'))}
              <button
                type="button"
                className="secondary filter-toggle"
                aria-expanded={filtersExpanded}
                aria-controls="project-filter-fields"
                onClick={() => setFiltersExpanded((value) => !value)}
              >
                <Icon name="ellipsis-horizontal" />
                {t('Поиск и фильтры')}
                <Icon name="chevron-down" />
              </button>
              <div
                id="project-filter-fields"
                className={`filter-fields${filtersExpanded ? ' is-open' : ''}`}
              >
                {select('category', t('Категория'), [
                  ['', t('Все категории')],
                  ...categories.map((category) => [category.slug, t(category.name)]),
                ])}
                {select('skill', t('Навык'), [
                  ['', t('Любой навык')],
                  ...skills.map((skill) => [skill.slug, t(skill.name)]),
                ])}
                <div className="budget-filters">
                  {field('minBudget', t('Бюджет от'), 'number')}
                  {field('maxBudget', t('Бюджет до'), 'number')}
                </div>
                {select('status', t('Статус'), [
                  ['', t('Все статусы')],
                  ...Object.entries(getProjectStatusLabels()),
                ])}
                {select('sort', t('Сортировка'), [
                  ['newest', t('Сначала новые')],
                  ['oldest', t('Сначала старые')],
                  ['budget_desc', t('Бюджет по убыванию')],
                  ['budget_asc', t('Бюджет по возрастанию')],
                  ['deadline_asc', t('Ближайший срок')],
                ])}
                <button type="submit" className="submit">
                  {t('Применить фильтры')}
                </button>
                <Link
                  className="filter-reset text-link"
                  href={path}
                  onClick={(event) => clearFormErrors(event.currentTarget.closest('form'))}
                >
                  {t('Сбросить')}
                </Link>
              </div>
            </form>
          </aside>
        )}
      </div>
    </>
  );
}

export function ProjectDetailsPage({ projectId, user }) {
  const [project, setProject] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [closedState, setClosedState] = useState(null);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setProject(null);
    setError(null);
    setClosedState(null);
    api(`/projects/${encodeURIComponent(projectId)}`)
      .then((data) => {
        if (active) {
          setProject(data.project);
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
  }, [projectId, user?.id, attempt]);

  useRealtimeRefresh(
    ['projects', 'proposals', 'invitations', 'orders'],
    (detail) => {
      api(`/projects/${encodeURIComponent(projectId)}`)
        .then((data) => {
          setProject(data.project);
          setClosedState(null);
        })
        .catch((problem) => {
          if (problem?.status === 404) {
            setClosedState((previous) =>
              detail?.orderId
                ? { kind: 'order_created', orderId: detail.orderId }
                : previous?.kind === 'order_created'
                  ? previous
                  : { kind: 'unavailable' },
            );
          }
        });
    },
    { match: (detail) => !detail.projectId || detail.projectId === projectId },
  );

  async function command(kind) {
    setBusy(true);
    setError(null);
    setMessage('');

    try {
      if (kind === 'delete') {
        await api(`/projects/${projectId}`, { method: 'DELETE' });
        navigate('/me/projects');

        return;
      }

      const result = await api(`/projects/${projectId}/${kind}`, {
        method: 'POST',
        body: kind === 'cancel' ? { reason } : {},
      });

      setProject(result.project);
      setAction(null);
      setMessage(
        kind === 'publish'
          ? uiMessage('Проект опубликован в каталоге')
          : uiMessage('Проект отменен'),
      );
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="profile-card" role="status">
        {t('Загружаем проект…')}
      </div>
    );
  }

  if (closedState) {
    const created = closedState.kind === 'order_created';

    return (
      <section className="profile-card">
        <h1>
          {created
            ? t('Ваш отклик принят, создан заказ')
            : t('Проект больше не открыт для откликов')}
        </h1>
        <p className="profile-help">
          {created
            ? t(
                'Заказчик подтвердил ваше предложение. Дальнейшая работа, условия и файлы перенесены в карточку заказа.',
              )
            : t(
                'Заказчик уже выбрал исполнителя или отменил проект. Проверить статус своих откликов можно в личном кабинете.',
              )}
        </p>
        <div className="proposal-actions">
          {created ? (
            <Link className="button-link" href={`/orders/${closedState.orderId}`}>
              {t('Открыть заказ')}
            </Link>
          ) : (
            <Link className="button-link" href="/projects">
              {t('В каталог')}
            </Link>
          )}
          {user && (
            <Link className="text-link" href="/me/proposals">
              {t('Мои отклики')}
            </Link>
          )}
          {created && (
            <Link className="text-link" href="/projects">
              {t('← К проектам')}
            </Link>
          )}
        </div>
      </section>
    );
  }

  if (!project) {
    return (
      <section className="profile-card">
        <h1>{t('Не удалось открыть проект')}</h1>
        <ErrorMessage error={error} />
        <div className="proposal-actions">
          {error?.status !== 404 && (
            <button onClick={() => setAttempt((value) => value + 1)}>{t('Повторить')}</button>
          )}
          <Link className="text-link" href="/projects">
            {t('В каталог')}
          </Link>
        </div>
      </section>
    );
  }

  const editable =
    project.isOwn && user?.role === 'CLIENT' && ['DRAFT', 'OPEN'].includes(project.status);

  return (
    <>
      <div className="profile-page-heading project-detail-heading">
        <div>
          <h1 className="project-title">{t('Проект "{0}"', [project.title])}</h1>
          <div className="project-card-top">
            <Badge status={project.status} />
            {project.isOwn && <span className="project-own">{t('Ваш проект')}</span>}
          </div>
        </div>
        <Link className="text-link" href={project.isOwn ? '/me/projects' : '/projects'}>
          {t('← К проектам')}
        </Link>
      </div>
      <div className="project-detail-layout">
        <div className="profile-editor">
          <section className="profile-card">
            <h2>{t('О задаче')}</h2>
            <p className="public-description project-description-scroll">
              {project.description || t('Описание пока не добавлено.')}
            </p>
            <Tags skills={project.skills} />
          </section>
          <section className="profile-card">
            <h2>{t('Вложения')}</h2>
            {project.files.length ? (
              <div className="attachment-list">
                {project.files.map((file) => (
                  <FileLink key={file.id} file={file} privateFile={project.status !== 'OPEN'} />
                ))}
              </div>
            ) : (
              <p className="profile-help">{t('Вложений пока нет.')}</p>
            )}
          </section>
          {project.cancellationReason && (
            <section className="profile-card">
              <h2>{t('Причина отмены')}</h2>
              <p className="public-description">{project.cancellationReason}</p>
            </section>
          )}
          {project.status !== 'DRAFT' && (
            <>
              <ProjectProposals
                key={`${project.id}-${user?.id ?? 'guest'}`}
                project={project}
                user={user}
                onProjectChange={() =>
                  api(`/projects/${projectId}`)
                    .then((data) => {
                      setProject(data.project);
                      setAction(null);
                    })
                    .catch(setError)
                }
              />
              {project.isOwn && user?.role === 'CLIENT' && (
                <section className="profile-card">
                  <div className="portfolio-heading">
                    <h2>{t('Приглашения на проект')}</h2>
                    <Link className="text-link" href="/freelancers">
                      {t('Найти исполнителя')}
                    </Link>
                  </div>
                  <InvitationList
                    key={`${project.id}-${user.id}`}
                    path={`/projects/${project.id}/invitations`}
                    revision={project.status}
                    compact
                    titleMode="freelancer"
                  />
                </section>
              )}
            </>
          )}
        </div>
        <aside className="profile-card project-summary">
          <p className="eyebrow">{t('Стоимость проекта')}</p>
          <p className="project-budget">{formatMoney(project.budget)}</p>
          <dl>
            <dt>{t('Категория')}</dt>
            <dd>{t(project.category?.name) ?? t('Категория не выбрана')}</dd>
            <dt>{t('Желаемый срок')}</dt>
            <dd>{formatDate(project.desiredDeadlineAt)}</dd>
            <dt>{t('Заказчик')}</dt>
            <dd>
              <Link className="text-link" href={`/users/${project.customer.id}`}>
                {project.customer.firstName} {project.customer.lastName}
              </Link>
            </dd>
            <dt>{t('Создан')}</dt>
            <dd>{formatDate(project.createdAt)}</dd>
          </dl>
          {editable && (
            <div className="project-owner-actions">
              <Link className="button-link" href={`/projects/${project.id}/edit`}>
                {t('Редактировать проект')}
              </Link>
              {project.status === 'DRAFT' && (
                <button disabled={busy} onClick={() => command('publish')}>
                  {t('Опубликовать проект')}
                </button>
              )}
              {project.status === 'OPEN' && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setAction('cancel');
                    setError(null);
                  }}
                >
                  {t('Отменить проект')}
                </button>
              )}
              {project.status === 'DRAFT' && (
                <button
                  className="text-button danger"
                  disabled={busy}
                  onClick={() => {
                    setAction('delete');
                    setError(null);
                  }}
                >
                  {t('Удалить черновик')}
                </button>
              )}
            </div>
          )}
          {action === 'cancel' && (
            <form
              noValidate
              className="project-confirm"
              onSubmit={(event) => {
                event.preventDefault();
                command('cancel');
              }}
            >
              <fieldset disabled={busy}>
                <div className="field">
                  <label htmlFor="cancel-reason">{t('Причина отмены проекта')}</label>
                  <textarea
                    id="cancel-reason"
                    className="textarea-fixed"
                    required
                    data-max-length={1000}
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                  <CharCounter value={reason} max={1000} />
                </div>
                <button type="submit">{t('Подтвердить отмену')}</button>
                <button type="button" className="text-button" onClick={() => setAction(null)}>
                  {t('Продолжить работу')}
                </button>
              </fieldset>
            </form>
          )}
          {action === 'delete' && (
            <div className="project-confirm">
              <p>{t('Удалить черновик и его вложения?')}</p>
              <button disabled={busy} onClick={() => command('delete')}>
                {t('Да, удалить черновик')}
              </button>
              <button className="text-button" disabled={busy} onClick={() => setAction(null)}>
                {t('Оставить')}
              </button>
            </div>
          )}
          <ErrorMessage error={error} />
          <p className="save-message" role="status">
            {t(message)}
          </p>
        </aside>
      </div>
    </>
  );
}

const localDate = (value) =>
  value
    ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : '';
const asForm = (project) => ({
  title: project?.title ?? '',
  description: project?.description ?? '',
  categoryId: project?.category?.id ?? '',
  budget: project?.budget ?? '',
  desiredDeadlineAt: localDate(project?.desiredDeadlineAt),
  skillIds: project?.skills.map((skill) => skill.id) ?? [],
  files: project?.files ?? [],
});
const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));
const showPreviouslyUploadedFiles = false;

export function ProjectEditorPage({ projectId, user }) {
  const [original, setOriginal] = useState(null);
  const [draft, setDraft] = useState(null);
  const [project, setProject] = useState(null);
  const [categories, setCategories] = useState([]);
  const [skills, setSkills] = useState([]);
  const [available, setAvailable] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const pendingUploads = usePendingUploads();

  useEffect(() => {
    if (user.role !== 'CLIENT') {
      return;
    }

    let active = true;

    setLoading(true);
    setLoadError(null);
    Promise.all([
      projectId
        ? api(`/projects/${encodeURIComponent(projectId)}`)
        : Promise.resolve({ project: null }),
      api('/categories'),
      api('/skills'),
      api('/files'),
    ])
      .then(([data, reference, catalog, files]) => {
        if (active) {
          setProject(data.project);
          setDraft(asForm(data.project));
          setOriginal(asForm(data.project));
          setCategories(reference.categories);
          setSkills(catalog.skills);
          setAvailable(files.files);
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
  }, [projectId, user.id, user.role, attempt]);

  if (user.role !== 'CLIENT') {
    return <AccessDenied />;
  }

  if (loading) {
    return (
      <div className="profile-card" role="status">
        {t('Загружаем форму…')}
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="profile-card">
        <h1>{t('Не удалось открыть форму')}</h1>
        <ErrorMessage error={loadError} />
        <button onClick={() => setAttempt((value) => value + 1)}>{t('Повторить')}</button>
      </section>
    );
  }

  if (project && (!project.isOwn || !['DRAFT', 'OPEN'].includes(project.status))) {
    return (
      <section className="profile-card">
        <h1>{t('Редактирование недоступно')}</h1>
        <p className="profile-help">
          {t('Изменять можно только свои черновики и открытые проекты.')}
        </p>
        <Link className="text-link" href={`/projects/${project.id}`}>
          {t('К карточке проекта')}
        </Link>
      </section>
    );
  }

  const changed =
    ['title', 'description', 'categoryId', 'budget', 'desiredDeadlineAt'].some(
      (key) => draft[key] !== original[key],
    ) ||
    !sameIds(draft.skillIds, original.skillIds) ||
    !sameIds(
      draft.files.map((file) => file.id),
      original.files.map((file) => file.id),
    );
  const locked = busy || uploading;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setUploadError(null);

    try {
      const body = {};

      for (const key of ['title', 'description', 'categoryId', 'budget', 'desiredDeadlineAt']) {
        if (!projectId || draft[key] !== original[key]) {
          body[key] =
            key === 'desiredDeadlineAt'
              ? draft[key]
                ? new Date(draft[key]).toISOString()
                : null
              : key === 'budget'
                ? normalizeMoneyInput(draft[key]) || null
                : key === 'categoryId'
                  ? draft[key] || null
                  : draft[key];
        }
      }

      if (!projectId || !sameIds(draft.skillIds, original.skillIds)) {
        body.skillIds = draft.skillIds;
      }

      if (
        !projectId ||
        !sameIds(
          draft.files.map((file) => file.id),
          original.files.map((file) => file.id),
        )
      ) {
        body.fileIds = draft.files.map((file) => file.id);
      }

      const result = await api(projectId ? `/projects/${projectId}` : '/projects', {
        method: projectId ? 'PATCH' : 'POST',
        body,
      });

      pendingUploads.commit();
      navigate(`/projects/${result.project.id}`);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function addFile(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    setUploading(true);
    setUploadError(null);

    try {
      const uploaded = await uploadFile(file);

      pendingUploads.track(uploaded.id);
      setDraft((previous) => ({ ...previous, files: [...previous.files, uploaded] }));

      const result = await api('/files');

      setAvailable(result.files);
    } catch (problem) {
      setUploadError(problem);
    } finally {
      setUploading(false);
    }
  }

  const unused = available.filter(
    (file) => !file.inUse && !draft.files.some((value) => value.id === file.id),
  );

  return (
    <>
      <div className="profile-page-heading project-editor-heading">
        <div>
          <h1>{projectId ? t('Редактирование проекта') : t('Новый проект')}</h1>
        </div>
        <Link className="text-link" href={projectId ? `/projects/${projectId}` : '/me/projects'}>
          {t('← Назад')}
        </Link>
      </div>
      <section className="profile-card project-editor-card">
        <ErrorMessage error={error} />
        <form noValidate onSubmit={save}>
          <fieldset disabled={locked}>
            <div className="project-editor-grid">
              <div className="project-editor-main">
                <div className="field">
                  <label htmlFor="project-title">{t('Название проекта')}</label>
                  <input
                    id="project-title"
                    required
                    data-max-length={200}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                  <CharCounter value={draft.title} max={200} />
                </div>
                <div className="field">
                  <label htmlFor="project-description">{t('Описание задачи')}</label>
                  <textarea
                    id="project-description"
                    className="textarea-fixed"
                    rows={6}
                    data-max-length={10000}
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  />
                  <CharCounter value={draft.description} max={10000} />
                  <small>{t('Опишите цель, ожидаемый результат и важные требования.')}</small>
                </div>
                <div className="project-editor-meta-row">
                  <div className="field">
                    <label htmlFor="project-category">{t('Категория проекта')}</label>
                    <select
                      id="project-category"
                      value={draft.categoryId}
                      onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}
                    >
                      <option value="">{t('Выбрать позже')}</option>
                      {categories.map((category) => (
                        <option value={category.id} key={category.id}>
                          {t(category.name)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="project-budget">{t('Бюджет (BYN)')}</label>
                    <input
                      id="project-budget"
                      type="number"
                      min="0.01"
                      max="9999999999.99"
                      step="0.01"
                      value={draft.budget}
                      onChange={(event) => setDraft({ ...draft, budget: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="project-deadline">{t('Желаемый срок')}</label>
                    <input
                      id="project-deadline"
                      type="datetime-local"
                      min={MIN_DATETIME_LOCAL}
                      max={MAX_DATETIME_LOCAL}
                      value={draft.desiredDeadlineAt}
                      onChange={(event) =>
                        setDraft({ ...draft, desiredDeadlineAt: event.target.value })
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="project-editor-side">
                <div className="project-editor-section">
                  <h2>
                    {t('Нужные навыки: ')}
                    {draft.skillIds.length}/20
                  </h2>
                  <div className="skill-options project-editor-skills">
                    {skills.map((skill) => (
                      <label
                        className={
                          draft.skillIds.includes(skill.id)
                            ? 'skill-option selected'
                            : 'skill-option'
                        }
                        key={skill.id}
                      >
                        <input
                          type="checkbox"
                          checked={draft.skillIds.includes(skill.id)}
                          disabled={
                            draft.skillIds.length >= 20 && !draft.skillIds.includes(skill.id)
                          }
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              skillIds: event.target.checked
                                ? [...draft.skillIds, skill.id]
                                : draft.skillIds.filter((id) => id !== skill.id),
                            })
                          }
                        />
                        {t(skill.name)}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="project-editor-section">
                  <h2>
                    {t('Вложения: ')}
                    {draft.files.length}/8
                  </h2>
                  {draft.files.length > 0 && (
                    <AutoScrollList
                      className="project-editor-attachments"
                      count={draft.files.length}
                    >
                      {draft.files.map((file) => (
                        <div className="attachment-row" key={file.id}>
                          <FileLink file={file} privateFile />
                          <button
                            type="button"
                            className="text-button danger"
                            onClick={() => {
                              setUploadError(null);
                              pendingUploads.remove(file.id);
                              setDraft({
                                ...draft,
                                files: draft.files.filter((value) => value.id !== file.id),
                              });
                            }}
                          >
                            {t('Убрать')}
                          </button>
                        </div>
                      ))}
                    </AutoScrollList>
                  )}
                  <label className="upload-label">
                    {uploading ? t('Загружаем…') : t('+ Прикрепить файл')}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,.txt,.docx,.zip,.mp4"
                      disabled={locked || draft.files.length >= 8}
                      onChange={addFile}
                    />
                  </label>
                  <p className="profile-help">{t('Размер файла до 10 МБ.')}</p>
                  <ErrorMessage error={uploadError} />
                  {showPreviouslyUploadedFiles && draft.files.length < 8 && unused.length > 0 && (
                    <details className="available-files">
                      <summary>
                        {t('Ранее загруженные файлы: ')}
                        {unused.length}
                      </summary>
                      {unused.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          className="file-choice"
                          onClick={() => setDraft({ ...draft, files: [...draft.files, file] })}
                        >
                          + {file.originalName}
                        </button>
                      ))}
                    </details>
                  )}
                </div>
              </div>
            </div>
            {project?.status === 'OPEN' && (
              <p className="project-edit-notice">
                {t(
                  'Изменение условий закроет ожидающие отклики и приглашения. Исполнители смогут отправить новые предложения.',
                )}
              </p>
            )}
            <div className="project-editor-footer">
              <div className="profile-form-actions">
                <button type="submit" disabled={Boolean(projectId) && !changed}>
                  {busy
                    ? t('Сохраняем…')
                    : projectId
                      ? t('Сохранить изменения')
                      : t('Сохранить черновик')}
                </button>
                <Link
                  className="text-link"
                  href={projectId ? `/projects/${projectId}` : '/me/projects'}
                >
                  {t('Отменить изменения')}
                </Link>
              </div>
            </div>
          </fieldset>
        </form>
      </section>
    </>
  );
}
