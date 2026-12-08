import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { english } from '../src/en.js';

async function client(context, responses) {
  const original = Object.fromEntries(
    ['window', 'navigator', 'BroadcastChannel', 'fetch'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const events = [];
  const calls = [];
  const target = new EventTarget();

  target.addEventListener('workify:session-ended', (event) => events.push(event.detail));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });

    const next = responses.shift();

    assert(next, 'Неожиданный лишний HTTP-запрос');

    if (next.rawBody !== undefined) {
      return new Response(next.rawBody, {
        status: next.status,
        headers: { 'Content-Type': next.contentType ?? 'text/html' },
      });
    }

    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  context.after(() => {
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  });

  const api = await import(`../src/api.js?test=${randomUUID()}`);

  return { ...api, calls, events };
}

const problem = (status, code) => ({
  status,
  body: { error: { code, message: code, details: [] } },
});
const refresh = {
  status: 200,
  body: { user: { id: 'user-id' }, accessToken: 'fresh-access-token' },
};

test('существующая ошибка API переводится на текущий язык без повторного запроса', async (context) => {
  const original = globalThis.localStorage;
  let language = 'ru';

  globalThis.localStorage = { getItem: () => language };
  context.after(() => {
    globalThis.localStorage = original;
  });

  const app = await client(context, [
    {
      status: 422,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Пароли не совпадают',
          details: [{ field: 'password', message: 'Повторите тот же пароль' }],
        },
      },
    },
  ]);
  let error;

  try {
    await app.api('/me/profile');
  } catch (problem) {
    error = problem;
  }

  assert.equal(error.message, 'Пароли не совпадают');
  language = 'en';
  assert.equal(error.message, english['Пароли не совпадают']);
  assert.equal(error.details[0].message, english['Повторите тот же пароль']);
  language = 'ru';
  assert.equal(error.message, 'Пароли не совпадают');
  assert.equal(app.calls.length, 1);
});
test('бизнес-ошибка 403 после успешного refresh сохраняет текущую сессию', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    refresh,
    problem(403, 'INVALID_CURRENT_PASSWORD'),
  ]);

  await assert.rejects(
    app.api('/me/profile', { method: 'PATCH', body: { email: 'new@example.invalid' } }),
    { code: 'INVALID_CURRENT_PASSWORD' },
  );
  assert.equal(app.calls.length, 3);
  assert.equal(app.events.length, 0);
  assert.equal(app.calls[1].url, '/api/auth/refresh');
  assert.equal(app.calls[2].options.headers.Authorization, 'Bearer fresh-access-token');
});
test('отклоненный refresh завершает локальную сессию без повтора изменения профиля', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    problem(403, 'ACCOUNT_BLOCKED'),
  ]);

  await assert.rejects(app.api('/me/profile', { method: 'PATCH', body: { firstName: 'Имя' } }), {
    code: 'ACCOUNT_BLOCKED',
  });
  assert.equal(app.calls.length, 2);
  assert.deepEqual(app.events, ['ACCOUNT_BLOCKED']);
});
test('запрос с истекшим токеном повторяется один раз и возвращает успешный результат', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    refresh,
    { status: 200, body: { profile: { firstName: 'Имя' } } },
  ]);

  assert.deepEqual(await app.api('/me/profile'), { profile: { firstName: 'Имя' } });
  assert.equal(app.calls.length, 3);
  assert.equal(app.events.length, 0);
});
test('повторный 401 после refresh завершает локальную сессию без цикла повторов', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    refresh,
    problem(401, 'UNAUTHENTICATED'),
  ]);

  await assert.rejects(app.api('/me/profile'), { code: 'UNAUTHENTICATED' });
  assert.equal(app.calls.length, 3);
  assert.deepEqual(app.events, ['UNAUTHENTICATED']);
});
test('multipart-загрузка сохраняет FormData и boundary браузера, включая повтор после refresh токена', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    refresh,
    { status: 201, body: { file: { id: 'file-id' } } },
  ]);
  const form = new FormData();

  form.append('file', new Blob(['text'], { type: 'text/plain' }), 'notes.txt');
  assert.equal((await app.api('/files', { method: 'POST', body: form })).file.id, 'file-id');

  for (const call of [app.calls[0], app.calls[2]]) {
    assert.equal(call.options.body, form);
    assert(!Object.hasOwn(call.options.headers, 'Content-Type'));
    assert.equal(call.options.headers['X-Workify-Client'], 'browser');
  }

  assert.equal(app.events.length, 0);
});
test('бинарное скачивание сохраняет авторизацию, а JSON-ошибки используют безопасный формат', async (context) => {
  const app = await client(context, [
    refresh,
    { status: 200, body: 'binary-content' },
    problem(404, 'FILE_NOT_FOUND'),
  ]);

  await app.restoreSession();

  const blob = await app.api('/files/id', { responseType: 'blob' });

  assert(blob instanceof Blob);
  assert.equal(app.calls[1].options.headers.Authorization, 'Bearer fresh-access-token');
  await assert.rejects(app.api('/files/missing', { responseType: 'blob' }), {
    code: 'FILE_NOT_FOUND',
  });
});
test('не-JSON ответ 413 и загрузка слишком большого файла показывают сообщение о лимите размера', async (context) => {
  const app = await client(context, [
    { status: 413, rawBody: '<html>413 Request Entity Too Large</html>' },
  ]);

  await assert.rejects(app.api('/files', { method: 'POST', body: new FormData() }), {
    status: 413,
    code: 'FILE_TOO_LARGE',
    message: 'Максимальный размер файла 10 МБ',
  });

  const files = await import(`../src/files.js?test=${randomUUID()}`);

  await assert.rejects(files.uploadFile({ name: 'huge.png', size: files.MAX_FILE_BYTES + 1 }), {
    status: 413,
    code: 'FILE_TOO_LARGE',
    message: 'Максимальный размер файла 10 МБ',
  });
  await assert.rejects(
    files.uploadImage({ name: 'document.pdf', type: 'application/pdf', size: 1024 }),
    {
      status: 415,
      code: 'UNSUPPORTED_IMAGE_TYPE',
      message: 'Поддерживаются только изображения: PNG, JPEG, GIF, BMP и WebP',
    },
  );
  assert.equal(app.calls.length, 1);
});

test('потоковое подключение SSE обновляет истекший access-токен через refresh и повторяет запрос', async (context) => {
  const app = await client(context, [
    problem(401, 'UNAUTHENTICATED'),
    refresh,
    {
      status: 200,
      rawBody: 'event: connected\ndata: {"ok":true}\n\n',
      contentType: 'text/event-stream',
    },
  ]);

  const response = await app.openEventStream('/events');

  assert.equal(response.status, 200);
  assert.equal(app.calls.length, 3);
  assert.equal(app.calls[0].options.cache, 'no-store');
  assert.equal(app.calls[1].url, '/api/auth/refresh');
  assert.equal(app.calls[2].options.cache, 'no-store');
  assert.equal(app.calls[2].options.headers.Authorization, 'Bearer fresh-access-token');
  assert.equal(app.events.length, 0);
});

test('потоковое подключение SSE завершает локальную сессию при 403 ACCOUNT_BLOCKED и endSession', async (context) => {
  const app = await client(context, [problem(403, 'ACCOUNT_BLOCKED')]);

  await assert.rejects(app.openEventStream('/events'), { code: 'ACCOUNT_BLOCKED' });
  assert.equal(app.events.length, 1);

  app.endSession('Аккаунт заблокирован навсегда');
  assert.equal(app.events.length, 2);
  assert.equal(app.events[1], 'Аккаунт заблокирован навсегда');
});

test('смена пользователя в другой вкладке синхронизирует accessToken и React-состояние через BroadcastChannel', async (context) => {
  const original = Object.fromEntries(
    ['window', 'navigator', 'BroadcastChannel', 'fetch'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const channels = new Set();

  class MockBroadcastChannel {
    constructor() {
      this.onmessage = null;
      channels.add(this);
    }
    postMessage(data) {
      for (const peer of channels) {
        if (peer !== this) {
          queueMicrotask(() => peer.onmessage?.({ data }));
        }
      }
    }
    close() {
      channels.delete(this);
    }
  }

  const target = new EventTarget();
  const changedUsers = [];
  const responses = [
    { status: 200, body: { user: { id: 'user-a' }, accessToken: 'token-a' } },
    { status: 200, body: { user: { id: 'user-b' }, accessToken: 'token-b' } },
  ];
  const calls = [];

  target.addEventListener('workify:session-changed', (event) => changedUsers.push(event.detail));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    configurable: true,
    value: MockBroadcastChannel,
  });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();

    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  context.after(() => {
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  });

  const app = await import(`../src/api.js?test=${randomUUID()}`);

  await app.restoreSession();
  assert.deepEqual(changedUsers, [{ id: 'user-a' }]);

  const secondTabChannel = new MockBroadcastChannel();

  secondTabChannel.postMessage({ type: 'login', userId: 'user-b' });
  await new Promise((resolve) => setTimeout(resolve, 30));

  assert.deepEqual(changedUsers, [{ id: 'user-a' }, { id: 'user-b' }]);
  assert.equal(calls.length, 2);
});
