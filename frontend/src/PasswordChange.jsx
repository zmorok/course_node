import { navigate } from './navigation.js';
import { uiMessage, t, locale } from './i18n.js';
import React, { useState } from 'react';
import { api, logout } from './api.js';
import { ErrorMessage } from './Ui.jsx';
import { markFormValidity } from './formValidation.js';

export function PasswordChange() {
  const [draft, setDraft] = useState({ currentPassword: '', newPassword: '', repeat: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [mismatch, setMismatch] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [visible, setVisible] = useState(false);

  async function commit() {
    setConfirming(false);
    setBusy(true);

    try {
      await api('/me/password', {
        method: 'POST',
        body: { currentPassword: draft.currentPassword, newPassword: draft.newPassword },
      });
      await logout();
      navigate('/?passwordChanged=1');
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setError(null);
    setMismatch(false);

    const form = event.currentTarget;
    const valid = markFormValidity(form);
    const passwordsMismatch = draft.newPassword !== draft.repeat;

    if (passwordsMismatch) {
      setMismatch(true);
    }

    if (!valid || passwordsMismatch) {
      if (passwordsMismatch) {
        setError({ message: uiMessage('Новые пароли не совпадают') });
      }

      return;
    }

    setConfirming(true);
  }

  return (
    <section className="profile-card">
      <h2>{t('Смена пароля')}</h2>
      <p className="profile-help">
        {t('После смены пароля потребуется войти заново на всех устройствах.')}
      </p>
      <ErrorMessage error={error} />
      <form noValidate data-custom-validation="true" onSubmit={submit}>
        <fieldset disabled={busy}>
          {[
            ['currentPassword', t('Текущий пароль')],
            ['newPassword', t('Новый пароль')],
            ['repeat', t('Повторите новый пароль')],
          ].map(([key, label]) => (
            <div className="field" key={key}>
              <label htmlFor={`password-${key}`}>{label}</label>
              <input
                id={`password-${key}`}
                type={visible ? 'text' : 'password'}
                required
                minLength={key === 'currentPassword' ? 1 : 12}
                maxLength={key === 'currentPassword' ? 128 : undefined}
                data-max-length={key === 'currentPassword' ? undefined : '128'}
                data-length-message={
                  key === 'currentPassword'
                    ? undefined
                    : 'Пароль должен содержать от 12 до 128 символов'
                }
                autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'}
                aria-invalid={key === 'repeat' && mismatch ? true : undefined}
                value={draft[key]}
                onChange={(event) => {
                  setDraft({ ...draft, [key]: event.target.value });
                  setConfirming(false);

                  if (key === 'repeat' || key === 'newPassword') {
                    setMismatch(false);
                  }
                }}
              />
            </div>
          ))}
          <p className="profile-help">{t('От 12 до 128 символов.')}</p>
          <label className="show-password">
            <input
              type="checkbox"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
            />
            {t('Показать пароли')}
          </label>
          {confirming ? (
            <div className="inline-confirm" role="group" aria-label={t('Подтверждение')}>
              <span>{t('Действительно изменить пароль?')}</span>
              <div className="inline-confirm-actions">
                <button type="button" onClick={commit}>
                  {busy ? t('Сохраняем…') : t('Да, изменить')}
                </button>
                <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                  {t('Отмена')}
                </button>
              </div>
            </div>
          ) : (
            <button>{busy ? t('Сохраняем…') : t('Изменить пароль')}</button>
          )}
        </fieldset>
      </form>
    </section>
  );
}
