import { createPrismaClient } from '../../src/config/prisma.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { createHealthRepository } from '../../src/repositories/health.repository.js';
import { withTransaction } from '../helpers/pg-transaction.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error(
    'Запускайте интеграционные тесты через scripts/test-infrastructure.mjs в его временной базе данных',
  );
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test', PGPOOL_MAX: '2' });
const pool = createDatabasePool(config.database);
const prisma = createPrismaClient(pool);
const ownedIds = [];

after(async () => {
  try {
    if (ownedIds.length) {
      await pool.query('DELETE FROM workify.categories WHERE id = ANY($1::uuid[])', [ownedIds]);
    }
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
});
test('репозиторий подключается к PostgreSQL 17 через настроенный пул соединений', async () => {
  assert.equal(await createHealthRepository(prisma).ping(), true);

  const result = await pool.query(
    "SELECT current_setting('server_version_num')::int / 10000 AS major",
  );

  assert.equal(result.rows[0].major, 17);
});
test('транзакция использует одно соединение, фиксирует параметризованные данные и не выполняет переданный SQL-текст', async () => {
  const id = randomUUID();

  ownedIds.push(id);

  const hostileText = "Тест'); DROP TABLE workify.categories; --";

  await withTransaction(pool, async (client) => {
    const before = await client.query('SELECT pg_backend_pid() AS pid');

    await client.query('INSERT INTO workify.categories (id, slug, name) VALUES ($1, $2, $3)', [
      id,
      `test-${id}`,
      hostileText,
    ]);

    const after = await client.query('SELECT pg_backend_pid() AS pid');

    assert.equal(before.rows[0].pid, after.rows[0].pid);
  });

  const result = await pool.query('SELECT name FROM workify.categories WHERE id = $1', [id]);

  assert.equal(result.rows[0].name, hostileText);
});
test('сбой операции откатывает выполненные вставки в PostgreSQL', async () => {
  const id = randomUUID();

  ownedIds.push(id);

  const failure = new Error('expected rollback');

  await assert.rejects(
    withTransaction(pool, async (client) => {
      await client.query('INSERT INTO workify.categories (id, slug, name) VALUES ($1, $2, $3)', [
        id,
        `test-${id}`,
        'Откат',
      ]);
      throw failure;
    }),
    (error) => error === failure,
  );
  assert.equal(
    (await pool.query('SELECT id FROM workify.categories WHERE id = $1', [id])).rowCount,
    0,
  );
});
test('нарушение SQL-ограничения откатывается, а соединение из пула остается работоспособным', async () => {
  await assert.rejects(
    withTransaction(pool, (client) =>
      client.query('INSERT INTO workify.categories (slug, name) VALUES ($1, $2)', [
        'web-development',
        'Duplicate',
      ]),
    ),
    { code: '23505' },
  );
  assert.equal(await createHealthRepository(prisma).ping(), true);
});
