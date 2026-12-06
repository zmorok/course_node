import { Link } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useRealtimeRefresh } from './realtime.js';
import { InvitationComposer } from './InvitationPages.jsx';
import { AvatarEditor, PortfolioPanel } from './PortfolioPanel.jsx';
import { PasswordChange } from './PasswordChange.jsx';
import { PublicReviews } from './Reviews.jsx';
import { clearFormErrors } from './formValidation.js';

const fieldDefinitions = (isClient = true) => [
  ['firstName', t('Имя'), 100, 'text', 'given-name'],
  ['lastName', t('Фамилия'), 100, 'text', 'family-name'],
  ['middleName', t('Отчество'), 100],
  ['gender', t('Пол'), 10],
  ['username', t('Имя пользователя'), 40, 'text', 'username'],
  ['email', 'Email', 254, 'email', 'email'],
  ...(isClient
    ? [
        ['headline', t('Специализация'), 200],
        ['phone', t('Телефон'), 25, 'tel', 'tel'],
        ['city', t('Город'), 100, 'text', 'address-level2'],
        ['country', t('Страна'), 100, 'text', 'country-name'],
        ['description', t('О себе'), 5000],
      ]
    : []),
];
const asForm = (profile, isClient = true) =>
  Object.fromEntries(fieldDefinitions(isClient).map(([name]) => [name, profile[name] ?? '']));
const sameIds = (left, right) =>
  left.length === right.length && left.every((id) => right.includes(id));

function ProfileIdentity({ profile, showHeadline = true, showLocation = true, children }) {
  return (
    <>
      <div className="profile-avatar" aria-hidden="true">
        {profile.avatarFileId ? (
          <img src={`/api/files/${profile.avatarFileId}`} alt="" />
        ) : (
          <>
            {profile.firstName.slice(0, 1)}
            {profile.lastName.slice(0, 1)}
          </>
        )}
      </div>
      <h2>
        {profile.firstName} {profile.middleName} {profile.lastName}
      </h2>
      {profile.lastOnlineAt && (
        <p className="profile-help">
          {t('Был(а) в сети: ')}
          {new Date(profile.lastOnlineAt).toLocaleString(locale())}
        </p>
      )}
      <p className="profile-handle">@{profile.username}</p>
      {showHeadline && profile.headline && <p className="profile-headline">{profile.headline}</p>}
      {showLocation && (profile.city || profile.country) && (
        <p className="profile-location">
          {[profile.city, profile.country].filter(Boolean).join(', ')}
        </p>
      )}
      {children}
    </>
  );
}

function Problems({ problem }) {
  if (!problem) {
    return null;
  }

  const hasOnlyFieldIssues =
    problem.details?.length > 0 &&
    problem.details.every((item) => item.field?.startsWith('body.') && item.field !== 'body');

  if (hasOnlyFieldIssues) {
    return null;
  }

  return (
    <div className="form-error" role="alert">
      {t(problem.message)}
    </div>
  );
}

function FieldProblem({ problem, name }) {
  const issue = problem?.details?.find((item) => item.field === `body.${name}`);

  return issue ? (
    <small className="field-error" id={`profile-${name}-error`}>
      {t(issue.message)}
    </small>
  ) : null;
}

export function ProfilePage({ user, onUserChange }) {
  const [tab, setTab] = useState('data');
  const [profile, setProfile] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [draft, setDraft] = useState({});
  const [selected, setSelected] = useState([]);
  const [savedIds, setSavedIds] = useState([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [profileError, setProfileError] = useState(null);
  const [skillsError, setSkillsError] = useState(null);
  const [message, setMessage] = useState('');
  const [skillsMessage, setSkillsMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingSkills, setSavingSkills] = useState(false);
  const [confirmProfile, setConfirmProfile] = useState(false);
  const [confirmSkills, setConfirmSkills] = useState(false);
  const [search, setSearch] = useState('');
  const isClient = user.role === 'CLIENT';
  const stateRef = useRef({});

  stateRef.current = { profile, draft, selected, savedIds, user };

  useEffect(() => {
    let active = true;

    setLoading(true);
    setLoadError(null);
    Promise.all([api('/me/profile'), isClient ? api('/skills') : Promise.resolve({ skills: [] })])
      .then(([data, reference]) => {
        if (!active) {
          return;
        }

        setProfile(data.profile);
        setDraft(asForm(data.profile, isClient));
        setCatalog(reference.skills);

        const ids = data.profile.skills.map((skill) => skill.id);

        setSelected(ids);
        setSavedIds(ids);
      })
      .catch((error) => {
        if (active) {
          setLoadError(error);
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
  }, [user.id, isClient, attempt]);

  useRealtimeRefresh(['profile'], () => {
    api('/me/profile')
      .then((data) => {
        const nextProfile = data.profile;
        const nextIds = nextProfile.skills.map((skill) => skill.id);
        const current = stateRef.current;

        setProfile(nextProfile);
        setSavedIds(nextIds);

        if (!current.profile) {
          setDraft(asForm(nextProfile, isClient));
          setSelected(nextIds);
        } else {
          const prevForm = asForm(current.profile, isClient);
          const formDirty = fieldDefinitions(isClient).some(
            ([name]) => current.draft[name] !== prevForm[name],
          );

          if (!formDirty) {
            setDraft(asForm(nextProfile, isClient));
          }

          if (sameIds(current.selected, current.savedIds)) {
            setSelected(nextIds);
          }
        }

        if (current.user) {
          onUserChange({
            ...current.user,
            email: nextProfile.email,
            username: nextProfile.username,
            firstName: nextProfile.firstName,
            lastName: nextProfile.lastName,
            middleName: nextProfile.middleName,
            avatarFileId: nextProfile.avatarFileId,
          });
        }
      })
      .catch(() => {});
  });

  if (loading) {
    return (
      <div className="profile-card" role="status">
        {t('Загружаем профиль…')}
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="profile-card">
        <h1>{t('Не удалось открыть профиль')}</h1>
        <Problems problem={loadError} />
        <button onClick={() => setAttempt((value) => value + 1)}>{t('Повторить')}</button>
      </section>
    );
  }

  const activeFields = fieldDefinitions(isClient);
  const original = asForm(profile, isClient);
  const dirty = activeFields.some(([name]) => draft[name] !== original[name]);
  const skillsDirty = !sameIds(selected, savedIds);
  const emailChanged = draft.email.toLowerCase().trim() !== profile.email.toLowerCase();
  const busy = saving || savingSkills;
  const filtered = catalog.filter((skill) =>
    `${t(skill.name)} ${skill.slug}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  const fieldHasProblem = (name) =>
    Boolean(profileError?.details?.some((item) => item.field === `body.${name}`));
  const clearFieldProblem = (name) => {
    if (!profileError?.details?.some((item) => item.field === `body.${name}`)) {
      return;
    }

    const remaining = profileError.details.filter((item) => item.field !== `body.${name}`);

    setProfileError(remaining.length > 0 ? { ...profileError, details: remaining } : null);
  };

  async function commitProfile() {
    setConfirmProfile(false);
    setSaving(true);
    setProfileError(null);
    setMessage('');

    const body = Object.fromEntries(
      activeFields
        .filter(([name]) => draft[name] !== original[name])
        .map(([name]) => [name, draft[name]]),
    );

    if (emailChanged) {
      body.currentPassword = currentPassword;
    }

    try {
      const result = await api('/me/profile', { method: 'PATCH', body });

      setProfile(result.profile);
      setDraft(asForm(result.profile, isClient));
      setCurrentPassword('');
      setMessage(uiMessage('Профиль сохранен'));
      onUserChange({
        ...user,
        email: result.profile.email,
        username: result.profile.username,
        firstName: result.profile.firstName,
        lastName: result.profile.lastName,
        middleName: result.profile.middleName,
      });
    } catch (error) {
      setProfileError(error);
    } finally {
      setSaving(false);
    }
  }

  function saveProfile(event) {
    event.preventDefault();
    setProfileError(null);
    setConfirmProfile(true);
  }

  async function commitSkills() {
    setConfirmSkills(false);
    setSavingSkills(true);
    setSkillsError(null);
    setSkillsMessage('');

    try {
      const result = await api('/me/skills', { method: 'PUT', body: { skillIds: selected } });
      const ids = result.profile.skills.map((skill) => skill.id);

      setSelected(ids);
      setSavedIds(ids);
      setProfile((previous) => ({ ...previous, skills: result.profile.skills }));
      setSkillsMessage(uiMessage('Навыки сохранены'));
    } catch (error) {
      setSkillsError(error);
    } finally {
      setSavingSkills(false);
    }
  }

  function saveSkills(event) {
    event.preventDefault();
    setSkillsError(null);
    setConfirmSkills(true);
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{isClient ? t('Мой профиль') : t('Профиль аккаунта')}</h1>
        </div>
      </div>
      <nav className="invitation-tabs profile-tabs" aria-label={t('Настройки профиля')}>
        {[
          ['data', t('Личные данные')],
          ['security', t('Безопасность')],
          ...(isClient ? [['portfolio', t('Портфолио')]] : []),
        ].map(([id, label]) => (
          <button
            type="button"
            className="text-button"
            key={id}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="profile-layout">
        <div className="profile-editor">
          <div className="profile-editor" hidden={tab !== 'data'}>
            <section className="profile-card" aria-labelledby="profile-data-title">
              <h2 id="profile-data-title">{t('Личные данные')}</h2>
              {isClient && (
                <p className="profile-help">
                  {t(
                    'Email и телефон скрыты в публичном профиле. Для смены email потребуется текущий пароль.',
                  )}
                </p>
              )}
              <Problems problem={profileError} />
              <form noValidate onSubmit={saveProfile}>
                <fieldset disabled={busy}>
                  <div className="profile-fields">
                    {activeFields.map(([name, label, max, type = 'text', complete]) => (
                      <div className={`field profile-field-${name}`} key={name}>
                        <label htmlFor={`profile-${name}`}>{label}</label>
                        {name === 'gender' ? (
                          <select
                            id={`profile-${name}`}
                            value={draft[name]}
                            onChange={(event) =>
                              setDraft((previous) => ({ ...previous, [name]: event.target.value }))
                            }
                          >
                            <option value="">{t('Не указан')}</option>
                            <option value="Male">{t('Мужской')}</option>
                            <option value="Female">{t('Женский')}</option>
                            <option value="Other">{t('Другой')}</option>
                          </select>
                        ) : name === 'description' ? (
                          <textarea
                            id={`profile-${name}`}
                            className="textarea-fixed"
                            name={name}
                            rows={5}
                            maxLength={max}
                            value={draft[name]}
                            aria-invalid={fieldHasProblem(name)}
                            aria-describedby={
                              fieldHasProblem(name) ? `profile-${name}-error` : undefined
                            }
                            onChange={(event) => {
                              setDraft((previous) => ({ ...previous, [name]: event.target.value }));
                              clearFieldProblem(name);
                              setConfirmProfile(false);
                              setMessage('');
                            }}
                          />
                        ) : (
                          <input
                            id={`profile-${name}`}
                            name={name}
                            type={type}
                            inputMode={name === 'phone' ? 'tel' : undefined}
                            placeholder={name === 'phone' ? '+375 (29) 123-45-67' : undefined}
                            maxLength={max}
                            autoComplete={complete}
                            required={['firstName', 'lastName', 'username', 'email'].includes(name)}
                            minLength={name === 'username' ? 3 : undefined}
                            pattern={
                              name === 'username'
                                ? '[A-Za-z0-9_]{3,40}'
                                : name === 'phone'
                                  ? '\\+[1-9](?:[ \\(\\)\\-]{0,3}[0-9]){6,14}'
                                  : undefined
                            }
                            data-pattern-message={
                              name === 'username'
                                ? 'Имя пользователя: 3–40 символов (латиница, цифры и _)'
                                : name === 'phone'
                                  ? 'Телефон: начните с +, от 7 до 15 цифр (например, +375 (29) 123-45-67)'
                                  : undefined
                            }
                            data-length-message={
                              name === 'username'
                                ? 'Имя пользователя: 3–40 символов (латиница, цифры и _)'
                                : undefined
                            }
                            value={draft[name]}
                            aria-invalid={fieldHasProblem(name)}
                            aria-describedby={
                              fieldHasProblem(name) ? `profile-${name}-error` : undefined
                            }
                            onChange={(event) => {
                              setDraft((previous) => ({ ...previous, [name]: event.target.value }));
                              clearFieldProblem(name);
                              setMessage('');
                            }}
                          />
                        )}
                        {name === 'username' && (
                          <small>{t('3–40 символов: латиница, цифры и _')}</small>
                        )}
                        {name === 'description' && (
                          <small>
                            {draft.description.length}
                            {t(' / 5000 символов')}
                          </small>
                        )}
                        <FieldProblem problem={profileError} name={name} />
                      </div>
                    ))}
                    {emailChanged && (
                      <div className="field profile-field-currentPassword">
                        <label htmlFor="profile-currentPassword">
                          {t('Текущий пароль для смены email')}
                        </label>
                        <input
                          id="profile-currentPassword"
                          name="currentPassword"
                          type="password"
                          autoComplete="current-password"
                          maxLength={128}
                          required
                          value={currentPassword}
                          onChange={(event) => {
                            setCurrentPassword(event.target.value);
                            clearFieldProblem('currentPassword');
                          }}
                          aria-invalid={fieldHasProblem('currentPassword')}
                          aria-describedby={
                            fieldHasProblem('currentPassword')
                              ? 'profile-currentPassword-error'
                              : undefined
                          }
                        />
                        <FieldProblem problem={profileError} name="currentPassword" />
                      </div>
                    )}
                  </div>
                  {confirmProfile ? (
                    <div className="inline-confirm" role="group" aria-label={t('Подтверждение')}>
                      <span>{t('Сохранить изменения профиля?')}</span>
                      <div className="inline-confirm-actions">
                        <button type="button" onClick={commitProfile}>
                          {saving ? t('Сохраняем…') : t('Да, сохранить')}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setConfirmProfile(false)}
                        >
                          {t('Отмена')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="profile-form-actions">
                      <button type="submit" disabled={!dirty}>
                        {saving ? t('Сохраняем…') : t('Сохранить профиль')}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={!dirty}
                        onClick={(event) => {
                          setDraft(original);
                          setCurrentPassword('');
                          setProfileError(null);
                          setConfirmProfile(false);
                          setMessage('');
                          clearFormErrors(event.currentTarget.form);
                        }}
                      >
                        {t('Отменить изменения')}
                      </button>
                    </div>
                  )}
                </fieldset>
              </form>
              <p className="save-message" role="status">
                {t(message)}
              </p>
            </section>
            {isClient && (
              <section className="profile-card" aria-labelledby="profile-skills-title">
                <div className="skills-heading">
                  <div>
                    <h2 id="profile-skills-title">{t('Навыки')}</h2>
                    <p className="profile-help">
                      {t('Выберите технологии, с которыми вы работаете.')}
                    </p>
                  </div>
                  <span className="skills-count">{selected.length} / 50</span>
                </div>
                <Problems problem={skillsError} />
                <form noValidate onSubmit={saveSkills}>
                  <fieldset disabled={busy}>
                    <div className="field skill-search">
                      <label htmlFor="skill-search">{t('Найти навык')}</label>
                      <input
                        id="skill-search"
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </div>
                    <div className="skill-options">
                      {filtered.map((skill) => (
                        <label
                          className={
                            selected.includes(skill.id) ? 'skill-option selected' : 'skill-option'
                          }
                          key={skill.id}
                        >
                          <input
                            type="checkbox"
                            checked={selected.includes(skill.id)}
                            disabled={selected.length >= 50 && !selected.includes(skill.id)}
                            onChange={(event) => {
                              const checked = event.target.checked;

                              setSelected((previous) =>
                                checked
                                  ? [...previous, skill.id]
                                  : previous.filter((id) => id !== skill.id),
                              );
                              setSkillsMessage('');
                            }}
                          />
                          {t(skill.name)}
                        </label>
                      ))}
                    </div>
                    {!filtered.length && (
                      <p className="profile-help">
                        {t('Навыки не найдены. Попробуйте другое название.')}
                      </p>
                    )}
                    {confirmSkills ? (
                      <div className="inline-confirm" role="group" aria-label={t('Подтверждение')}>
                        <span>{t('Сохранить выбранные навыки?')}</span>
                        <div className="inline-confirm-actions">
                          <button type="button" onClick={commitSkills}>
                            {savingSkills ? t('Сохраняем…') : t('Да, сохранить')}
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setConfirmSkills(false)}
                          >
                            {t('Отмена')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="profile-form-actions">
                        <button type="submit" disabled={!skillsDirty}>
                          {savingSkills ? t('Сохраняем…') : t('Сохранить навыки')}
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={!skillsDirty}
                          onClick={() => {
                            setSelected(savedIds);
                            setSkillsError(null);
                            setConfirmSkills(false);
                            setSkillsMessage('');
                          }}
                        >
                          {t('Отменить выбор')}
                        </button>
                      </div>
                    )}
                  </fieldset>
                </form>
                <p className="save-message" role="status">
                  {t(skillsMessage)}
                </p>
              </section>
            )}
          </div>
          <div hidden={tab !== 'security'}>
            <PasswordChange />
          </div>
          {isClient && (
            <div hidden={tab !== 'portfolio'}>
              <PortfolioPanel userId={user.id} editable />
            </div>
          )}
        </div>
        <aside
          className="profile-card profile-summary"
          aria-label={t('Сохраненные данные профиля')}
        >
          <ProfileIdentity profile={profile} showHeadline={isClient} showLocation={isClient}>
            <span className="role-badge">{isClient ? t('Клиент') : t('Администратор')}</span>
          </ProfileIdentity>
          {isClient && (
            <AvatarEditor
              fileId={profile.avatarFileId}
              onChange={(avatarFileId) => {
                setProfile((previous) => ({ ...previous, avatarFileId }));
                onUserChange({ ...user, avatarFileId });
              }}
            />
          )}
          {isClient && (
            <>
              <div className="profile-tags">
                {profile.skills.map((skill) => (
                  <span key={skill.id}>{t(skill.name)}</span>
                ))}
              </div>
              <Link
                className="profile-public-link text-link"
                href={`/users/${user.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('Открыть публичный профиль ↗')}
              </Link>
            </>
          )}
        </aside>
      </div>
    </>
  );
}

export function PublicProfilePage({ userId, user }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    setProfile(null);
    setError(null);
    api(`/users/${encodeURIComponent(userId)}`)
      .then((data) => {
        if (active) {
          setProfile(data.profile);
        }
      })
      .catch((problem) => {
        if (active) {
          setError(problem);
        }
      });

    return () => {
      active = false;
    };
  }, [userId, attempt]);

  useRealtimeRefresh(
    ['public-profile', 'profile'],
    () => {
      api(`/users/${encodeURIComponent(userId)}`)
        .then((data) => {
          setProfile(data.profile);
          setError(null);
        })
        .catch((problem) => setError(problem));
    },
    { match: (detail) => !detail.userId || detail.userId === userId },
  );

  if (error) {
    return (
      <section className="profile-card">
        <h1>{t('Не удалось открыть профиль')}</h1>
        <Problems problem={error} />
        <div className="proposal-actions">
          {error.status !== 404 && (
            <button onClick={() => setAttempt((value) => value + 1)}>{t('Повторить')}</button>
          )}
          <Link className="text-link" href="/freelancers">
            {t('← К исполнителям')}
          </Link>
        </div>
      </section>
    );
  }

  if (!profile) {
    return (
      <div className="profile-card" role="status">
        {t('Загружаем профиль…')}
      </div>
    );
  }

  return (
    <>
      <div className="profile-page-heading">
        <div>
          <h1>{t('Профиль клиента')}</h1>
        </div>
        <Link className="text-link" href="/freelancers">
          {t('← К исполнителям')}
        </Link>
      </div>
      <div className="public-profile-layout">
        <section className="profile-card public-profile-identity">
          <ProfileIdentity profile={profile} />
          <div className="profile-ratings">
            <div>
              <strong>{profile.customerRating ?? '–'}</strong>
              <span>{t('Как заказчик')}</span>
              <small>
                {t('Отзывов: ')}
                {profile.customerReviewCount}
              </small>
            </div>
            <div>
              <strong>{profile.freelancerRating ?? '–'}</strong>
              <span>{t('Как исполнитель')}</span>
              <small>
                {t('Отзывов: ')}
                {profile.freelancerReviewCount}
              </small>
            </div>
          </div>
        </section>
        <div className="profile-editor">
          <section className="profile-card">
            <h2>{t('О себе')}</h2>
            <p className="public-description">
              {profile.description || t('Пользователь пока не добавил описание.')}
            </p>
          </section>
          <section className="profile-card">
            <h2>{t('Навыки')}</h2>
            {profile.skills.length ? (
              <div className="profile-tags">
                {profile.skills.map((skill) => (
                  <span key={skill.id}>{t(skill.name)}</span>
                ))}
              </div>
            ) : (
              <p className="profile-help">{t('Навыки пока не указаны.')}</p>
            )}
          </section>
          <InvitationComposer
            key={`${profile.id}-${user?.id ?? 'guest'}`}
            profile={profile}
            user={user}
          />
          <PortfolioPanel userId={userId} />
          <PublicReviews key={userId} userId={userId} />
        </div>
      </div>
    </>
  );
}
