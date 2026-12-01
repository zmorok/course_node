import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { auditData } from '../../src/utils/audit-data.js';
import { auditQuery } from '../../src/validators/audit.js';
import { createAuditRepository } from '../../src/repositories/audit.repository.js';

test('сериализация аудита рекурсивно удаляет учетные данные и не сохраняет ссылки на изменяемые объекты вызывающего кода', () => {
  const input = {
    password: 'secret-1',
    nested: {
      accessToken: 'secret-2',
      cookie: 'secret-3',
      storageKey: 'secret-4',
      safe: 'visible',
    },
    old: { password_hash: 'secret-5' },
    array: [{ authorization: 'secret-6', id: 'visible' }],
  };

  const output = auditData(input);

  assert(!JSON.stringify(output).includes('secret-'));
  assert.equal(output.nested.safe, 'visible');
  assert.equal(output.array[0].id, 'visible');
  assert.equal(input.password, 'secret-1');
  assert.equal(Object.getPrototypeOf(output), null);
});
test('сериализация аудита ограничивает вложенные массивы, текст и циклы и безопасно форматирует даты', () => {
  const cycle = {};

  cycle.self = cycle;

  const result = auditData({
    cycle,
    text: 'x'.repeat(6000),
    items: Array(120).fill(1),
    date: new Date('2030-01-01T00:00:00Z'),
  });

  assert.equal(result.text.length, 5000);
  assert.equal(result.items.length, 100);
  assert.equal(result.date, '2030-01-01T00:00:00.000Z');
  assert(auditData('x'.repeat(4999) + '😀').isWellFormed());
  assert(JSON.stringify(result).includes('Ограничена вложенность'));
});
test('фильтры аудита отклоняют неверные идентификаторы, сортировку, даты и лишние поля, сохраняя буквальный поиск', () => {
  assert.equal(auditQuery({ search: ' %_ ', sort: 'oldest' }).search, '%_');
  for (const query of [
    { actorId: 'x' },
    { entityId: 'x' },
    { sort: 'random' },
    { pageSize: '25' },
    { action: 'login OR 1=1' },
    { entityType: 'users;drop' },
    { createdFrom: '2030-02-02T00:00:00Z', createdTo: '2030-02-01T00:00:00Z' },
    { metadata: 'x' },
  ]) {
    assert.throws(() => auditQuery(query));
  }
  assert.equal(auditQuery({ actorId: randomUUID(), page: '2' }).page, 2);
});
test('центральная запись аудита передает структурированные данные в Prisma и исключает секретные снимки', async () => {
  let written;

  const repo = createAuditRepository({
    $queryRaw: async () => [{ now: new Date() }],
    audit_logs: {
      create: async ({ data }) => {
        written = data;
      },
    },
  });

  await repo.audit(
    null,
    'TEST',
    'user',
    randomUUID(),
    { safe: "x'); DROP TABLE users; --", refreshToken: 'hidden' },
    { oldData: { passwordHash: 'hidden', name: 'Before' }, newData: { name: 'After' } },
  );
  assert(written.metadata.safe.includes('DROP TABLE'));
  assert.deepEqual(written.old_data, { name: 'Before' });
  assert.deepEqual(written.new_data, { name: 'After' });
  assert(!JSON.stringify(written).includes('hidden'));
  await assert.rejects(repo.audit(null, 'TEST', 'user', null, []), TypeError);
});
