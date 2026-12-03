import test from 'node:test';
import assert from 'node:assert/strict';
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
