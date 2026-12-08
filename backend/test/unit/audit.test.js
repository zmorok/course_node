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

test('импортированный архив сортируется по дате события и поддерживает фильтры и пагинацию', async () => {
  const actorA = randomUUID();
  const actorB = randomUUID();
  const entries = [
    {
      id: 'entry-newer-event',
      digest: 'a'.repeat(64),
      imported_by: actorA,
      imported_at: '2026-12-08T12:03:18.001Z',
      original_data: {
        action: 'AUTH_LOGIN',
        entityType: 'user',
        entityId: actorA,
        createdAt: '2026-12-08T11:00:00.000Z',
        actor: { id: actorA, username: 'artem_dev', firstName: 'Артём', lastName: 'Серов' },
      },
    },
    {
      id: 'entry-older-event',
      digest: 'b'.repeat(64),
      imported_by: actorA,
      imported_at: '2026-12-08T12:03:18.900Z',
      original_data: {
        action: 'USER_REGISTERED',
        entityType: 'user',
        entityId: actorB,
        createdAt: '2026-03-25T04:13:10.168Z',
        actor: { id: actorB, username: 'lbelov', firstName: 'Лев', lastName: 'Белов' },
      },
    },
    {
      id: 'entry-wpf-legacy',
      digest: 'c'.repeat(64),
      imported_by: actorA,
      imported_at: '2026-12-08T12:03:18.500Z',
      original_data: {
        id: 123,
        action: 'UPDATE',
        table_name: 'users',
        changed_at: '2026-05-01T12:00:00.000Z',
        proc_name: 'core.old_action',
      },
    },
  ];

  const repo = createAuditRepository({
    audit_imported_entries: { findMany: async () => [...entries] },
  });

  const newest = await repo.imported({ sort: 'newest', page: 1, pageSize: 2 });

  assert.equal(newest.total, 3);
  assert.deepEqual(
    newest.items.map((item) => item.id),
    ['entry-newer-event', 'entry-wpf-legacy'],
  );

  const oldest = await repo.imported({ sort: 'oldest', page: 1, pageSize: 24 });

  assert.deepEqual(
    oldest.items.map((item) => item.id),
    ['entry-older-event', 'entry-wpf-legacy', 'entry-newer-event'],
  );

  const byAction = await repo.imported({ action: 'USER_REGISTERED', page: 1, pageSize: 24 });

  assert.deepEqual(
    byAction.items.map((item) => item.id),
    ['entry-older-event'],
  );

  const byLegacyEntity = await repo.imported({ entityType: 'users', page: 1, pageSize: 24 });

  assert.deepEqual(
    byLegacyEntity.items.map((item) => item.id),
    ['entry-wpf-legacy'],
  );

  const byActor = await repo.imported({ actorId: actorB, page: 1, pageSize: 24 });

  assert.deepEqual(
    byActor.items.map((item) => item.id),
    ['entry-older-event'],
  );

  const byPeriod = await repo.imported({
    createdFrom: '2026-04-01T00:00:00.000Z',
    createdTo: '2026-06-01T00:00:00.000Z',
    page: 1,
    pageSize: 24,
  });

  assert.deepEqual(
    byPeriod.items.map((item) => item.id),
    ['entry-wpf-legacy'],
  );

  const bySearch = await repo.imported({ search: 'artem_dev', page: 1, pageSize: 24 });

  assert.deepEqual(
    bySearch.items.map((item) => item.id),
    ['entry-newer-event'],
  );
});
