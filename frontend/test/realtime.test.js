import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseSseChunks } from '../src/realtime.js';

test('парсер SSE разбирает фрагментированные чанки, CRLF, комментарии ping и несколько событий подряд', () => {
  const first = parseSseChunks(
    ': ping\r\n\r\nevent: connected\r\ndata: {"ok":true}\r\n\r\nevent: data.',
  );

  assert.deepEqual(first.events, [{ event: 'connected', data: { ok: true } }]);
  assert.equal(first.rest, 'event: data.');

  const second = parseSseChunks(
    `${first.rest}changed\ndata: {"scopes":["orders"],\ndata: "orderId":"123"}\n\nevent: notification.created\ndata: {"type":"ORDER_COMPLETED"}\n\n`,
  );

  assert.deepEqual(second.events, [
    { event: 'data.changed', data: { scopes: ['orders'], orderId: '123' } },
    { event: 'notification.created', data: { type: 'ORDER_COMPLETED' } },
  ]);
  assert.equal(second.rest, '');
});

test('парсер SSE безопасно сохраняет не-JSON данные как raw-строку', () => {
  const parsed = parseSseChunks('event: custom\ndata: plain-text\n\n');

  assert.deepEqual(parsed.events, [{ event: 'custom', data: { raw: 'plain-text' } }]);
  assert.equal(parsed.rest, '');
});

test('единое SSE-подключение с Web Lock ретранслирует события между вкладками и передает лидерство при закрытии', async (context) => {
  const original = Object.fromEntries(
    ['window', 'navigator', 'BroadcastChannel', 'fetch'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const channels = new Map();
  const heldLocks = new Set();
  const lockWaiters = new Map();

  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      this.closed = false;
      this.received = [];
      let set = channels.get(name);

      if (!set) {
        set = new Set();
        channels.set(name, set);
      }

      set.add(this);
    }

    postMessage(data) {
      if (this.closed) {
        return;
      }

      for (const peer of channels.get(this.name) ?? []) {
        if (peer !== this && !peer.closed) {
          peer.received.push(data);
          queueMicrotask(() => {
            if (!peer.closed) {
              peer.onmessage?.({ data });
            }
          });
        }
      }
    }

    close() {
      this.closed = true;
      channels.get(this.name)?.delete(this);
    }
  }

  function releaseLock(name) {
    heldLocks.delete(name);
    const waiters = lockWaiters.get(name);

    while (waiters?.length) {
      const next = waiters.shift();

      if (next.signal?.aborted) {
        continue;
      }

      runWithLock(name, next.callback).then(next.resolve, next.reject);
      return;
    }
  }

  async function runWithLock(name, callback) {
    heldLocks.add(name);

    try {
      return await callback();
    } finally {
      releaseLock(name);
    }
  }

  const locks = {
    request(name, optionsOrCallback, maybeCallback) {
      const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
      const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
      const signal = options?.signal;

      if (signal?.aborted) {
        return Promise.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      }

      if (!heldLocks.has(name)) {
        return runWithLock(name, callback);
      }

      return new Promise((resolve, reject) => {
        const entry = { signal, callback, resolve, reject };
        const waiters = lockWaiters.get(name) ?? [];

        waiters.push(entry);
        lockWaiters.set(name, waiters);
        signal?.addEventListener(
          'abort',
          () => {
            const index = waiters.indexOf(entry);

            if (index !== -1) {
              waiters.splice(index, 1);
            }

            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          },
          { once: true },
        );
      });
    },
  };

  const target = new EventTarget();
  const realtimeEvents = [];
  const calls = [];
  const streams = [];
  const encoder = new TextEncoder();

  target.addEventListener('workify:realtime', (event) => realtimeEvents.push(event.detail));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks } });
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    configurable: true,
    value: MockBroadcastChannel,
  });

  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });

    let streamController;
    const body = new ReadableStream({
      start(controller) {
        streamController = controller;
      },
    });

    options?.signal?.addEventListener(
      'abort',
      () => {
        try {
          streamController?.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        } catch {
          // поток уже закрыт
        }
      },
      { once: true },
    );

    streams.push(streamController);

    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  };

  let stopTab1 = null;
  let stopTab2 = null;

  context.after(() => {
    stopTab1?.();
    stopTab2?.();

    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  });

  const { startRealtime } = await import(`../src/realtime.js?test=${randomUUID()}`);

  const waitFor = async (predicate, message) => {
    for (let index = 0; index < 40; index += 1) {
      if (predicate()) {
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    assert.fail(message);
  };

  stopTab1 = startRealtime('user-1');
  await waitFor(() => calls.length === 1 && streams[0], 'Первая вкладка должна открыть SSE-поток');

  assert.match(calls[0].url, /^\/api\/events\?stream=/);
  assert.equal(calls[0].options.cache, 'no-store');

  stopTab2 = startRealtime('user-1');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);

  streams[0].enqueue(
    encoder.encode(
      'event: connected\ndata: {"ok":true}\n\nevent: data.changed\ndata: {"scopes":["public-reviews","public-profile","freelancers"],"userId":"target-user"}\n\n',
    ),
  );

  await waitFor(
    () => realtimeEvents.length === 2,
    'Обе вкладки должны получить событие data.changed через SSE и BroadcastChannel',
  );

  assert.equal(realtimeEvents[0].userId, 'target-user');
  assert.equal(realtimeEvents[1].userId, 'target-user');
  assert.deepEqual(realtimeEvents[1].scopes, ['public-reviews', 'public-profile', 'freelancers']);

  stopTab1();
  stopTab1 = null;

  await waitFor(
    () => calls.length === 2,
    'После закрытия первой вкладки вторая должна подхватить SSE-поток',
  );
  assert.match(calls[1].url, /^\/api\/events\?stream=/);
  assert.notEqual(calls[1].url, calls[0].url);
  assert.equal(calls[1].options.cache, 'no-store');

  stopTab2();
  stopTab2 = null;
});

test('событие stream.replaced откладывает переподключение вместо немедленного цикла пинг-понга', async (context) => {
  const original = Object.fromEntries(
    ['window', 'navigator', 'BroadcastChannel', 'fetch'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const calls = [];
  const streams = [];
  const encoder = new TextEncoder();

  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });

    let streamController;
    const body = new ReadableStream({
      start(controller) {
        streamController = controller;
      },
    });

    options?.signal?.addEventListener(
      'abort',
      () => {
        try {
          streamController?.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        } catch {}
      },
      { once: true },
    );
    streams.push(streamController);

    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  };

  let stop = null;

  context.after(() => {
    stop?.();

    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  });

  const { startRealtime } = await import(`../src/realtime.js?test=${randomUUID()}`);

  stop = startRealtime('user-1', { replacedDelayMs: 60000 });

  for (let index = 0; index < 30 && !streams[0]; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert.equal(calls.length, 1);
  streams[0].enqueue(
    encoder.encode('event: stream.replaced\ndata: {"reason":"MAX_CONNECTIONS"}\n\n'),
  );
  await new Promise((resolve) => setTimeout(resolve, 1200));
  assert.equal(calls.length, 1);
  stop();
  stop = null;
});
