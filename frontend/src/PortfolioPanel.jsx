import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import { ErrorMessage, CharCounter, AutoScrollList, usePendingUploads } from './Ui.jsx';
import { Icon } from './Icon.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { IMAGE_ACCEPT, uploadFile as upload, uploadImage } from './files.js';
import {
  markFormValidity,
  setControlError,
  clearControlError,
  validatePortfolioSkillsInput,
  validateLinksInput,
} from './formValidation.js';

const accept = '.png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,.txt,.docx,.zip,.mp4';
const imageName = /\.(png|jpe?g|webp|gif|bmp)$/i;
const textName = /\.(txt|md|log|csv|json)$/i;
const videoName = /\.(mp4|webm|mov)$/i;
const sizeLabel = (size) =>
  size < 1024 * 1024
    ? t('{0} КБ', [Math.max(1, Math.ceil(size / 1024))])
    : t('{0} МБ', [(size / 1024 / 1024).toFixed(1)]);
const empty = () => ({
  title: '',
  description: '',
  experience: '',
  skills: [],
  links: [],
  files: [],
});
const showPreviouslyUploadedFiles = false;

function FileMiniThumb({ file, privateFile = false }) {
  const isImage = Boolean(
    file.mimeType?.startsWith('image/') || imageName.test(file.originalName ?? ''),
  );
  const isVideo = Boolean(
    file.mimeType?.startsWith('video/') || videoName.test(file.originalName ?? ''),
  );
  const [thumbUrl, setThumbUrl] = useState(
    isImage && !privateFile ? `/api/files/${file.id}` : null,
  );

  useEffect(() => {
    if (!isImage) {
      return undefined;
    }

    if (!privateFile) {
      setThumbUrl(`/api/files/${file.id}`);

      return undefined;
    }

    let active = true;
    let objectUrl = null;

    api(`/files/${file.id}`, { responseType: 'blob' })
      .then((blob) => {
        if (!active) {
          return;
        }

        objectUrl = URL.createObjectURL(blob);
        setThumbUrl(objectUrl);
      })
      .catch(() => {});

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [file.id, isImage, privateFile]);

  return (
    <span className="attachment-mini-thumb" aria-hidden="true">
      {isImage ? (
        thumbUrl ? (
          <img src={thumbUrl} alt="" />
        ) : (
          <Icon name="photo" />
        )
      ) : (
        <Icon name={isVideo ? 'film' : 'document-text'} />
      )}
    </span>
  );
}

export function FileLink({ file, privateFile = false, preview = false }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [thumbUrl, setThumbUrl] = useState(null);
  const [textSnippet, setTextSnippet] = useState('');
  const isImage = Boolean(
    file.mimeType?.startsWith('image/') || imageName.test(file.originalName ?? ''),
  );
  const isText = Boolean(
    file.mimeType?.startsWith('text/') || textName.test(file.originalName ?? ''),
  );
  const isVideo = Boolean(
    file.mimeType?.startsWith('video/') || videoName.test(file.originalName ?? ''),
  );

  useEffect(() => {
    if (!preview || (!isImage && !isText)) {
      return;
    }

    if (isImage && !privateFile) {
      setThumbUrl(`/api/files/${file.id}`);

      return;
    }

    let active = true;
    let objectUrl = null;

    api(`/files/${file.id}`, { responseType: 'blob' })
      .then(async (blob) => {
        if (!active) {
          return;
        }

        if (isImage) {
          objectUrl = URL.createObjectURL(blob);
          setThumbUrl(objectUrl);
        } else if (isText) {
          const text = (await blob.text()).replace(/\s+/g, ' ').trim();

          if (active && text) {
            setTextSnippet(text.length > 140 ? `${text.slice(0, 140)}…` : text);
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [file.id, isImage, isText, preview, privateFile]);

  async function download(event) {
    if (!privateFile) {
      return;
    }

    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const blob = await api(`/files/${file.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');

      link.href = url;
      link.download = file.originalName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  // Режим карточного предпросмотра сохранен для будущей доработки (диплом): включается через useAttachmentPreviewCards = true.
  if (preview) {
    return (
      <div className={`attachment-preview${isImage ? ' attachment-preview-image' : ''}`}>
        <Link
          className="attachment-preview-link"
          href={`/api/files/${file.id}`}
          target={privateFile ? undefined : '_blank'}
          rel="noopener noreferrer"
          onClick={download}
          aria-disabled={busy}
        >
          {isImage ? (
            <span className="attachment-thumb">
              {thumbUrl ? <img src={thumbUrl} alt={file.originalName} /> : <Icon name="photo" />}
            </span>
          ) : (
            <span className="attachment-file-icon" aria-hidden="true">
              <Icon name={isVideo ? 'film' : 'document-text'} />
            </span>
          )}
          <span className="attachment-preview-meta">
            <span className="attachment-preview-name">
              {busy ? t('Загружаем…') : file.originalName}
            </span>
            <small>{sizeLabel(file.sizeBytes)}</small>
            {!isImage && textSnippet && (
              <span className="attachment-text-snippet">{textSnippet}</span>
            )}
          </span>
        </Link>
        <ErrorMessage error={error} />
      </div>
    );
  }

  return (
    <div className="attachment">
      <Link
        className="attachment-item-link"
        href={`/api/files/${file.id}`}
        target={privateFile ? undefined : '_blank'}
        rel="noopener noreferrer"
        onClick={download}
        aria-disabled={busy}
      >
        <FileMiniThumb file={file} privateFile={privateFile} />
        <span>{busy ? t('Загружаем…') : file.originalName}</span>
      </Link>
      <small>{sizeLabel(file.sizeBytes)}</small>
      <ErrorMessage error={error} />
    </div>
  );
}

export function AvatarEditor({ fileId, onChange }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  async function change(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    setConfirmAction(null);
    setBusy(true);
    setError(null);

    let uploaded;

    try {
      uploaded = await uploadImage(file);

      const result = await api('/me/avatar', { method: 'PUT', body: { fileId: uploaded.id } });

      onChange(result.avatarFileId);
    } catch (problem) {
      setError(problem);

      if (uploaded) {
        await api(`/files/${uploaded.id}`, { method: 'DELETE' }).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeAvatar() {
    setConfirmAction(null);
    setBusy(true);
    setError(null);

    try {
      await api('/me/avatar', { method: 'DELETE' });
      onChange(null);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="avatar-editor">
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept={IMAGE_ACCEPT}
        disabled={busy}
        onChange={change}
      />
      {confirmAction === 'pick' ? (
        <div
          className="inline-confirm inline-confirm-compact"
          role="group"
          aria-label={t('Подтверждение')}
        >
          <span>{fileId ? t('Заменить текущий аватар?') : t('Выбрать файл для аватара?')}</span>
          <div className="inline-confirm-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setConfirmAction(null);
                inputRef.current?.click();
              }}
            >
              {t('Выбрать файл')}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setConfirmAction(null)}
            >
              {t('Отмена')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => setConfirmAction('pick')}
        >
          {busy ? t('Сохраняем…') : t('Выбрать аватар')}
        </button>
      )}
      <p className="profile-help">
        {t('PNG, JPEG, GIF, BMP или WebP, до 10 МБ. Аватар виден в публичном профиле.')}
      </p>
      {fileId &&
        (confirmAction === 'delete' ? (
          <div
            className="inline-confirm inline-confirm-compact"
            role="group"
            aria-label={t('Подтверждение')}
          >
            <span>{t('Точно удалить?')}</span>
            <div className="inline-confirm-actions">
              <button
                type="button"
                className="text-button danger"
                disabled={busy}
                onClick={removeAvatar}
              >
                {t('Да, удалить')}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
              >
                {t('Отмена')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setConfirmAction('delete')}
          >
            {t('Удалить аватар')}
          </button>
        ))}
      <ErrorMessage error={error} />
    </div>
  );
}

export function PortfolioPanel({ userId, editable = false }) {
  const [items, setItems] = useState([]);
  const [available, setAvailable] = useState([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState(null);
  const [links, setLinks] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmFileId, setConfirmFileId] = useState(null);
  const pendingUploads = usePendingUploads();
  const path = editable ? '/me/portfolio' : `/users/${encodeURIComponent(userId)}/portfolio`;

  async function files() {
    const result = await api('/files');

    setAvailable(result.files);
  }

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError(null);
    Promise.all([api(path), editable ? api('/files') : Promise.resolve({ files: [] })])
      .then(([data, library]) => {
        if (active) {
          setItems(data.items);
          setAvailable(library.files);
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
  }, [path, editable, attempt]);

  useRealtimeRefresh(
    ['portfolio'],
    () => {
      Promise.all([api(path), editable ? api('/files') : Promise.resolve({ files: [] })])
        .then(([data, library]) => {
          setItems(data.items);
          setAvailable(library.files);
        })
        .catch(() => {});
    },
    { match: (detail) => editable || !detail.userId || detail.userId === userId },
  );

  function edit(item) {
    pendingUploads.discard();
    setDraft({ ...item, files: [...item.files] });
    setLinks(item.links.join('\n'));
    setError(null);
    setUploadError(null);
    setMessage('');
    setConfirmId(null);
    setConfirmSave(false);
    document.getElementById('portfolio-heading')?.scrollIntoView({ block: 'start' });
  }

  async function commitSave() {
    setConfirmSave(false);
    setBusy(true);
    setError(null);

    try {
      const { item } = await api(draft.id ? `${path}/${draft.id}` : path, {
        method: draft.id ? 'PUT' : 'POST',
        body: {
          title: draft.title,
          description: draft.description,
          experience: draft.experience,
          skills: (draft.skills ?? []).map((value) => value.trim()).filter(Boolean),
          links: links
            .split('\n')
            .map((value) => value.trim())
            .filter(Boolean),
          fileIds: draft.files.map((file) => file.id),
        },
      });

      setItems((previous) =>
        draft.id
          ? previous.map((value) => (value.id === item.id ? item : value))
          : [item, ...previous],
      );
      pendingUploads.commit();
      setDraft(null);
      setUploadError(null);
      setMessage(uiMessage('Работа сохранена'));
      await files();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  function save(event) {
    event.preventDefault();
    setError(null);
    setUploadError(null);

    const form = event.currentTarget;
    let valid = markFormValidity(form);
    const skillsInput = form.querySelector('#portfolio-skills');
    const linksInput = form.querySelector('#portfolio-links');
    const skillsIssue = validatePortfolioSkillsInput(draft.skills);
    const linksIssue = validateLinksInput(links);

    if (skillsInput) {
      if (skillsIssue) {
        setControlError(skillsInput, uiMessage(skillsIssue));
        if (valid) {
          skillsInput.focus({ preventScroll: false });
        }
        valid = false;
      } else {
        clearControlError(skillsInput);
      }
    }

    if (linksInput) {
      if (linksIssue) {
        setControlError(linksInput, uiMessage(linksIssue));
        if (valid) {
          linksInput.focus({ preventScroll: false });
        }
        valid = false;
      } else {
        clearControlError(linksInput);
      }
    }

    if (!valid) {
      return;
    }

    setConfirmSave(true);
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
      const saved = await upload(file);

      pendingUploads.track(saved.id);
      setDraft((previous) => ({ ...previous, files: [...previous.files, saved] }));
      await files();
    } catch (problem) {
      setUploadError(problem);
    } finally {
      setUploading(false);
    }
  }

  async function removeItem(id) {
    setBusy(true);
    setError(null);

    try {
      await api(`${path}/${id}`, { method: 'DELETE' });
      setItems((previous) => previous.filter((item) => item.id !== id));
      setConfirmId(null);
      setMessage(uiMessage('Работа и ее вложения удалены'));
      await files();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  const locked = busy || uploading;

  return (
    <section className="profile-card portfolio-panel" aria-labelledby="portfolio-heading">
      <div className="portfolio-heading">
        <div>
          <h2 id="portfolio-heading">{t('Портфолио')}</h2>
        </div>
        {editable && !draft && (
          <button className="secondary" disabled={locked || loading} onClick={() => edit(empty())}>
            {t('+ Добавить работу')}
          </button>
        )}
      </div>
      <p className="profile-help">
        {editable
          ? t(
              'Расскажите о своих работах. Сохраненные работы и вложения видны всем в публичном профиле.',
            )
          : t('Проекты и результаты, которыми поделился пользователь.')}
      </p>
      {loading ? (
        <p role="status">{t('Загружаем портфолио…')}</p>
      ) : (
        <>
          <ErrorMessage error={error} />
          {error && !draft && (
            <button className="text-button" onClick={() => setAttempt((value) => value + 1)}>
              {t('Обновить список')}
            </button>
          )}
          {draft && (
            <form
              noValidate
              data-custom-validation="true"
              className="portfolio-form"
              onSubmit={save}
            >
              <fieldset disabled={locked}>
                <legend>{draft.id ? t('Редактирование работы') : t('Новая работа')}</legend>
                <div className="field">
                  <label htmlFor="portfolio-title">{t('Название работы')}</label>
                  <input
                    id="portfolio-title"
                    required
                    data-max-length={200}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                  <CharCounter value={draft.title} max={200} />
                </div>
                <div className="field">
                  <label htmlFor="portfolio-description">{t('Описание работы')}</label>
                  <textarea
                    id="portfolio-description"
                    className="textarea-fixed"
                    required
                    data-max-length={5000}
                    rows={5}
                    value={draft.description}
                    onChange={(event) => {
                      setDraft({ ...draft, description: event.target.value });
                      setConfirmSave(false);
                    }}
                  />
                  <CharCounter value={draft.description} max={5000} />
                </div>
                <div className="field">
                  <label htmlFor="portfolio-experience">{t('Опыт и ваша роль в работе')}</label>
                  <textarea
                    id="portfolio-experience"
                    className="textarea-fixed"
                    rows={3}
                    data-max-length={5000}
                    value={draft.experience ?? ''}
                    onChange={(event) => {
                      setDraft({ ...draft, experience: event.target.value });
                      setConfirmSave(false);
                    }}
                  />
                  <CharCounter value={draft.experience} max={5000} />
                </div>
                <div className="field">
                  <label htmlFor="portfolio-skills">{t('Навыки этой работы через запятую')}</label>
                  <input
                    id="portfolio-skills"
                    value={(draft.skills ?? []).join(',')}
                    onChange={(event) => {
                      const nextSkills = event.target.value.split(',');
                      const issue = validatePortfolioSkillsInput(nextSkills);

                      setDraft({ ...draft, skills: nextSkills });
                      setConfirmSave(false);

                      if (issue) {
                        setControlError(event.currentTarget, uiMessage(issue));
                      } else {
                        clearControlError(event.currentTarget);
                      }
                    }}
                  />
                  {(() => {
                    const skillsCount = (draft.skills ?? [])
                      .map((value) => value.trim())
                      .filter(Boolean).length;

                    return (
                      <small className={`char-counter${skillsCount > 50 ? ' is-over' : ''}`}>
                        {skillsCount} / 50
                      </small>
                    );
                  })()}
                  <small>{t('До 50 навыков через запятую, каждый до 100 символов.')}</small>
                </div>
                <div className="field">
                  <label htmlFor="portfolio-links">{t('Ссылки на результат')}</label>
                  <textarea
                    id="portfolio-links"
                    className="textarea-fixed"
                    rows={2}
                    value={links}
                    onChange={(event) => {
                      const nextLinks = event.target.value;

                      setLinks(nextLinks);
                      setConfirmSave(false);

                      if (event.currentTarget.dataset.invalid === 'true') {
                        const issue = validateLinksInput(nextLinks);

                        if (issue) {
                          setControlError(event.currentTarget, uiMessage(issue));
                        } else {
                          clearControlError(event.currentTarget);
                        }
                      }
                    }}
                    aria-describedby="portfolio-links-help"
                  />
                  <small id="portfolio-links-help">
                    {t(
                      'До 5 ссылок http:// или https://, каждая с новой строки, до 2048 символов.',
                    )}
                  </small>
                </div>
                <div className="portfolio-attachments">
                  <h3>
                    {t('Вложения: ')}
                    {draft.files.length}/8
                  </h3>
                  {draft.files.length > 0 && (
                    <AutoScrollList className="attachment-rows-scroll" count={draft.files.length}>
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
                  <label className={`upload-label ${draft.files.length >= 8 ? 'disabled' : ''}`}>
                    {uploading ? t('Загружаем…') : t('+ Загрузить файл')}
                    <input
                      type="file"
                      accept={accept}
                      disabled={draft.files.length >= 8 || locked}
                      onChange={addFile}
                    />
                  </label>
                  <p className="profile-help">
                    {t('PNG, JPEG, WebP, GIF, BMP, PDF, TXT, DOCX, ZIP, MP4. До 10 МБ на файл.')}
                  </p>
                  <ErrorMessage error={uploadError} />
                  {showPreviouslyUploadedFiles &&
                    draft.files.length < 8 &&
                    available.filter(
                      (file) => !file.inUse && !draft.files.some((value) => value.id === file.id),
                    ).length > 0 && (
                      <div className="available-files">
                        <p className="profile-help">{t('Или прикрепите загруженный файл:')}</p>
                        {available
                          .filter(
                            (file) =>
                              !file.inUse && !draft.files.some((value) => value.id === file.id),
                          )
                          .map((file) => (
                            <button
                              type="button"
                              key={file.id}
                              className="file-choice"
                              onClick={() => {
                                setDraft({ ...draft, files: [...draft.files, file] });
                                setConfirmSave(false);
                              }}
                            >
                              <FileMiniThumb file={file} privateFile />
                              <span>+ {file.originalName}</span>
                            </button>
                          ))}
                      </div>
                    )}
                </div>
                {confirmSave ? (
                  <div className="inline-confirm" role="group" aria-label={t('Подтверждение')}>
                    <span>{t('Действительно сохранить работу?')}</span>
                    <div className="inline-confirm-actions">
                      <button type="button" onClick={commitSave}>
                        {busy ? t('Сохраняем…') : t('Да, сохранить')}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setConfirmSave(false)}
                      >
                        {t('Отмена')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="profile-form-actions">
                    <button type="submit">{busy ? t('Сохраняем…') : t('Сохранить работу')}</button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        pendingUploads.discard();
                        setDraft(null);
                        setConfirmSave(false);
                        setError(null);
                        setUploadError(null);
                      }}
                    >
                      {t('Отменить')}
                    </button>
                  </div>
                )}
              </fieldset>
            </form>
          )}
          {!draft && items.length > 0 && (
            <div
              className={editable ? 'portfolio-items' : 'portfolio-items portfolio-items-scroll'}
            >
              {items.map((item) => {
                const coverFile = item.files.find((file) => file.mimeType.startsWith('image/'));

                return (
                  <article
                    className={`portfolio-item${coverFile ? ' portfolio-item-with-cover' : ''}`}
                    key={item.id}
                  >
                    {coverFile && (
                      <img
                        className="portfolio-cover"
                        src={`/api/files/${coverFile.id}`}
                        alt=""
                        loading="lazy"
                      />
                    )}
                    <div className="portfolio-item-body">
                      <h3>{item.title}</h3>
                      <div className="portfolio-item-content">
                        <p className="public-description">{item.description}</p>
                        {item.experience && <p className="public-description">{item.experience}</p>}
                        {(item.skills ?? []).length > 0 && (
                          <div className="profile-tags">
                            {(item.skills ?? []).map((skill) => (
                              <span key={skill}>{skill}</span>
                            ))}
                          </div>
                        )}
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
                              <FileLink key={file.id} file={file} />
                            ))}
                          </div>
                        )}
                      </div>
                      {editable && (
                        <div className="portfolio-actions">
                          <button
                            className="text-button"
                            disabled={locked || Boolean(draft)}
                            onClick={() => edit(item)}
                          >
                            {t('Редактировать')}
                          </button>
                          {confirmId === item.id ? (
                            <>
                              <span>{t('Удалить работу и вложения?')}</span>
                              <button
                                className="text-button danger"
                                disabled={locked}
                                onClick={() => removeItem(item.id)}
                              >
                                {t('Да, удалить')}
                              </button>
                              <button
                                className="text-button"
                                disabled={locked}
                                onClick={() => setConfirmId(null)}
                              >
                                {t('Отмена')}
                              </button>
                            </>
                          ) : (
                            <button
                              className="text-button danger"
                              disabled={locked || Boolean(draft)}
                              onClick={() => setConfirmId(item.id)}
                            >
                              {t('Удалить работу')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {!items.length && !draft && (
            <div className="portfolio-empty">
              {editable
                ? t('Здесь появятся ваши проекты, примеры работ и результаты.')
                : t('Пользователь пока не добавил работы.')}
            </div>
          )}
          {showPreviouslyUploadedFiles &&
            editable &&
            available.some((file) => !file.inUse) &&
            !draft && (
              <details className="unused-files">
                <summary>
                  {t('Свободные файлы: ')}
                  {available.filter((file) => !file.inUse).length}
                </summary>
                <div className="attachment-rows-scroll">
                  {available
                    .filter((file) => !file.inUse)
                    .map((file) => (
                      <div className="attachment-row" key={file.id}>
                        <FileLink file={file} privateFile />
                        {confirmFileId === file.id ? (
                          <div
                            className="inline-confirm-row"
                            role="group"
                            aria-label={t('Подтверждение')}
                          >
                            <span>{t('Точно удалить?')}</span>
                            <button
                              type="button"
                              className="text-button danger"
                              disabled={locked}
                              onClick={async () => {
                                setConfirmFileId(null);
                                setBusy(true);
                                setError(null);

                                try {
                                  await api(`/files/${file.id}`, { method: 'DELETE' });
                                  await files();
                                } catch (problem) {
                                  setError(problem);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              {t('Да, удалить')}
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              disabled={locked}
                              onClick={() => setConfirmFileId(null)}
                            >
                              {t('Отмена')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="text-button danger"
                            disabled={locked}
                            onClick={() => setConfirmFileId(file.id)}
                          >
                            {t('Удалить файл')}
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </details>
            )}
        </>
      )}
      <p className="save-message" role="status">
        {t(message)}
      </p>
    </section>
  );
}
