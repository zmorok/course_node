import { navigate } from './navigation.js';
import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { api } from './api.js';
import { ErrorMessage } from './Ui.jsx';

const fields = () => [
  ['firstName', t('Имя'), 100, 'text', t('Введите имя')],
  ['lastName', t('Фамилия'), 100, 'text', t('Введите фамилию')],
  ['middleName', t('Отчество'), 100, 'text', t('Введите отчество')],
  ['username', t('Имя пользователя'), 40, 'text', t('a-z, 0-9, _, от 3 симв.')],
  ['email', 'Email', 254, 'email', 'name@example.com'],
  ['phone', t('Телефон'), 30, 'tel', '+375 29 000-00-00'],
  ['headline', t('Специализация'), 200, 'text', t('Например, Frontend-разработчик')],
  ['city', t('Город'), 100, 'text', t('Введите город')],
  ['country', t('Страна'), 100, 'text', t('Введите страну')],
];

export function AdminAccountEditor({
  user,
  onSaved,
  middleAction = null,
  extraAction = null,
  extraOpen = false,
  extraPanel = null,
}) {
  const Heading = user ? 'h2' : 'h1';
  const creating = !user;
  const [open, setOpen] = useState(creating);
  const [draft, setDraft] = useState(() =>
    Object.fromEntries([
      ...fields().map(([key]) => [key, user?.[key] ?? '']),
      ['gender', user?.gender ?? ''],
      ['role', user?.role ?? 'CLIENT'],
      ['password', ''],
      ['newPassword', ''],
    ]),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState('');

  if (user?.deletedAt) {
    return <p className="profile-help">{t('Аккаунт удалён. История работы сохранена.')}</p>;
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
      <ErrorMessage error={error} />
      {!open && !removing && !extraOpen && (
        <div className="proposal-actions">
          <button onClick={() => setOpen(true)}>{t('Изменить данные и роль')}</button>
          {middleAction}
          <button className="secondary danger" onClick={() => setRemoving(true)}>
            {t('Удалить пользователя')}
          </button>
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
                className="textarea-fixed"
                rows={3}
                required
                maxLength={1000}
                placeholder={t('Укажите причину удаления аккаунта')}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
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
              {fields().map(([key, label, max, type = 'text', placeholder]) => (
                <div className="field" key={key}>
                  <label htmlFor={`admin-edit-${key}`}>{label}</label>
                  <input
                    id={`admin-edit-${key}`}
                    type={type}
                    placeholder={placeholder}
                    maxLength={max}
                    required={['firstName', 'lastName', 'email', 'username'].includes(key)}
                    value={draft[key]}
                    onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                  />
                </div>
              ))}
              <div className="field">
                <label htmlFor="admin-edit-gender">{t('Пол')}</label>
                <select
                  id="admin-edit-gender"
                  value={draft.gender}
                  onChange={(event) => setDraft({ ...draft, gender: event.target.value })}
                >
                  <option value="">{t('Не указан')}</option>
                  <option value="Male">{t('Мужской')}</option>
                  <option value="Female">{t('Женский')}</option>
                  <option value="Other">{t('Другой')}</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="admin-edit-role">{t('Роль')}</label>
                <select
                  id="admin-edit-role"
                  value={draft.role}
                  onChange={(event) => setDraft({ ...draft, role: event.target.value })}
                >
                  <option value="CLIENT">{t('Клиент')}</option>
                  <option value="ADMIN">{t('Администратор')}</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="admin-edit-password">
                  {creating ? t('Пароль') : t('Новый пароль (необязательно)')}
                </label>
                <input
                  id="admin-edit-password"
                  type="password"
                  placeholder={
                    creating ? t('От 12 до 128 символов') : t('Оставьте пустым, чтобы не менять')
                  }
                  autoComplete="new-password"
                  required={creating}
                  minLength={12}
                  maxLength={128}
                  value={draft[creating ? 'password' : 'newPassword']}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      [creating ? 'password' : 'newPassword']: event.target.value,
                    })
                  }
                />
              </div>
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
