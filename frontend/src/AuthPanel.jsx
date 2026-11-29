import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import React, { useState } from 'react';
import { ErrorMessage } from './Ui.jsx';
import { fieldValidationMessage } from './formValidation.js';

const fields = (isRegister) => ({
  firstName: [t('Имя'), 'text', 'given-name', t('Введите имя')],
  lastName: [t('Фамилия'), 'text', 'family-name', t('Введите фамилию')],
  username: [t('Имя пользователя'), 'text', 'username', t('Например, anna_koval')],
  email: ['Email', 'email', 'email', 'name@example.com'],
  password: [
    t('Пароль'),
    'password',
    'current-password',
    isRegister ? t('Минимум 12 символов') : t('Введите пароль'),
  ],
});

export function AuthPanel({ onAuthenticate, restoring, notice }) {
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [visible, setVisible] = useState(false);
  const isRegister = mode === 'register';

  const names = isRegister
    ? ['firstName', 'lastName', 'username', 'email', 'password', 'confirmPassword']
    : ['email', 'password'];

  function handleFieldInput(event, name) {
    if (!problem) {
      return;
    }

    const form = event.currentTarget.form;

    if (problem.status === 401 && !isRegister) {
      setProblem(null);

      return;
    }

    if (!problem.details?.length) {
      return;
    }

    const remaining = problem.details.filter((item) => {
      if (item.field === `body.${name}`) {
        if (name === 'confirmPassword' && form) {
          const passwordValue = form.elements.password?.value ?? '';

          return !event.currentTarget.validity.valid || event.currentTarget.value !== passwordValue;
        }

        return !event.currentTarget.validity.valid;
      }

      if (name === 'password' && item.field === 'body.confirmPassword' && form) {
        const confirmInput = form.elements.confirmPassword;

        return confirmInput
          ? !confirmInput.validity.valid || confirmInput.value !== event.currentTarget.value
          : true;
      }

      return true;
    });

    if (remaining.length !== problem.details.length) {
      setProblem(remaining.length > 0 ? { ...problem, details: remaining } : null);
    }
  }

  async function submit(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const details = [];

    for (const name of names) {
      const control = form.elements.namedItem(name);

      if (control && control.willValidate && !control.validity.valid) {
        details.push({
          field: `body.${name}`,
          message: fieldValidationMessage(
            control,
            name === 'username' ? '3–40 символов: латиница, цифры и _' : undefined,
          ),
        });
      }
    }

    const mismatch = isRegister && values.password !== values.confirmPassword;

    if (mismatch && !details.some((item) => item.field === 'body.confirmPassword')) {
      details.push({
        field: 'body.confirmPassword',
        message: uiMessage('Повторите тот же пароль'),
      });
    }

    if (details.length > 0) {
      const onlyMismatch =
        mismatch && details.length === 1 && details[0].field === 'body.confirmPassword';

      setProblem({
        message: onlyMismatch
          ? uiMessage('Пароли не совпадают')
          : uiMessage('Проверьте заполнение полей'),
        details,
      });

      return;
    }

    delete values.confirmPassword;
    setProblem(null);
    setBusy(true);

    try {
      await onAuthenticate(mode, values);
    } catch (error) {
      setProblem(error);
    } finally {
      setBusy(false);
    }
  }

  const definitions = fields(isRegister);

  return (
    <section
      className={`auth-card${isRegister ? ' auth-card-register' : ''}`}
      aria-labelledby="auth-title"
    >
      <div className="auth-tabs" aria-label={t('Доступ к аккаунту')}>
        {[
          ['login', t('Вход')],
          ['register', t('Регистрация')],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={mode === value ? 'tab active' : 'tab'}
            aria-pressed={mode === value}
            disabled={busy || restoring}
            onClick={() => {
              setMode(value);
              setProblem(null);
              setVisible(false);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <h2 id="auth-title">
        {isRegister ? t('Создать аккаунт') : t('Войти в рабочее пространство')}
      </h2>
      {restoring ? (
        <p role="status">{t('Восстанавливаем сессию…')}</p>
      ) : (
        <>
          <ErrorMessage error={problem} />
          {!problem && notice && (
            <p className="form-notice" role="status">
              {t(notice)}
            </p>
          )}
          <form
            key={mode}
            noValidate
            data-custom-validation="true"
            onSubmit={submit}
            aria-busy={busy}
          >
            <fieldset disabled={busy}>
              <div className={isRegister ? 'form-fields register-fields' : 'form-fields'}>
                {names.map((name) => {
                  const [label, type, complete, placeholder] = definitions[name] ?? [
                    t('Повторите пароль'),
                    'password',
                    'new-password',
                    t('Повторите пароль'),
                  ];
                  const issue = problem?.details?.find((item) => item.field === `body.${name}`);
                  const invalidByAuth =
                    problem?.status === 401 &&
                    !isRegister &&
                    (name === 'email' || name === 'password');

                  return (
                    <div className={`field field-${name}`} key={name}>
                      <label htmlFor={`auth-${name}`}>{label}</label>
                      <input
                        id={`auth-${name}`}
                        name={name}
                        type={type === 'password' && visible ? 'text' : type}
                        placeholder={placeholder}
                        required
                        autoComplete={name === 'password' && isRegister ? 'new-password' : complete}
                        minLength={
                          name === 'password' && isRegister
                            ? 12
                            : name === 'username'
                              ? 3
                              : undefined
                        }
                        maxLength={
                          type === 'password'
                            ? 128
                            : name === 'email'
                              ? 254
                              : name === 'username'
                                ? 40
                                : 100
                        }
                        pattern={name === 'username' ? '[A-Za-z0-9_]{3,40}' : undefined}
                        aria-invalid={Boolean(issue || invalidByAuth)}
                        aria-describedby={
                          issue
                            ? `${name}-error`
                            : name === 'password' && isRegister
                              ? 'password-hint'
                              : name === 'username'
                                ? 'username-hint'
                                : undefined
                        }
                        onInput={(event) => handleFieldInput(event, name)}
                      />
                      {name === 'username' && (
                        <small id="username-hint">{t('3–40 символов: латиница, цифры и _')}</small>
                      )}
                      {name === 'password' && isRegister && (
                        <small id="password-hint">
                          {t('От 12 до 128 символов. Пробелы учитываются.')}
                        </small>
                      )}
                      {issue && (
                        <small className="field-error" id={`${name}-error`}>
                          {t(issue.message)}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>
              <label className="show-password">
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={(event) => setVisible(event.target.checked)}
                />
                {t('Показать пароль')}
              </label>
              <button className="submit" type="submit">
                {busy ? t('Подождите…') : isRegister ? t('Создать аккаунт') : t('Войти')}
                <span aria-hidden="true">↗</span>
              </button>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}

export function AccountPanel({ user, onLogout, onRefresh, onAdminCheck }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(action) {
    setBusy(true);
    setMessage('');

    try {
      const result = await action();

      if (result) {
        setMessage(result);
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card account-card" aria-labelledby="account-title">
      <div className="account-top">
        <span className="role-badge">
          {user.role === 'ADMIN' ? t('Администратор') : t('Клиент')}
        </span>
      </div>
      <h2 id="account-title">
        {user.firstName} {user.lastName}
      </h2>
      <p className="account-username">@{user.username}</p>
      <p className="account-email">{user.email}</p>
      <div className="account-info">
        {user.role === 'ADMIN'
          ? t(
              'Рассматривайте жалобы, изучайте историю заказов и управляйте ограничениями клиентов.',
            )
          : t('Вы можете быть заказчиком и исполнителем. Заполните профиль и укажите свои навыки.')}
      </div>
      <div className="account-actions">
        <Link className="secondary button-link" href="/me/profile">
          {t('Мой профиль')}
        </Link>
        {user.role === 'CLIENT' && (
          <Link className="secondary button-link" href="/me/projects">
            {t('Мои проекты')}
          </Link>
        )}
        {user.role === 'CLIENT' && (
          <Link className="secondary button-link" href="/me/orders">
            {t('Мои заказы')}
          </Link>
        )}
        <button type="button" className="secondary" disabled={busy} onClick={() => run(onRefresh)}>
          {t('Обновить данные')}
        </button>
        {user.role === 'ADMIN' && (
          <Link className="secondary button-link" href="/admin/complaints">
            {t('Административная панель')}
          </Link>
        )}
        {user.role === 'ADMIN' && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => run(onAdminCheck)}
          >
            {t('Проверить доступ администратора')}
          </button>
        )}
        <button type="button" className="text-button" disabled={busy} onClick={() => run(onLogout)}>
          {t('Выйти из аккаунта')}
        </button>
      </div>
      {message && (
        <p role="status" className="account-message">
          {t(message)}
        </p>
      )}
    </section>
  );
}
