import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import { Icon } from './Icon.jsx';
import {
  Pagination as CommonPagination,
  ErrorMessage,
  CharCounter,
  AutoScrollList,
  usePendingUploads,
} from './Ui.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { uploadFile } from './files.js';
import { FileLink } from './PortfolioPanel.jsx';
import {
  markFormValidity,
  setControlError,
  clearControlError,
  validateLinksInput,
  MIN_DATE_YEAR,
  MAX_DATE_YEAR,
  MIN_DATETIME_LOCAL,
  MAX_DATETIME_LOCAL,
} from './formValidation.js';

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
const getSubmissionStatusLabels = () => ({
  SUBMITTED: t('На проверке'),
  REVISION_REQUESTED: t('Запрошена доработка'),
  ACCEPTED: t('Принята'),
  CANCELLED: t('Закрыта'),
});
const getDeadlineStatusLabels = () => ({
  PENDING: t('Ожидает решения'),
  APPROVED: t('Одобрен'),
  REJECTED: t('Отклонен'),
  EXPIRED: t('Закрыт'),
});
const getDeadlineClosureReasons = () => ({
  ORDER_SUBMITTED: t('Работа передана на проверку'),
  ORDER_COMPLETED: t('Заказ завершен'),
  ORDER_CANCELLED: t('Заказ отменен'),
  TIME_EXPIRED: t('Предложенная дата уже прошла'),
  DEADLINE_CHANGED: t('Исходный срок изменился'),
});
const createEmptySubmission = () => ({ comment: '', links: '', files: [] });
const hasSubmissionContent = (value) =>
  Boolean(value && (value.comment.trim() || value.links.trim() || value.files.length > 0));
const hasDeadlineContent = (value) => Boolean(value && (value.date.trim() || value.reason.trim()));
const showPreviouslyUploadedFiles = false;

function Pages({ data, page, setPage, label, disabled }) {
  return data ? (
    <CommonPagination data={data} page={page} onPage={setPage} label={label} disabled={disabled} />
  ) : null;
}

export function OrderWorkPanel({
  order,
  activeTab,
  onChange,
  renderLayout,
  onOpenTab,
  refreshRevision = 0,
}) {
  const path = `/orders/${order.id}`;
  const [submissions, setSubmissions] = useState(null);
  const [deadlines, setDeadlines] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [submissionPage, setSubmissionPage] = useState(1);
  const [deadlinePage, setDeadlinePage] = useState(1);
  const [draft, setDraft] = useState(null);
  const [available, setAvailable] = useState([]);
  const [libraryError, setLibraryError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [deadlineDraft, setDeadlineDraft] = useState(null);
  const [review, setReview] = useState(null);
  const [statusNotice, setStatusNotice] = useState('');
  const [deadlineDecision, setDeadlineDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [errorArea, setErrorArea] = useState(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const pendingUploads = usePendingUploads();
  const reviewRef = useRef(review);
  const busyRef = useRef(busy);

  reviewRef.current = review;
  busyRef.current = busy;

  useEffect(() => {
    let mounted = true;

    if (!submissions || !deadlines) {
      setLoading(true);
    }
    setLoadError(null);
    Promise.all([
      api(`${path}/submissions?page=${submissionPage}`),
      api(`${path}/deadline-requests?page=${deadlinePage}`),
    ])
      .then(([versions, requests]) => {
        if (mounted) {
          setSubmissions(versions);
          setDeadlines(requests);
        }
      })
      .catch((problem) => {
        if (mounted) {
          setLoadError(problem);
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
  }, [path, order.updatedAt, submissionPage, deadlinePage, attempt, refreshRevision]);

  useRealtimeRefresh(
    ['orders'],
    () => {
      Promise.all([
        api(`${path}/submissions?page=${submissionPage}`),
        api(`${path}/deadline-requests?page=${deadlinePage}`),
      ])
        .then(([versions, requests]) => {
          setSubmissions(versions);
          setDeadlines(requests);
        })
        .catch(() => {});
    },
    { match: (detail) => !detail.orderId || detail.orderId === order.id },
  );
  const submissionVisible = Boolean(
    draft && order.permissions.submit && (!activeTab || activeTab === 'results'),
  );
  const deadlineVisible = Boolean(
    deadlineDraft && order.permissions.requestDeadline && (!activeTab || activeTab === 'deadlines'),
  );

  useEffect(() => {
    if (reviewRef.current && !busyRef.current && !order.permissions.acceptSubmission) {
      setStatusNotice(uiMessage('Состояние заказа изменилось. Форма проверки закрыта.'));
    }

    setReview(null);
  }, [order.lastSubmission?.id, order.status, order.permissions.acceptSubmission]);
  useEffect(() => {
    setDeadlineDecision(null);
  }, [order.pendingDeadlineRequest?.id, order.status]);
  useEffect(() => {
    if (!order.permissions.submit) {
      pendingUploads.discard();
      setDraft(null);
    }
  }, [order.permissions.submit, pendingUploads]);
  useEffect(() => {
    if (!order.permissions.requestDeadline) {
      setDeadlineDraft(null);
    }
  }, [order.permissions.requestDeadline]);
  useEffect(() => {
    if (activeTab && activeTab !== 'results') {
      setDraft((previous) => (hasSubmissionContent(previous) ? previous : null));
      setReview(null);
      setLibraryError(null);

      if (errorArea === 'submission') {
        setError(null);
        setErrorArea(null);
      }
    }

    if (activeTab && activeTab !== 'deadlines') {
      setDeadlineDraft((previous) => (hasDeadlineContent(previous) ? previous : null));
      setDeadlineDecision(null);

      if (errorArea === 'deadline') {
        setError(null);
        setErrorArea(null);
      }
    }
  }, [activeTab]);
  useEffect(() => {
    if (submissionVisible) {
      document.getElementById('submission-comment')?.focus();
    }
  }, [submissionVisible]);
  useEffect(() => {
    if (deadlineVisible) {
      document.getElementById('order-new-deadline')?.focus();
    }
  }, [deadlineVisible]);

  const locked = busy || uploading || needsRefresh;

  async function refresh() {
    setBusy(true);
    setError(null);
    setErrorArea(null);

    try {
      await onChange();
      setNeedsRefresh(false);
      setAttempt((value) => value + 1);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function sendOrderCommand(suffix, body, success, after) {
    setBusy(true);
    setError(null);
    setErrorArea(suffix.startsWith('submissions') ? 'submission' : 'deadline');

    let saved = false;

    try {
      await api(`${path}/${suffix}`, { method: 'POST', body });
      saved = true;
      after?.();
      await onChange();
      setSubmissionPage(1);
      setDeadlinePage(1);
      setAttempt((value) => value + 1);
    } catch (problem) {
      setError(
        saved
          ? {
              message: uiMessage(
                'Действие сохранено, но карточку не удалось обновить. Обновите данные заказа.',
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

  async function openSubmission() {
    setDraft((previous) => previous ?? createEmptySubmission());
    setError(null);
    setUploadError(null);
    setLibraryError(null);
    setAvailable([]);

    try {
      setAvailable((await api('/files')).files);
    } catch (problem) {
      setLibraryError(problem);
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
      const linksInput = document.getElementById('submission-links');

      if (linksInput && !validateLinksInput(linksInput.value)) {
        clearControlError(linksInput);
      }

      setDraft((previous) =>
        previous ? { ...previous, files: [...previous.files, uploaded] } : previous,
      );
    } catch (problem) {
      setUploadError(problem);
    } finally {
      setUploading(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setUploadError(null);

    const form = event.currentTarget;
    const linksInput = form.querySelector('#submission-links');
    const parsedLinks = draft.links
      .split('\n')
      .map((value) => value.trim())
      .filter(Boolean);
    const linksIssue = validateLinksInput(draft.links);

    if (linksInput) {
      if (linksIssue || (!parsedLinks.length && !draft.files.length)) {
        setControlError(
          linksInput,
          uiMessage(linksIssue ?? 'Добавьте хотя бы один файл или ссылку на результат'),
        );
        linksInput.focus({ preventScroll: false });

        return;
      }

      clearControlError(linksInput);
    }

    sendOrderCommand(
      'submissions',
      { comment: draft.comment, links: parsedLinks, fileIds: draft.files.map((file) => file.id) },
      t('Новая версия передана заказчику на проверку.'),
      () => {
        pendingUploads.commit();
        setDraft(null);
      },
    );
  }

  function sendDeadline(event) {
    event.preventDefault();
    setError(null);

    const form = event.currentTarget;
    const valid = markFormValidity(form);
    const dateInput = form.querySelector('#order-new-deadline');

    if (!valid) {
      return;
    }

    const proposed = new Date(deadlineDraft.date);

    if (!Number.isFinite(proposed.getTime())) {
      setControlError(
        dateInput,
        uiMessage('Введите корректную дату и время (максимальный год: {0})', [MAX_DATE_YEAR]),
      );
      dateInput?.focus();

      return;
    }

    if (proposed.getUTCFullYear() > MAX_DATE_YEAR) {
      setControlError(dateInput, uiMessage('Дата не может быть позже {0} года', [MAX_DATE_YEAR]));
      dateInput?.focus();

      return;
    }

    if (proposed.getUTCFullYear() < MIN_DATE_YEAR) {
      setControlError(dateInput, uiMessage('Дата не может быть раньше {0} года', [MIN_DATE_YEAR]));
      dateInput?.focus();

      return;
    }

    if (
      proposed.getTime() <= Date.now() ||
      (order.deadlineAt && proposed.getTime() === new Date(order.deadlineAt).getTime())
    ) {
      setControlError(dateInput, uiMessage('Укажите будущий срок, отличный от текущего'));
      dateInput?.focus();

      return;
    }

    sendOrderCommand(
      'deadline-requests',
      { proposedDeadlineAt: proposed.toISOString(), reason: deadlineDraft.reason },
      t('Запрос срока отправлен. Текущий срок изменится после одобрения.'),
      () => setDeadlineDraft(null),
    );
  }

  const freeFiles = available.filter(
    (file) => !file.inUse && !draft?.files.some((value) => value.id === file.id),
  );
  const feedback = errorArea === null && error && (
    <div className="order-work-feedback" aria-label={t('Действия с заказом')}>
      <ErrorMessage error={error} />
    </div>
  );
  const hasActions =
    (order.permissions.submit && !submissionVisible) ||
    order.permissions.acceptSubmission ||
    (order.permissions.requestDeadline && !deadlineVisible);
  const actions = hasActions && (
    <div className="order-primary-actions">
      {order.permissions.submit && !submissionVisible && (
        <button
          disabled={locked}
          onClick={() => {
            onOpenTab?.('results');
            openSubmission();
          }}
        >
          {t('Сдать результат')}
        </button>
      )}
      {order.permissions.acceptSubmission && (
        <button
          type="button"
          onClick={() => {
            onOpenTab?.('results');
            requestAnimationFrame(() => document.getElementById('submissions-heading')?.focus());
          }}
        >
          {t('Проверить результат')}
        </button>
      )}
      {order.permissions.requestDeadline && !deadlineVisible && (
        <button
          className="secondary"
          disabled={locked}
          onClick={() => {
            onOpenTab?.('deadlines');
            setDeadlineDraft((previous) => previous ?? { date: '', reason: '' });
            setError(null);
          }}
        >
          {t('Предложить новый срок')}
        </button>
      )}
    </div>
  );
  const submissionsPanel = (
    <section className="profile-card order-work-panel" aria-labelledby="submissions-heading">
      <div className="portfolio-heading">
        <div>
          <h2 id="submissions-heading" tabIndex={-1}>
            {t('Результаты работы')}
          </h2>
        </div>
        <button className="text-button" disabled={loading || busy} onClick={refresh}>
          {t('Обновить')}
        </button>
      </div>
      <ErrorMessage error={errorArea === 'submission' ? error : null} />
      {statusNotice && (
        <p role="status" className="profile-help">
          {t(statusNotice)}
        </p>
      )}
      {draft && order.permissions.submit && (
        <form noValidate className="order-work-form" onSubmit={submit}>
          <fieldset disabled={locked}>
            <legend>{t('Новая версия результата')}</legend>
            <div className="field">
              <label htmlFor="submission-comment">{t('Комментарий к результату')}</label>
              <textarea
                id="submission-comment"
                className="textarea-fixed"
                required
                data-max-length={5000}
                rows={4}
                value={draft.comment}
                onChange={(event) => setDraft({ ...draft, comment: event.target.value })}
              />
              <CharCounter value={draft.comment} max={5000} />
            </div>
            <div className="field">
              <label htmlFor="submission-links">{t('Ссылки на результат')}</label>
              <textarea
                id="submission-links"
                className="textarea-fixed"
                rows={2}
                value={draft.links}
                onChange={(event) => {
                  const nextLinks = event.target.value;

                  setDraft({ ...draft, links: nextLinks });

                  if (event.currentTarget.dataset.invalid === 'true') {
                    const issue = validateLinksInput(nextLinks);
                    const hasAnyResult =
                      nextLinks
                        .split('\n')
                        .map((value) => value.trim())
                        .filter(Boolean).length > 0 || draft.files.length > 0;

                    if (issue) {
                      setControlError(event.currentTarget, uiMessage(issue));
                    } else if (!hasAnyResult) {
                      setControlError(
                        event.currentTarget,
                        uiMessage('Добавьте хотя бы один файл или ссылку на результат'),
                      );
                    } else {
                      clearControlError(event.currentTarget);
                    }
                  }
                }}
              />
              <small>
                {t(
                  'До 5 полных ссылок http:// или https://, каждая с новой строки, до 2048 символов.',
                )}
              </small>
            </div>
            <h3>
              {t('Файлы результата: ')}
              {draft.files.length}/8
            </h3>
            {draft.files.length > 0 && (
              <AutoScrollList className="attachment-rows-scroll" count={draft.files.length}>
                {draft.files.map((file) => (
                  <div className="attachment-row" key={file.id}>
                    <FileLink file={file} privateFile />
                    <button
                      type="button"
                      className="text-button"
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
              {uploading ? t('Загружаем…') : t('+ Загрузить файл результата')}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,.txt,.docx,.zip,.mp4"
                disabled={locked || draft.files.length >= 8}
                onChange={addFile}
              />
            </label>
            <p className="profile-help">
              {t('Добавьте хотя бы один файл или ссылку.')}
              <br />
              {t('До 8 файлов по 10 МБ.')}
            </p>
            <ErrorMessage error={uploadError} />
            <ErrorMessage error={libraryError} />
            {showPreviouslyUploadedFiles && draft.files.length < 8 && freeFiles.length > 0 && (
              <details className="available-files">
                <summary>{t('Прикрепить свободный файл')}</summary>
                {freeFiles.map((file) => (
                  <button
                    type="button"
                    className="file-choice"
                    key={file.id}
                    onClick={() => setDraft({ ...draft, files: [...draft.files, file] })}
                  >
                    + {file.originalName}
                  </button>
                ))}
              </details>
            )}
            <p className="profile-help">{t('После отправки содержимое версии изменить нельзя.')}</p>
            <div className="proposal-actions">
              <button type="submit">{busy ? t('Отправляем…') : t('Передать на проверку')}</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  pendingUploads.discard();
                  setDraft(null);
                  setError(null);
                  setUploadError(null);
                }}
              >
                {t('Отменить сдачу')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {loading && !submissions ? (
        <p role="status">{t('Загружаем версии…')}</p>
      ) : loadError && !submissions ? (
        <>
          <ErrorMessage error={loadError} />
          <button className="text-button" onClick={() => setAttempt((value) => value + 1)}>
            {t('Повторить загрузку истории')}
          </button>
        </>
      ) : (
        <>
          {!submissions.items.length && (
            <p className="portfolio-empty">{t('Результаты еще не переданы на проверку.')}</p>
          )}
          {submissions.items.length > 0 && (
            <div className="audit-list">
              {submissions.items.map((item) => (
                <details className="audit-item compact-entry-item context-item" key={item.id}>
                  <summary className="audit-item-summary">
                    <span className="audit-item-main">
                      <span className="audit-item-title">
                        {t('Версия ')}
                        {item.version}
                      </span>
                      <span
                        className={`project-status status-${item.status.toLowerCase()} audit-item-badge`}
                      >
                        {getSubmissionStatusLabels()[item.status]}
                      </span>
                    </span>
                    <span className="audit-item-meta">
                      <span className="audit-item-date">{formatDate(item.createdAt)}</span>
                      <Icon name="chevron-down" className="audit-item-chevron" />
                    </span>
                  </summary>
                  <div className="audit-item-body">
                    <dl className="admin-user-meta complaint-item-meta">
                      <div>
                        <dt>{t('Дата передачи:')}</dt>
                        <dd>{formatDate(item.createdAt)}</dd>
                      </div>
                      {item.comment && (
                        <div className="admin-user-meta-block">
                          <dt>{t('Комментарий:')}</dt>
                          <dd className="public-description">{item.comment}</dd>
                        </div>
                      )}
                    </dl>
                    {item.links.length > 0 && (
                      <ul className="portfolio-links">
                        {item.links.map((link, index) => (
                          <li key={`${index}-${link}`}>
                            <Link href={link} target="_blank" rel="noopener noreferrer">
                              {link}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {item.files.length > 0 && (
                      <div className="attachment-list">
                        {item.files.map((file) => (
                          <FileLink key={file.id} file={file} privateFile />
                        ))}
                      </div>
                    )}
                    {item.reviewedAt && (
                      <div className="order-review-note">
                        <strong>
                          {item.status === 'ACCEPTED'
                            ? t('Заказчик принял версию')
                            : t('Замечания заказчика')}
                        </strong>
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Дата рассмотрения:')}</dt>
                            <dd>{formatDate(item.reviewedAt)}</dd>
                          </div>
                          <div className="admin-user-meta-block">
                            <dt>{t('Решение:')}</dt>
                            <dd className="public-description">
                              {item.reviewComment ??
                                t('Работа принята без дополнительных замечаний.')}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                    {item.id === order.lastSubmission?.id &&
                      item.status === 'SUBMITTED' &&
                      order.permissions.acceptSubmission && (
                        <>
                          {!review ? (
                            <div className="proposal-actions">
                              <button
                                disabled={locked}
                                onClick={() => {
                                  setStatusNotice('');
                                  setReview({ kind: 'accept', id: item.id, comment: '' });
                                  setError(null);
                                }}
                              >
                                {t('Принять результат')}
                              </button>
                              <button
                                className="secondary"
                                disabled={locked}
                                onClick={() => {
                                  setStatusNotice('');
                                  setReview({ kind: 'revision', id: item.id, comment: '' });
                                  setError(null);
                                }}
                              >
                                {t('Запросить доработку')}
                              </button>
                            </div>
                          ) : (
                            review.id === item.id && (
                              <form
                                noValidate
                                className="order-work-form"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  sendOrderCommand(
                                    `submissions/${review.id}/${review.kind}`,
                                    review.comment.trim() ? { comment: review.comment } : {},
                                    review.kind === 'accept'
                                      ? t('Результат принят. Заказ и проект завершены.')
                                      : t('Замечания переданы исполнителю. Ожидаем новую версию.'),
                                    () => setReview(null),
                                  );
                                }}
                              >
                                <fieldset disabled={locked}>
                                  <legend>
                                    {review.kind === 'accept'
                                      ? t('Принять версию {0}?', [item.version])
                                      : t('Доработка версии {0}', [item.version])}
                                  </legend>
                                  {review.kind === 'accept' && (
                                    <p className="profile-help">
                                      {t(
                                        'Заказ и проект будут завершены. Решение сохранится в истории.',
                                      )}
                                    </p>
                                  )}
                                  <div className="field">
                                    <label htmlFor="submission-review">
                                      {review.kind === 'accept'
                                        ? t('Комментарий к приемке (необязательно)')
                                        : t('Замечания к доработке')}
                                    </label>
                                    <textarea
                                      id="submission-review"
                                      className="textarea-fixed"
                                      required={review.kind === 'revision'}
                                      data-max-length={5000}
                                      rows={3}
                                      value={review.comment}
                                      onChange={(event) =>
                                        setReview({ ...review, comment: event.target.value })
                                      }
                                    />
                                    <CharCounter value={review.comment} max={5000} />
                                  </div>
                                  <div className="proposal-actions">
                                    <button type="submit">
                                      {busy
                                        ? t('Сохраняем…')
                                        : review.kind === 'accept'
                                          ? t('Подтвердить приемку')
                                          : t('Отправить замечания')}
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary"
                                      onClick={() => setReview(null)}
                                    >
                                      {t('Назад')}
                                    </button>
                                  </div>
                                </fieldset>
                              </form>
                            )
                          )}
                        </>
                      )}
                  </div>
                </details>
              ))}
            </div>
          )}
          <Pages
            data={submissions}
            page={submissionPage}
            setPage={setSubmissionPage}
            label={t('Страницы версий результата')}
            disabled={locked}
          />
        </>
      )}
    </section>
  );
  const deadlinesPanel = (
    <section className="profile-card order-work-panel" aria-labelledby="deadlines-heading">
      <div className="portfolio-heading">
        <div>
          <h2 id="deadlines-heading">{t('Изменение срока')}</h2>
        </div>
        <button className="text-button" disabled={loading || busy} onClick={refresh}>
          {t('Обновить')}
        </button>
      </div>
      <ErrorMessage error={errorArea === 'deadline' ? error : null} />
      {deadlineDraft && order.permissions.requestDeadline && (
        <form
          noValidate
          data-custom-validation="true"
          className="order-work-form"
          onSubmit={sendDeadline}
        >
          <fieldset disabled={locked}>
            <legend>{t('Запрос изменения срока')}</legend>
            <div className="field">
              <label htmlFor="order-new-deadline">{t('Предлагаемый срок')}</label>
              <input
                id="order-new-deadline"
                type="datetime-local"
                min={MIN_DATETIME_LOCAL}
                max={MAX_DATETIME_LOCAL}
                required
                value={deadlineDraft.date}
                onInput={() => {
                  if (errorArea === 'deadline') {
                    setError(null);
                  }
                }}
                onChange={(event) =>
                  setDeadlineDraft({ ...deadlineDraft, date: event.target.value })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="order-deadline-reason">{t('Причина изменения срока')}</label>
              <textarea
                id="order-deadline-reason"
                className="textarea-fixed"
                required
                data-max-length={1000}
                rows={3}
                value={deadlineDraft.reason}
                onChange={(event) => {
                  setDeadlineDraft({ ...deadlineDraft, reason: event.target.value });
                  if (errorArea === 'deadline') {
                    setError(null);
                  }
                }}
              />
              <CharCounter value={deadlineDraft.reason} max={1000} />
            </div>
            <div className="proposal-actions">
              <button type="submit">{busy ? t('Отправляем…') : t('Отправить запрос срока')}</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setDeadlineDraft(null);
                  setError(null);
                }}
              >
                {t('Отменить запрос')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {loading && !deadlines ? (
        <p role="status">{t('Загружаем историю сроков…')}</p>
      ) : (
        deadlines && (
          <>
            {!deadlines.items.length && (
              <p className="portfolio-empty">{t('Запросов изменения срока пока нет.')}</p>
            )}
            {deadlines.items.length > 0 && (
              <div className="audit-list">
                {deadlines.items.map((item) => (
                  <details className="audit-item compact-entry-item context-item" key={item.id}>
                    <summary className="audit-item-summary">
                      <span className="audit-item-main">
                        <span className="audit-item-title">
                          {t('Запрос от ')}
                          {formatDate(item.createdAt)}
                        </span>
                        <span
                          className={`project-status status-${item.status.toLowerCase()} audit-item-badge`}
                        >
                          {getDeadlineStatusLabels()[item.status]}
                        </span>
                      </span>
                      <span className="audit-item-meta">
                        <span className="audit-item-date">
                          → {formatDate(item.proposedDeadlineAt)}
                        </span>
                        <Icon name="chevron-down" className="audit-item-chevron" />
                      </span>
                    </summary>
                    <div className="audit-item-body">
                      <dl className="admin-user-meta complaint-item-meta">
                        <div>
                          <dt>{t('Прежний срок:')}</dt>
                          <dd>{formatDate(item.previousDeadlineAt)}</dd>
                        </div>
                        <div>
                          <dt>{t('Предложенный срок:')}</dt>
                          <dd>{formatDate(item.proposedDeadlineAt)}</dd>
                        </div>
                        <div className="admin-user-meta-block">
                          <dt>{t('Причина:')}</dt>
                          <dd className="public-description">{item.reason}</dd>
                        </div>
                      </dl>
                      {item.status === 'PENDING' && !item.isCurrent && (
                        <p className="profile-help">
                          {t('Запрос больше не актуален. Изменение срока по нему недоступно.')}
                        </p>
                      )}
                      {item.decidedAt && (
                        <div className="order-review-note">
                          <dl className="admin-user-meta complaint-item-meta">
                            <div>
                              <dt>{t('Дата рассмотрения:')}</dt>
                              <dd>{formatDate(item.decidedAt)}</dd>
                            </div>
                            <div className="admin-user-meta-block">
                              <dt>{t('Решение:')}</dt>
                              <dd className="public-description">
                                {item.decisionReason
                                  ? item.status === 'EXPIRED'
                                    ? (getDeadlineClosureReasons()[item.decisionReason] ??
                                      t('Запрос закрыт'))
                                    : item.decisionReason
                                  : t('Заказчик одобрил новый срок')}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )}
                      {item.id === order.pendingDeadlineRequest?.id &&
                        item.isCurrent &&
                        order.permissions.approveDeadline && (
                          <>
                            {!deadlineDecision ? (
                              <div className="proposal-actions">
                                <button
                                  disabled={locked}
                                  onClick={() => {
                                    setDeadlineDecision({
                                      kind: 'approve',
                                      id: item.id,
                                      reason: '',
                                    });
                                    setError(null);
                                  }}
                                >
                                  {t('Одобрить срок')}
                                </button>
                                <button
                                  className="secondary"
                                  disabled={locked}
                                  onClick={() => {
                                    setDeadlineDecision({
                                      kind: 'reject',
                                      id: item.id,
                                      reason: '',
                                    });
                                    setError(null);
                                  }}
                                >
                                  {t('Отклонить срок')}
                                </button>
                              </div>
                            ) : (
                              deadlineDecision.id === item.id && (
                                <form
                                  noValidate
                                  className="order-work-form"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    sendOrderCommand(
                                      `deadline-requests/${deadlineDecision.id}/${deadlineDecision.kind}`,
                                      deadlineDecision.reason.trim()
                                        ? { reason: deadlineDecision.reason }
                                        : {},
                                      deadlineDecision.kind === 'approve'
                                        ? t('Новый срок согласован.')
                                        : t('Запрос отклонен. Текущий срок сохранен.'),
                                      () => setDeadlineDecision(null),
                                    );
                                  }}
                                >
                                  <fieldset disabled={locked}>
                                    <legend>
                                      {deadlineDecision.kind === 'approve'
                                        ? t('Согласовать новый срок?')
                                        : t('Отклонение запроса срока')}
                                    </legend>
                                    <p className="profile-help">
                                      {deadlineDecision.kind === 'approve'
                                        ? t('Срок изменится с {0} на {1}.', [
                                            formatDate(item.previousDeadlineAt),
                                            formatDate(item.proposedDeadlineAt),
                                          ])
                                        : t('Согласованный срок останется прежним.')}
                                    </p>
                                    <div className="field">
                                      <label htmlFor="deadline-decision-reason">
                                        {deadlineDecision.kind === 'approve'
                                          ? t('Комментарий к решению (необязательно)')
                                          : t('Причина отклонения срока')}
                                      </label>
                                      <textarea
                                        id="deadline-decision-reason"
                                        className="textarea-fixed"
                                        required={deadlineDecision.kind === 'reject'}
                                        data-max-length={1000}
                                        rows={3}
                                        value={deadlineDecision.reason}
                                        onChange={(event) =>
                                          setDeadlineDecision({
                                            ...deadlineDecision,
                                            reason: event.target.value,
                                          })
                                        }
                                      />
                                      <CharCounter value={deadlineDecision.reason} max={1000} />
                                    </div>
                                    <div className="proposal-actions">
                                      <button type="submit">
                                        {busy
                                          ? t('Сохраняем…')
                                          : deadlineDecision.kind === 'approve'
                                            ? t('Подтвердить новый срок')
                                            : t('Подтвердить отказ')}
                                      </button>
                                      <button
                                        type="button"
                                        className="secondary"
                                        onClick={() => setDeadlineDecision(null)}
                                      >
                                        {t('Назад')}
                                      </button>
                                    </div>
                                  </fieldset>
                                </form>
                              )
                            )}
                          </>
                        )}
                    </div>
                  </details>
                ))}
              </div>
            )}
            <Pages
              data={deadlines}
              page={deadlinePage}
              setPage={setDeadlinePage}
              label={t('Страницы запросов срока')}
              disabled={locked}
            />
          </>
        )
      )}
    </section>
  );

  return renderLayout ? (
    renderLayout({ actions, feedback, submissions: submissionsPanel, deadlines: deadlinesPanel })
  ) : (
    <>
      {actions}
      {feedback}
      {submissionsPanel}
      {deadlinesPanel}
    </>
  );
}
