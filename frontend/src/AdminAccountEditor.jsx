import { navigate } from './navigation.js';
import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { api } from './api.js';
import { ErrorMessage, CharCounter } from './Ui.jsx';

const fields = () => [
  ['firstName', t('Имя'), 100, 'text', t('Введите имя')],
  ['lastName', t('Фамилия'), 100, 'text', t('Введите фамилию')],
  ['middleName', t('Отчество'), 100, 'text', t('Введите отчество')],
  ['username', t('Имя пользователя'), 40, 'text', t('a-z, 0-9, _, от 3 симв.')],
  ['email', 'Email', 254, 'email', 'name@example.com'],
  ['phone', t('Телефон'), 25, 'tel', '+375 (29) 123-45-67'],
  ['headline', t('Специализация'), 200, 'text', t('Например, Frontend-разработчик')],
  ['city', t('Город'), 100, 'text', t('Введите город')],
  ['country', t('Страна'), 100, 'text', t('Введите страну')],
];

const buildDraft = (user) =>
  Object.fromEntries([
    ...fields().map(([key]) => [key, user?.[key] ?? '']),
    ['gender', user?.gender ?? ''],
    ['role', user?.role ?? 'CLIENT'],
    ['password', ''],
    ['newPassword', ''],
  ]);

export function AdminAccountEditor({
  user,
  currentAdminId = null,
  onSaved,
  middleAction = null,
  extraAction = null,
  extraOpen = false,
  extraPanel = null,
}) {
  const Heading = user ? 'h2' : 'h1';
  const creating = !user;
  const isSelf = !creating && Boolean(currentAdminId && user?.id === currentAdminId);
  const [open, setOpen] = useState(creating);
  const [draft, setDraft] = useState(() => buildDraft(user));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState('');

  const knownFieldKeys = new Set([
    ...fields().map(([key]) => key),
    'gender',
    'role',
    'password',
    'newPassword',
    'reason',
  ]);
  const fieldIssue = (key) => error?.details?.find((item) => item.field === `body.${key}`);
  const unmappedIssues =
    error?.details?.filter(
      (item) => !item.field?.startsWith('body.') || !knownFieldKeys.has(item.field.slice(5)),
    ) ?? [];
  const topError =
    error && (!error.details?.length || unmappedIssues.length > 0)
      ? unmappedIssues.length !== (error.details?.length ?? 0)
        ? { ...error, details: unmappedIssues }
        : error
      : null;

  function clearFieldIssue(key) {
    if (!error?.details?.some((item) => item.field === `body.${key}`)) {
      return;
    }

    const remaining = error.details.filter((item) => item.field !== `body.${key}`);

    setError(remaining.length > 0 ? { ...error, details: remaining } : null);
  }

  if (user?.deletedAt) {
    return <p className="profile-help">{t('Аккаунт удален. История работы сохранена.')}</p>;
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    let body;

    if (creating) {
      const { newPassword, ...values } = draft;

      body = values;
    } else {
      body = Object.fromEntries(
        [...fields().map(([key]) => key), 'gender', 'role']
          .filter((key) => (user[key] ?? '') !== draft[key])
          .map((key) => [key, draft[key]]),
      );

      if (draft.newPassword) {
        body.newPassword = draft.newPassword;
      }
    }

    if (!Object.keys(body).length) {
      setOpen(false);
      setBusy(false);

      return;
    }

    try {
      const result = await api(creating ? '/admin/users' : `/admin/users/${user.id}`, {
        method: creating ? 'POST' : 'PATCH',
        body,
      });

      if (creating) {
        navigate(`/admin/users/${result.user.id}`);
      } else {
        setOpen(false);
        setDraft({ ...draft, newPassword: '' });
        await onSaved?.();
      }
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }

  async function remove(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      await api(`/admin/users/${user.id}`, { method: 'DELETE', body: { reason } });
      navigate('/admin/users');
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  return (
    <section className={`profile-card${creating ? ' admin-account-create' : ''}`}>
      <Heading>{creating ? t('Создать пользователя') : t('Управление аккаунтом')}</Heading>
      <ErrorMessage error={topError} />
      {!open && !removing && !extraOpen && (
        <div className="proposal-actions">
          <button
            onClick={() => {
              setDraft(buildDraft(user));
              setError(null);
              setOpen(true);
            }}
          >
            {isSelf ? t('Изменить данные') : t('Изменить данные и роль')}
          </button>
          {middleAction}
          {!isSelf && (
            <button className="secondary danger" onClick={() => setRemoving(true)}>
              {t('Удалить пользователя')}
            </button>
          )}
          {extraAction}
        </div>
      )}
      {!open && !removing && extraPanel}
      {removing && (
        <form noValidate className="admin-delete-form" onSubmit={remove}>
          <fieldset disabled={busy}>
            <p className="profile-help">
              {t(
                'Аккаунт будет закрыт, сессии завершены, личные данные очищены. История заказов и аудита сохранится.',
              )}
            </p>
            <div className="field">
              <label htmlFor="admin-delete-reason">{t('Причина удаления')}</label>
              <textarea
                id="admin-delete-reason"
                name="reason"
                className="textarea-fixed"
                rows={3}
                required
                data-max-length={1000}
                placeholder={t('Укажите причину удаления аккаунта')}
                value={reason}
                aria-invalid={Boolean(fieldIssue('reason'))}
                aria-describedby={fieldIssue('reason') ? 'admin-delete-reason-error' : undefined}
                onChange={(event) => {
                  setReason(event.target.value);
                  clearFieldIssue('reason');
                }}
              />
              <CharCounter value={reason} max={1000} />
              {fieldIssue('reason') && (
                <small className="field-error" id="admin-delete-reason-error">
                  {t(fieldIssue('reason').message)}
                </small>
              )}
            </div>
            <div className="proposal-actions">
              <button>{t('Подтвердить удаление')}</button>
              <button type="button" className="secondary" onClick={() => setRemoving(false)}>
                {t('Отмена')}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {open && (
        <form noValidate onSubmit={save}>
          <fieldset disabled={busy}>
            <div className={creating ? 'profile-fields admin-create-fields' : 'profile-fields'}>
              {fields().map(([key, label, max, type = 'text', placeholder]) => {
                const issue = fieldIssue(key);

                return (
                  <div className="field" key={key}>
                    <label htmlFor={`admin-edit-${key}`}>{label}</label>
                    <input
                      id={`admin-edit-${key}`}
                      name={key}
                      type={type}
                      inputMode={key === 'phone' ? 'tel' : undefined}
                      placeholder={placeholder}
                      minLength={key === 'username' ? 3 : undefined}
                      data-max-length={max}
                      pattern={
                        key === 'username'
                          ? '[A-Za-z0-9_]{3,40}'
                          : key === 'phone'
                            ? '\\+[1-9](?:[ \\(\\)\\-]{0,3}[0-9]){6,14}'
                            : undefined
                      }
                      data-pattern-message={
                        key === 'username'
                          ? 'Имя пользователя: 3–40 символов (латиница, цифры и _)'
                          : key === 'phone'
                            ? 'Телефон: начните с +, от 7 до 15 цифр (например, +375 (29) 123-45-67)'
                            : undefined
                      }
                      data-length-message={
                        key === 'username'
                          ? 'Имя пользователя: 3–40 символов (латиница, цифры и _)'
                          : undefined
                      }
                      required={['firstName', 'lastName', 'email', 'username'].includes(key)}
                      value={draft[key]}
                      aria-invalid={Boolean(issue)}
                      aria-describedby={issue ? `admin-edit-${key}-error` : undefined}
                      onChange={(event) => {
                        setDraft({ ...draft, [key]: event.target.value });
                        clearFieldIssue(key);
                      }}
                    />
                    {issue && (
                      <small className="field-error" id={`admin-edit-${key}-error`}>
                        {t(issue.message)}
                      </small>
                    )}
                  </div>
                );
              })}
              <div className="field">
                <label htmlFor="admin-edit-gender">{t('Пол')}</label>
                <select
                  id="admin-edit-gender"
                  name="gender"
                  value={draft.gender}
                  aria-invalid={Boolean(fieldIssue('gender'))}
                  onChange={(event) => {
                    setDraft({ ...draft, gender: event.target.value });
                    clearFieldIssue('gender');
                  }}
                >
                  <option value="">{t('Не указан')}</option>
                  <option value="Male">{t('Мужской')}</option>
                  <option value="Female">{t('Женский')}</option>
                  <option value="Other">{t('Другой')}</option>
                </select>
                {fieldIssue('gender') && (
                  <small className="field-error">{t(fieldIssue('gender').message)}</small>
                )}
              </div>
              <div className="field">
                <label htmlFor="admin-edit-role">{t('Роль')}</label>
                <select
                  id="admin-edit-role"
                  name="role"
                  disabled={isSelf}
                  value={draft.role}
                  aria-invalid={Boolean(fieldIssue('role'))}
                  onChange={(event) => {
                    setDraft({ ...draft, role: event.target.value });
                    clearFieldIssue('role');
                  }}
                >
                  <option value="CLIENT">{t('Клиент')}</option>
                  <option
                    value="ADMIN"
                    disabled={!creating && user?.status === 'BLOCKED' && user?.role !== 'ADMIN'}
                  >
                    {t('Администратор')}
                  </option>
                </select>
                {isSelf && <small>{t('Нельзя изменить собственную роль')}</small>}
                {!creating && user?.status === 'BLOCKED' && user?.role !== 'ADMIN' && (
                  <small>
                    {t('Сначала снимите блокировку, прежде чем назначить администратором')}
                  </small>
                )}
                {fieldIssue('role') && (
                  <small className="field-error">{t(fieldIssue('role').message)}</small>
                )}
              </div>
              {(() => {
                const passwordKey = creating ? 'password' : 'newPassword';
                const passwordIssue = fieldIssue(passwordKey);

                return (
                  <div className="field">
                    <label htmlFor="admin-edit-password">
                      {creating ? t('Пароль') : t('Новый пароль (необязательно)')}
                    </label>
                    <input
                      id="admin-edit-password"
                      name={passwordKey}
                      type="password"
                      placeholder={
                        creating
                          ? t('От 12 до 128 символов')
                          : t('Оставьте пустым, чтобы не менять')
                      }
                      autoComplete="new-password"
                      required={creating}
                      minLength={12}
                      data-max-length="128"
                      data-length-message="Пароль должен содержать от 12 до 128 символов"
                      value={draft[passwordKey]}
                      aria-invalid={Boolean(passwordIssue)}
                      aria-describedby={passwordIssue ? 'admin-edit-password-error' : undefined}
                      onChange={(event) => {
                        setDraft({ ...draft, [passwordKey]: event.target.value });
                        clearFieldIssue(passwordKey);
                      }}
                    />
                    {passwordIssue && (
                      <small className="field-error" id="admin-edit-password-error">
                        {t(passwordIssue.message)}
                      </small>
                    )}
                  </div>
                );
              })()}
            </div>
            {!creating && (
              <p className="profile-help">
                {t('Смена роли, email или пароля завершит действующие сессии пользователя.')}
              </p>
            )}
            <div className="profile-form-actions">
              <button>{busy ? t('Сохраняем…') : t('Сохранить пользователя')}</button>
              {!creating && (
                <button type="button" className="secondary" onClick={() => setOpen(false)}>
                  {t('Отмена')}
                </button>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
