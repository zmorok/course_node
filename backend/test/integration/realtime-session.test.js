import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { createRealtimeService } from '../../src/services/realtime.service.js';
import { marketplace } from '../helpers/marketplace.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error('Используйте временную базу данных тестовой инфраструктуры');
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
const pool = createDatabasePool(config.database);

after(() => pool.end());

async function openSse(baseUrl, token) {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/events`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
    signal: controller.signal,
  });

  assert.equal(response.status, 200);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  return {
    close: () => controller.abort(),
    async readUntil(text, timeoutMs = 4000) {
      const deadline = Date.now() + timeoutMs;

      while (!buffer.includes(text) && Date.now() < deadline) {
        const chunk = await Promise.race([
          reader.read(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`Таймаут ожидания SSE: ${text}`)), 1000),
          ),
        ]);

        if (chunk.done) {
          break;
        }

        buffer += decoder.decode(chunk.value, { stream: true });
      }

      return buffer;
    },
    async waitClose() {
      while (true) {
        const chunk = await reader.read();

        if (chunk.done) {
          return buffer;
        }

        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
  };
}

test('SSE-поток закрывается событием session.revoked при смене пароля и точечно при logout', async (context) => {
  const realtime = createRealtimeService({ heartbeatMs: 0 });

  context.after(() => realtime.closeAll());

  const app = await marketplace(context, pool, config, { realtime });
  const email = `${randomUUID()}@example.invalid`;
  const password = 'initial-sse-password';
  const username = `sse_${randomUUID().replaceAll('-', '')}`;

  const reg = await app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Workify-Client': 'browser' },
    body: JSON.stringify({ email, username, firstName: 'Светлана', lastName: 'Поток', password }),
  });

  assert.equal(reg.response.status, 201);

  const cookie1 = reg.response.headers.get('set-cookie').split(';')[0];
  const token1 = reg.body.accessToken;

  const login2 = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Workify-Client': 'browser' },
    body: JSON.stringify({ email, password }),
  });

  assert.equal(login2.response.status, 200);

  const token2 = login2.body.accessToken;
  const stream1 = await openSse(app.baseUrl, token1);
  const stream2 = await openSse(app.baseUrl, token2);

  await stream1.readUntil('event: connected');
  await stream2.readUntil('event: connected');

  // Выход из 1-й сессии закрывает только stream1, оставляя stream2 открытым
  const logout1 = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: { 'X-Workify-Client': 'browser', Cookie: cookie1 },
  });

  assert.equal(logout1.response.status, 204);

  const closed1 = await stream1.waitClose();

  assert.match(closed1, /event: session\.revoked/);
  assert.match(closed1, /SESSION_LOGGED_OUT/);
  assert.equal(realtime.stats().connections, 1);

  // Смена пароля через 2-ю сессию отзывает все оставшиеся потоки с PASSWORD_CHANGED
  const passChanged = await app.api({ token: token2 }, '/me/password', 'POST', {
    currentPassword: password,
    newPassword: 'updated-sse-password',
  });

  assert.equal(passChanged.response.status, 200);

  const closed2 = await stream2.waitClose();

  assert.match(closed2, /event: session\.revoked/);
  assert.match(closed2, /PASSWORD_CHANGED/);
  assert.equal(realtime.stats().connections, 0);
});
