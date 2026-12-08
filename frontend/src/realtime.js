import { useEffect, useRef } from 'react';
import { openEventStream, endSession } from './api.js';
import { locale, uiMessage } from './i18n.js';

// разбор буфера SSE-потока на отдельные события и незавершенный хвост
export function parseSseChunks(buffer) {
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events = [];

  for (const block of blocks) {
    if (!block.trim()) {
      continue;
    }

    let event = 'message';
    const dataLines = [];

    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) {
        continue;
      }

      if (line.startsWith('event:')) {
        event = line.slice(6).trim() || 'message';
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }

    if (!dataLines.length && event === 'message') {
      continue;
    }

    const raw = dataLines.join('\n');
    let data = null;

    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = { raw };
      }
    }

    events.push({ event, data });
  }

  return { events, rest };
}

function formatRevokedMessage(payload) {
  if (payload?.code === 'ACCOUNT_BLOCKED') {
    if (payload.blockedUntil) {
      const formatted = new Date(payload.blockedUntil).toLocaleString(locale(), {
        dateStyle: 'short',
        timeStyle: 'short',
      });

      return uiMessage('{0}. {1}', [
        uiMessage('Аккаунт временно заблокирован'),
        uiMessage('Блокировка действует до {0}', [formatted]),
      ]);
    }

    return uiMessage('Аккаунт заблокирован навсегда');
  }

  if (payload?.code === 'ACCOUNT_DELETED') {
    return uiMessage('Аккаунт удален администратором');
  }

  if (payload?.code === 'SESSION_REVOKED') {
    return uiMessage('Данные аккаунта изменены администратором. Войдите снова');
  }

  if (payload?.code === 'PASSWORD_CHANGED') {
    return uiMessage('Пароль изменен. Войдите с новым паролем.');
  }

  return uiMessage('Сессия завершена. Войдите снова');
}

export function startRealtime(userId, { replacedDelayMs = 60000 } = {}) {
  const controller = new AbortController();
  const delays = [1000, 2000, 5000, 10000];
  let attempt = 0;
  let stopped = false;
  let retryWakeup = null;
  const nextStreamPath = () =>
    `/events?stream=${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const channel =
    typeof BroadcastChannel !== 'undefined' && userId
      ? new BroadcastChannel('workify-realtime')
      : null;

  function handleEvent(event, data, { relay = true } = {}) {
    if (event === 'connected') {
      attempt = 0;

      return true;
    }

    if (event === 'session.revoked') {
      stopped = true;
      endSession(formatRevokedMessage(data));
      controller.abort();

      return false;
    }

    if (event === 'notification.created') {
      window.dispatchEvent(new Event('workify:notifications'));
      window.dispatchEvent(
        new CustomEvent('workify:realtime', {
          detail: { event: 'notification.created', ...(data ?? {}) },
        }),
      );

      if (relay && channel) {
        channel.postMessage({ type: 'sse', userId, event, data });
      }

      return true;
    }

    if (event === 'data.changed') {
      if (data?.scopes?.includes('notifications')) {
        window.dispatchEvent(new Event('workify:notifications'));
      }

      window.dispatchEvent(
        new CustomEvent('workify:realtime', { detail: { event: 'data.changed', ...(data ?? {}) } }),
      );

      if (relay && channel) {
        channel.postMessage({ type: 'sse', userId, event, data });
      }
    }

    return true;
  }

  if (channel) {
    channel.onmessage = (message) => {
      if (stopped || controller.signal.aborted) {
        return;
      }

      if (message.data?.type === 'sse' && message.data.userId === userId) {
        handleEvent(message.data.event, message.data.data, { relay: false });
      }
    };
  }

  const waitReconnect = (ms) =>
    new Promise((resolve) => {
      if (stopped || controller.signal.aborted) {
        resolve();

        return;
      }

      const done = () => {
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', done);
        retryWakeup = null;
        resolve();
      };

      const timer = setTimeout(done, ms);

      retryWakeup = done;
      controller.signal.addEventListener('abort', done, { once: true });
    });

  const handleOnline = () => retryWakeup?.();

  window.addEventListener('online', handleOnline);

  async function runStreamLoop() {
    while (!stopped && !controller.signal.aborted) {
      let replaced = false;

      try {
        const response = await openEventStream(nextStreamPath(), { signal: controller.signal });

        if (!response.body) {
          throw new Error('Пустой поток событий');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        try {
          while (!stopped && !controller.signal.aborted) {
            const { value, done } = await reader.read();

            if (done) {
              break;
            }

            buffer += decoder.decode(value, { stream: true });

            const parsed = parseSseChunks(buffer);

            buffer = parsed.rest;

            for (const entry of parsed.events) {
              if (entry.event === 'stream.replaced') {
                replaced = true;
                break;
              }

              if (!handleEvent(entry.event, entry.data)) {
                return;
              }
            }

            if (replaced) {
              break;
            }
          }
        } finally {
          reader.releaseLock();
        }
      } catch (error) {
        if (stopped || controller.signal.aborted || error?.name === 'AbortError') {
          break;
        }

        if (error?.status === 401 || error?.status === 403 || error?.code === 'ACCOUNT_BLOCKED') {
          break;
        }
      }

      if (stopped || controller.signal.aborted) {
        break;
      }

      const delay = replaced ? replacedDelayMs : delays[Math.min(attempt, delays.length - 1)];

      if (!replaced) {
        attempt += 1;
      }

      await waitReconnect(delay);
    }
  }

  if (channel && typeof navigator !== 'undefined' && navigator.locks?.request) {
    navigator.locks
      .request(`workify-realtime:${userId}`, { signal: controller.signal }, async () => {
        if (stopped || controller.signal.aborted) {
          return;
        }

        await runStreamLoop();
      })
      .catch((error) => {
        if (error?.name !== 'AbortError' && !stopped && !controller.signal.aborted) {
          runStreamLoop();
        }
      });
  } else {
    runStreamLoop();
  }

  return () => {
    stopped = true;
    window.removeEventListener('online', handleOnline);

    if (channel) {
      channel.onmessage = null;
      channel.close();
    }

    controller.abort();
  };
}

export function useRealtimeRefresh(scopes, callback, { match } = {}) {
  const callbackRef = useRef(callback);
  const matchRef = useRef(match);
  const key = Array.isArray(scopes) ? scopes.join(',') : (scopes ?? '');

  callbackRef.current = callback;
  matchRef.current = match;

  useEffect(() => {
    if (!key) {
      return undefined;
    }

    const targets = new Set(key.split(',').filter(Boolean));
    let timer = null;
    let pendingDetail = null;

    const handleRealtime = (event) => {
      const detail = event.detail;

      if (!detail || detail.event !== 'data.changed') {
        return;
      }

      if (!detail.scopes?.some((scope) => targets.has(scope))) {
        return;
      }

      if (matchRef.current && !matchRef.current(detail)) {
        return;
      }

      pendingDetail = pendingDetail
        ? {
            ...pendingDetail,
            ...detail,
            scopes: [...new Set([...(pendingDetail.scopes ?? []), ...(detail.scopes ?? [])])],
            orderId: detail.orderId ?? pendingDetail.orderId,
            projectId: detail.projectId ?? pendingDetail.projectId,
            userId: detail.userId ?? pendingDetail.userId,
          }
        : detail;

      clearTimeout(timer);
      timer = setTimeout(() => {
        const merged = pendingDetail;

        pendingDetail = null;
        callbackRef.current?.(merged);
      }, 250);
    };

    window.addEventListener('workify:realtime', handleRealtime);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('workify:realtime', handleRealtime);
    };
  }, [key]);
}
