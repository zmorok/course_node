import { getLocation } from './navigation.js';
import { uiMessage, t, locale } from './i18n.js';
import React, { useState } from 'react';
import { ApiError, api } from './api.js';
import { Icon } from './Icon.jsx';
import { useRemote, RemoteState, Pages, ErrorMessage } from './Ui.jsx';

export function ImportedAudit() {
  const [page, setPage] = useState(1);
  const remote = useRemote(`/admin/audit/imported?page=${page}`);

  return (
    <section className="profile-card">
      <h2>{t('Импортированный архив')}</h2>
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
                  const summaryTitle =
                    item.original_data?.event_type ||
                    item.original_data?.action ||
                    item.original_data?.EventType ||
                    t('Запись архива');

                  return (
                    <details className="audit-item compact-entry-item context-item" key={item.id}>
                      <summary className="audit-item-summary">
                        <span className="audit-item-main">
                          <span className="audit-item-title">{summaryTitle}</span>
                        </span>
                        <span className="audit-item-meta">
                          <span className="audit-item-date">
                            {new Date(item.imported_at).toLocaleString(locale())}
                          </span>
                          <Icon name="chevron-down" className="audit-item-chevron" />
                        </span>
                      </summary>
                      <div className="audit-item-body">
                        <dl className="admin-user-meta complaint-item-meta">
                          <div>
                            <dt>{t('Импортировано:')}</dt>
                            <dd>{new Date(item.imported_at).toLocaleString(locale())}</dd>
                          </div>
                        </dl>
                        <pre className="audit-details">
                          {JSON.stringify(item.original_data, null, 2)}
                        </pre>
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
            <Pages data={remote.data} onPage={setPage} />
          </>
        )}
      </RemoteState>
    </section>
  );
}

export function AuditTransfer({ showArchive, onToggleArchive, onImported, compact = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [internalShow, setInternalShow] = useState(false);
  const [internalVersion, setInternalVersion] = useState(0);
  const managed = typeof onToggleArchive === 'function';
  const show = managed ? Boolean(showArchive) : internalShow;

  async function download() {
    setBusy(true);
    setError(null);

    try {
      const blob = await api(`/admin/audit/export${getLocation().search}`, {
        responseType: 'blob',
      });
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

      setNotice(
        uiMessage('Импортировано: {0}. Повторных записей: {1}.', [
          result.imported,
          result.duplicates,
        ]),
      );

      if (managed) {
        onImported?.();
      } else {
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
        <button disabled={busy} onClick={download}>
          {t('Экспортировать JSON')}
        </button>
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
