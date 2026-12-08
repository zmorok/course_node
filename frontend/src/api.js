import { t, locale, errorText } from './i18n.js';

let accessToken;
let refreshPromise;
let currentUserId = null;
const channel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('workify-auth')
    : null;

function forgetSession(message) {
  accessToken = undefined;
  currentUserId = null;
  window.dispatchEvent(new CustomEvent('workify:session-ended', { detail: message }));
}

function syncSessionUser(user, { broadcast = false } = {}) {
  const nextId = user?.id ?? null;

  if (nextId && currentUserId !== nextId) {
    currentUserId = nextId;
    window.dispatchEvent(new CustomEvent('workify:session-changed', { detail: user }));
  }

  if (broadcast && nextId) {
    channel?.postMessage({ type: 'login', userId: nextId });
  }
}

export function endSession(message) {
  forgetSession(message);
  channel?.postMessage(
    message
      ? { type: 'logout', message: typeof message === 'string' ? message : t(message) }
      : 'logout',
  );
}

if (channel) {
  channel.onmessage = (event) => {
    if (event.data === 'logout') {
      forgetSession();
    } else if (event.data?.type === 'logout') {
      forgetSession(event.data.message);
    } else if (
      event.data?.type === 'login' &&
      event.data.userId &&
      event.data.userId !== currentUserId
    ) {
      accessToken = undefined;
      restoreSession().catch(() => {});
    }
  };
}

export class ApiError extends Error {
  constructor(status, data) {
    super();
    this.sourceMessage =
      data?.error?.message ??
      data?.message ??
      (status === 413
        ? 'Максимальный размер файла 10 МБ'
        : 'Сервис временно недоступен. Повторите позже');
    this.status = status;
    this.code = data?.error?.code ?? (status === 413 ? 'FILE_TOO_LARGE' : undefined);
    this.sourceDetails = data?.error?.details ?? [];
  }
  get message() {
    return errorText(this.sourceMessage);
  }
  get details() {
    return this.sourceDetails.map((issue) => {
      if (issue.field === 'blockedUntil' && issue.message) {
        const formatted = new Date(issue.message).toLocaleString(locale(), {
          dateStyle: 'short',
          timeStyle: 'short',
        });

        return { ...issue, message: t('Блокировка действует до {0}', [formatted]) };
      }

      return { ...issue, message: errorText(issue.message, 'Check this field.') };
    });
  }
}

async function send(path, { method = 'GET', body, responseType } = {}) {
  let response;
  const multipart = body instanceof FormData;

  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(multipart ? 60000 : 10000),
      headers: {
        ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-Workify-Client': 'browser' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0);
  }

  if (response.ok && responseType === 'blob') {
    return response.blob();
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(response.status, data);
  }

  return data;
}

const sessionLock = (operation) =>
  navigator.locks ? navigator.locks.request('workify-session', operation) : operation();

export function restoreSession() {
  if (!refreshPromise) {
    refreshPromise = sessionLock(async () => {
      const result = await send('/auth/refresh', { method: 'POST' });

      accessToken = result.accessToken;
      syncSessionUser(result.user);

      return result.user;
    }).finally(() => {
      refreshPromise = undefined;
    });
  }

  return refreshPromise;
}

export async function authenticate(mode, body) {
  return sessionLock(async () => {
    const result = await send(`/auth/${mode}`, { method: 'POST', body });

    accessToken = result.accessToken;
    syncSessionUser(result.user, { broadcast: true });

    return result.user;
  });
}

export async function logout() {
  await sessionLock(() => send('/auth/logout', { method: 'POST' }));
  forgetSession();
  channel?.postMessage('logout');
}

export async function api(path, options) {
  try {
    return await send(path, options);
  } catch (error) {
    if (error.status === 401) {
      try {
        await restoreSession();
      } catch (refreshError) {
        if ([401, 403].includes(refreshError.status)) {
          forgetSession(refreshError.message);
        }

        throw refreshError;
      }

      try {
        return await send(path, options);
      } catch (retryError) {
        if (retryError.status === 401 || retryError.code === 'ACCOUNT_BLOCKED') {
          forgetSession(retryError.message);
        }

        throw retryError;
      }
    }

    if (error.code === 'ACCOUNT_BLOCKED') {
      forgetSession(error.message);
    }

    throw error;
  }
}

export async function openEventStream(path, { signal } = {}) {
  const connect = async () => {
    try {
      return await fetch(`/api${path}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
        headers: {
          Accept: 'text/event-stream',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw error;
      }

      throw new ApiError(0);
    }
  };

  let response = await connect();

  if (response.status === 401) {
    try {
      await restoreSession();
    } catch (refreshError) {
      if ([401, 403].includes(refreshError.status)) {
        forgetSession(refreshError.message);
      }

      throw refreshError;
    }

    response = await connect();
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = new ApiError(response.status, data);

    if (response.status === 401 || error.code === 'ACCOUNT_BLOCKED') {
      forgetSession(error.message);
    }

    throw error;
  }

  return response;
}
