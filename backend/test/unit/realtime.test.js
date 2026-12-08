import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRealtimeService } from '../../src/services/realtime.service.js';

function createMockResponse() {
  const emitter = new EventEmitter();
  const headers = {};
  const chunks = [];

  return {
    statusCode: 0,
    writableEnded: false,
    headers,
    chunks,
    setHeader(name, value) {
      headers[name] = value;
    },
    write(chunk) {
      chunks.push(chunk);

      return true;
    },
    end() {
      this.writableEnded = true;
      emitter.emit('close');
    },
    on(event, listener) {
      emitter.on(event, listener);
    },
    off(event, listener) {
      emitter.off(event, listener);
    },
    emit(event) {
      emitter.emit(event);
    },
  };
}

test('SSE-сервис устанавливает заголовки потока, отправляет connected и очищает закрытые подключения', () => {
  const realtime = createRealtimeService({ heartbeatMs: 0 });
  const response = createMockResponse();

  realtime.subscribe({ userId: 'user-1', role: 'CLIENT', response });

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'text/event-stream; charset=utf-8');
  assert.equal(response.headers['Cache-Control'], 'no-cache, no-store, no-transform');
  assert.equal(response.headers['X-Accel-Buffering'], 'no');
  assert.equal(response.chunks[0], 'event: connected\ndata: {"ok":true}\n\n');
  assert.deepEqual(realtime.stats(), { connections: 1, users: 1 });

  response.emit('close');
  assert.deepEqual(realtime.stats(), { connections: 0, users: 0 });
  realtime.closeAll();
});

test('SSE-сервис доставляет события пользователям без дублей и адресует админские события только ADMIN', () => {
  const realtime = createRealtimeService({ heartbeatMs: 0 });
  const clientA = createMockResponse();
  const clientB = createMockResponse();
  const admin = createMockResponse();

  realtime.subscribe({ userId: 'client-1', role: 'CLIENT', response: clientA });
  realtime.subscribe({ userId: 'client-2', role: 'CLIENT', response: clientB });
  realtime.subscribe({ userId: 'admin-1', role: 'ADMIN', response: admin });

  const deliveredUsers = realtime.emitToUsers(
    ['client-1', 'client-1', 'client-2', null],
    'data.changed',
    { scopes: ['orders'] },
  );

  assert.equal(deliveredUsers, 2);
  assert.equal(clientA.chunks.at(-1), 'event: data.changed\ndata: {"scopes":["orders"]}\n\n');
  assert.equal(clientB.chunks.at(-1), 'event: data.changed\ndata: {"scopes":["orders"]}\n\n');
  assert.equal(admin.chunks.length, 1);

  const deliveredAdmins = realtime.emitToAdmins('data.changed', { scopes: ['admin-complaints'] });

  assert.equal(deliveredAdmins, 1);
  assert.equal(
    admin.chunks.at(-1),
    'event: data.changed\ndata: {"scopes":["admin-complaints"]}\n\n',
  );
  assert.equal(clientA.chunks.length, 2);

  const deliveredAll = realtime.emitToAll('data.changed', { scopes: ['projects'] });

  assert.equal(deliveredAll, 3);
  assert.equal(clientA.chunks.at(-1), 'event: data.changed\ndata: {"scopes":["projects"]}\n\n');
  assert.equal(clientB.chunks.at(-1), 'event: data.changed\ndata: {"scopes":["projects"]}\n\n');
  assert.equal(admin.chunks.at(-1), 'event: data.changed\ndata: {"scopes":["projects"]}\n\n');

  realtime.closeAll();
  assert.deepEqual(realtime.stats(), { connections: 0, users: 0 });
});

test('SSE-сервис ограничивает число подключений на пользователя и закрывает потоки при отзыве сессии', () => {
  const realtime = createRealtimeService({ heartbeatMs: 0, maxConnectionsPerUser: 2 });
  const first = createMockResponse();
  const second = createMockResponse();
  const third = createMockResponse();

  realtime.subscribe({ userId: 'user-1', role: 'CLIENT', sessionId: 's-1', response: first });
  realtime.subscribe({ userId: 'user-1', role: 'CLIENT', sessionId: 's-2', response: second });
  realtime.subscribe({ userId: 'user-1', role: 'CLIENT', sessionId: 's-3', response: third });

  assert.equal(first.writableEnded, true);
  assert.equal(
    first.chunks.at(-1),
    'event: stream.replaced\ndata: {"reason":"MAX_CONNECTIONS"}\n\n',
  );
  assert.equal(second.writableEnded, false);
  assert.equal(third.writableEnded, false);
  assert.deepEqual(realtime.stats(), { connections: 2, users: 1 });

  const revokedOne = realtime.emitSessionRevokedBySession('user-1', 's-2', {
    code: 'SESSION_LOGGED_OUT',
  });

  assert.equal(revokedOne, 1);
  assert.equal(
    second.chunks.at(-1),
    'event: session.revoked\ndata: {"code":"SESSION_LOGGED_OUT"}\n\n',
  );
  assert.equal(second.writableEnded, true);
  assert.equal(third.writableEnded, false);

  const revoked = realtime.emitSessionRevoked('user-1', {
    code: 'ACCOUNT_BLOCKED',
    blockedUntil: null,
  });

  assert.equal(revoked, 1);
  assert.equal(
    third.chunks.at(-1),
    'event: session.revoked\ndata: {"code":"ACCOUNT_BLOCKED","blockedUntil":null}\n\n',
  );
  assert.equal(third.writableEnded, true);
  assert.deepEqual(realtime.stats(), { connections: 0, users: 0 });
  realtime.closeAll();
});
