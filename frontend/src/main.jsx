import { Link, useLocation, RouteFocus } from './Navigation.jsx';
import { uiMessage, t, locale } from './i18n.js';
import { Preferences, usePreferences } from './Preferences.jsx';
import { SiteNavigation, WorkspaceNavigation, MobileNavigation } from './SiteNavigation.jsx';
import { NotificationsPage, NotificationLink } from './Notifications.jsx';
import { navigate, isAppUrl } from './navigation.js';
import { Icon } from './Icon.jsx';
import { ScrollToTop } from './Ui.jsx';
import { markFormValidity, clearValidControl } from './formValidation.js';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { AuthPanel, AccountPanel } from './AuthPanel.jsx';
import { authenticate, restoreSession, logout, api } from './api.js';

const lazyPage = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));

function HeaderUserAvatar({ user }) {
  const isPublic = user.role === 'CLIENT' && user.status === 'ACTIVE';
  const [src, setSrc] = useState(
    user.avatarFileId && isPublic ? `/api/files/${user.avatarFileId}` : null,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);

    if (!user.avatarFileId) {
      setSrc(null);

      return undefined;
    }

    if (isPublic) {
      setSrc(`/api/files/${user.avatarFileId}`);

      return undefined;
    }

    let active = true;
    let objectUrl = null;

    api(`/files/${user.avatarFileId}`, { responseType: 'blob' })
      .then((blob) => {
        if (!active) {
          return;
        }

        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) {
          setSrc(null);
        }
      });

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [user.avatarFileId, isPublic]);

  return (
    <span className="header-user-avatar" aria-hidden="true">
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <>
          {user.firstName.slice(0, 1)}
          {user.lastName.slice(0, 1)}
        </>
      )}
    </span>
  );
}
const ProfilePage = lazyPage(() => import('./ProfilePage.jsx'), 'ProfilePage');
const PublicProfilePage = lazyPage(() => import('./ProfilePage.jsx'), 'PublicProfilePage');
const ProjectListPage = lazyPage(() => import('./ProjectPages.jsx'), 'ProjectListPage');
const ProjectDetailsPage = lazyPage(() => import('./ProjectPages.jsx'), 'ProjectDetailsPage');
const ProjectEditorPage = lazyPage(() => import('./ProjectPages.jsx'), 'ProjectEditorPage');
const OwnProposalsPage = lazyPage(() => import('./ProposalPages.jsx'), 'OwnProposalsPage');
const FreelancerPage = lazyPage(() => import('./FreelancerPage.jsx'), 'FreelancerPage');
const OwnInvitationsPage = lazyPage(() => import('./InvitationPages.jsx'), 'OwnInvitationsPage');
const OrderListPage = lazyPage(() => import('./OrderPages.jsx'), 'OrderListPage');
const OrderDetailsPage = lazyPage(() => import('./OrderPages.jsx'), 'OrderDetailsPage');
const MyReviewsPage = lazyPage(() => import('./Reviews.jsx'), 'MyReviewsPage');
const ComplaintsPage = lazyPage(() => import('./Complaints.jsx'), 'ComplaintsPage');
const WarningsPage = lazyPage(() => import('./Complaints.jsx'), 'WarningsPage');
const AdminPage = lazyPage(() => import('./AdminPage.jsx'), 'AdminPage');
const AuditPage = lazyPage(() => import('./AuditPage.jsx'), 'AuditPage');

function App() {
  const location = useLocation();

  usePreferences();

  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState(
    new URLSearchParams(location.search).has('passwordChanged')
      ? t('Пароль изменён. Войдите с новым паролем.')
      : '',
  );
  const [restoreFailed, setRestoreFailed] = useState(false);

  async function restore() {
    setRestoring(true);
    setRestoreFailed(false);
    setNotice('');

    try {
      setUser(await restoreSession());
    } catch (error) {
      if (error.status !== 401) {
        setNotice(error.message);
        setRestoreFailed(error.status !== 403);
      }
    } finally {
      setRestoring(false);
    }
  }

  useEffect(() => {
    let active = true;

    restoreSession()
      .then((value) => {
        if (active) {
          setUser(value);
        }
      })
      .catch((error) => {
        if (active && error.status !== 401) {
          setNotice(error.message);
          setRestoreFailed(error.status !== 403);
        }
      })
      .finally(() => {
        if (active) {
          setRestoring(false);
        }
      });

    const handleSessionEnded = (event) => {
      setUser(null);
      setNotice(event.detail ?? uiMessage('Вы вышли из аккаунта'));
    };

    window.addEventListener('workify:session-ended', handleSessionEnded);

    return () => {
      active = false;
      window.removeEventListener('workify:session-ended', handleSessionEnded);
    };
  }, []);

  const publicMatch = /^\/users\/([^/]+)\/?$/.exec(location.pathname);
  const ownProfile = /^\/me\/profile\/?$/.test(location.pathname);
  const catalog = /^\/projects\/?$/.test(location.pathname);
  const ownProjects = /^\/me\/projects\/?$/.test(location.pathname);
  const ownProposals = /^\/me\/proposals\/?$/.test(location.pathname);
  const freelancers = /^\/freelancers\/?$/.test(location.pathname);
  const ownInvitations = /^\/me\/invitations\/?$/.test(location.pathname);
  const ownOrders = /^\/me\/orders\/?$/.test(location.pathname);
  const ownReviews = /^\/me\/reviews\/?$/.test(location.pathname);
  const ownComplaints = /^\/me\/complaints\/?$/.test(location.pathname);
  const complaintMatch = /^\/me\/complaints\/([^/]+)\/?$/.exec(location.pathname);
  const ownWarnings = /^\/me\/warnings\/?$/.test(location.pathname);
  const ownNotifications = /^\/me\/notifications\/?$/.test(location.pathname);
  const adminView = /^\/admin(?:\/(?:audit|(?:users|complaints)(?:\/[^/]+)?))?\/?$/.test(
    location.pathname,
  );
  const orderMatch = /^\/orders\/([^/]+)\/?$/.exec(location.pathname);
  const newProject = /^\/projects\/new\/?$/.test(location.pathname);
  const projectMatch = !newProject && /^\/projects\/([^/]+)(\/edit)?\/?$/.exec(location.pathname);
  const projectView = Boolean(
    catalog ||
    freelancers ||
    (projectMatch && (!projectMatch[2] || user)) ||
    ((newProject ||
      ownProjects ||
      ownProposals ||
      ownInvitations ||
      ownOrders ||
      ownReviews ||
      ownComplaints ||
      complaintMatch ||
      ownWarnings ||
      ownNotifications ||
      adminView ||
      orderMatch) &&
      user),
  );
  const knownRoute =
    location.pathname === '/' ||
    publicMatch ||
    ownProfile ||
    catalog ||
    ownProjects ||
    ownProposals ||
    freelancers ||
    ownInvitations ||
    ownOrders ||
    ownReviews ||
    ownComplaints ||
    complaintMatch ||
    ownWarnings ||
    ownNotifications ||
    adminView ||
    orderMatch ||
    newProject ||
    projectMatch;
  const profileView = Boolean(!knownRoute || publicMatch || (ownProfile && user) || projectView);
  const workspaceView = Boolean(
    user &&
    (location.pathname === '/' || location.pathname.startsWith('/me/') || adminView || orderMatch),
  );
  const welcomeView = !profileView;

  // Порядок проверок определяет страницу при пересечении условий маршрутов.
  function renderPageContent() {
    if (!knownRoute) {
      return (
        <section className="profile-card">
          <h1>{t('Страница не найдена')}</h1>
          <p>{t('Проверьте адрес или перейдите в каталог проектов.')}</p>
          <Link className="text-link" href="/projects">
            {t('Каталог проектов')}
          </Link>
        </section>
      );
    }

    if (projectView && restoring) {
      return (
        <div className="profile-card" role="status">
          {t('Загружаем рабочее пространство…')}
        </div>
      );
    }

    if (catalog) {
      return <ProjectListPage user={user} />;
    }

    if (freelancers) {
      return <FreelancerPage />;
    }

    if (ownProjects && user) {
      return <ProjectListPage user={user} mine />;
    }

    if (ownProposals && user) {
      return <OwnProposalsPage key={user.id} user={user} />;
    }

    if (ownInvitations && user) {
      return <OwnInvitationsPage key={user.id} user={user} />;
    }

    if (ownOrders && user) {
      return <OrderListPage key={user.id} user={user} />;
    }

    if (ownReviews && user) {
      return <MyReviewsPage key={user.id} user={user} />;
    }

    if ((ownComplaints || complaintMatch) && user) {
      return <ComplaintsPage key={user.id} user={user} complaintId={complaintMatch?.[1]} />;
    }

    if (ownNotifications && user) {
      if (user.role === 'ADMIN') {
        return (
          <section className="profile-card">
            <h1>{t('Уведомления доступны клиенту')}</h1>
            <Link className="text-link" href="/admin/complaints">
              {t('Очередь жалоб')}
            </Link>
          </section>
        );
      }

      return <NotificationsPage key={user.id} />;
    }

    if (ownWarnings && user) {
      return <WarningsPage key={user.id} user={user} />;
    }

    if (/^\/admin\/audit\/?$/.test(location.pathname) && user) {
      return <AuditPage key={user.id} user={user} />;
    }

    if (adminView && user) {
      return <AdminPage key={user.id} user={user} />;
    }

    if (orderMatch && user) {
      return <OrderDetailsPage key={user.id} user={user} orderId={orderMatch[1]} />;
    }

    if (newProject && user) {
      return <ProjectEditorPage user={user} />;
    }

    if (projectMatch && (!projectMatch[2] || user)) {
      if (projectMatch[2]) {
        return <ProjectEditorPage projectId={projectMatch[1]} user={user} />;
      }

      return <ProjectDetailsPage projectId={projectMatch[1]} user={user} />;
    }

    if (publicMatch) {
      return <PublicProfilePage userId={publicMatch[1]} user={user} />;
    }

    if (ownProfile && user) {
      return <ProfilePage user={user} onUserChange={setUser} />;
    }

    return (
      <>
        {user ? (
          <div className="profile-page-heading">
            <h1>{t('Аккаунт Workify')}</h1>
          </div>
        ) : (
          <section className="intro" aria-labelledby="welcome-title">
            <p className="eyebrow">{t('Ваше рабочее пространство')}</p>
            <h1 id="welcome-title">
              {t('Хорошие проекты')}
              <br />
              {t('начинаются с людей.')}
            </h1>
            <p className="lead">
              {t(
                'Workify объединяет заказчика и исполнителя: от первого предложения до принятого результата.',
              )}
            </p>
          </section>
        )}
        <aside
          className={user ? 'auth-area account-area' : 'auth-area'}
          aria-label={t('Аккаунт Workify')}
        >
          {user ? (
            <AccountPanel user={user} onLogout={logout} />
          ) : (
            <AuthPanel
              restoring={restoring}
              notice={
                new URLSearchParams(location.search).has('passwordChanged')
                  ? t('Пароль изменён. Войдите с новым паролем.')
                  : notice
              }
              onAuthenticate={async (mode, values) => {
                setUser(await authenticate(mode, values));
                setNotice('');
                setRestoreFailed(false);

                const next =
                  new URLSearchParams(location.search).get('returnTo') ??
                  (location.pathname !== '/' ? location.href : null);

                if (next?.startsWith('/') && isAppUrl(next)) {
                  navigate(next);
                } else if (location.pathname !== '/') {
                  navigate('/');
                }
              }}
            />
          )}
          {restoreFailed && !restoring && !user && (
            <button className="restore-button secondary" onClick={restore}>
              {t('Повторить восстановление сессии')}
            </button>
          )}
        </aside>
      </>
    );
  }

  function handleFormSubmitCapture(event) {
    const form = event.target;

    if (!(form instanceof HTMLFormElement) || form.dataset.customValidation === 'true') {
      return;
    }

    if (!markFormValidity(form)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (
    <div
      className="page"
      onSubmitCapture={handleFormSubmitCapture}
      onInputCapture={(event) => clearValidControl(event.target)}
      onChangeCapture={(event) => clearValidControl(event.target)}
    >
      <Link className="skip-link" href="#main-content">
        {t('К содержимому')}
      </Link>
      <header className="header">
        <div className="header-inner">
          <Link className="brand" href="/" aria-label={t('Workify — главная')}>
            <img
              className="brand-light"
              src="/assets/workify/brand/workify-wordmark-light.svg"
              alt="Workify"
            />
            <img
              className="brand-dark"
              src="/assets/workify/brand/workify-wordmark-dark.svg"
              alt="Workify"
            />
          </Link>
          <SiteNavigation />
          <div className="header-actions">
            <Preferences />
            {user && user.role !== 'ADMIN' && (
              <NotificationLink key={user.id} current={ownNotifications} />
            )}
            <Link
              className={`secondary button-link workspace-link${user ? ' header-user-link' : ''}`}
              href={user ? '/me/profile' : '/'}
            >
              {user ? (
                <>
                  <span className="header-user-name">
                    {[user.lastName, user.firstName, user.middleName].filter(Boolean).join(' ')}
                  </span>
                  <HeaderUserAvatar user={user} />
                </>
              ) : (
                <>
                  {t('Войти')}
                  <Icon name="user" />
                </>
              )}
            </Link>
            <MobileNavigation user={user} />
          </div>
        </div>
      </header>
      <div
        className={`app-layout${workspaceView ? ' app-layout-workspace' : welcomeView && !user ? ' app-layout-welcome' : ''}`}
      >
        {workspaceView && <WorkspaceNavigation user={user} />}
        <RouteFocus />
        <main
          id="main-content"
          tabIndex={-1}
          className={welcomeView ? (user ? 'account-main' : 'welcome-main') : 'profile-main'}
        >
          <Suspense
            fallback={
              <div className="profile-card" role="status">
                {t('Загружаем рабочее пространство…')}
              </div>
            }
          >
            <React.Fragment key={`${location.pathname}${location.search}:${user?.id ?? 'guest'}`}>
              {renderPageContent()}
            </React.Fragment>
          </Suspense>
        </main>
      </div>
      <footer>
        <span>Workify</span>
        <span>{t('Для работы, у которой есть результат.')}</span>
      </footer>
      <ScrollToTop />
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
