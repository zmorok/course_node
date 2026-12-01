import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, ConfigurationError } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const valid = {
  NODE_ENV: 'test',
  PGPASSWORD: 'test-only-password',
  AUTH_JWT_SECRET: '1234567890abcdef'.repeat(4),
};

test('конфигурация сохраняет Docker-значения по умолчанию, пробелы в секретах и неизменность настроек', () => {
  const config = loadConfig({ ...valid, PGPASSWORD: '  significant spaces  ' });

  assert.equal(config.port, 3000);
  assert.equal(config.database.host, 'postgres');
  assert.equal(config.database.port, 5432);
  assert.equal(config.database.password, '  significant spaces  ');
  assert.equal(config.database.max, 5);
  assert.equal(config.jsonLimitBytes, 65536);
  assert.equal(config.trustProxyHops, 0);
  assert.equal(loadConfig({ ...valid, HTTP_TRUST_PROXY_HOPS: '1' }).trustProxyHops, 1);
  assert(Object.isFrozen(config));
  assert(Object.isFrozen(config.database));
});
test('некорректные настройки завершаются с именами полей без вывода значений конфигурации', async (context) => {
  const cases = [
    ['PORT', '0'],
    ['PORT', '3000junk'],
    ['PORT', '65536'],
    ['PORT', '2e3'],
    ['PGPORT', '-1'],
    ['PGPOOL_MAX', '0'],
    ['PGPOOL_MAX', '51'],
    ['PG_CONNECTION_TIMEOUT_MS', '0'],
    ['HTTP_JSON_LIMIT_BYTES', '1048577'],
    ['HTTP_TRUST_PROXY_HOPS', '-1'],
    ['HTTP_TRUST_PROXY_HOPS', '2'],
    ['PGHOST', ''],
    ['PGUSER', ' '],
    ['PGDATABASE', ''],
    ['PGPASSWORD', ''],
    ['NODE_ENV', 'unknown'],
    ['UPLOAD_DIR', 'relative/uploads'],
    ['AUTH_JWT_SECRET', 'short'],
    ['AUTH_JWT_SECRET', '0'.repeat(64)],
    ['AUTH_COOKIE_SECURE', 'yes'],
    ['AUTH_ACCESS_TTL_SECONDS', '0'],
    ['AUTH_SESSION_TTL_DAYS', '91'],
  ];

  for (const [field, value] of cases) {
    await context.test(`${field}: ${JSON.stringify(value)}`, () => {
      assert.throws(
        () => loadConfig({ ...valid, [field]: value }),
        (error) => {
          assert(error instanceof ConfigurationError);
          assert(error.fields.includes(field));
          assert(!error.message.includes(valid.PGPASSWORD));

          return true;
        },
      );
    });
  }
});
test('пул pg инициализируется лениво, использует таймауты и скрывает детали ошибок простаивающих соединений', async () => {
  const logs = [];
  const config = loadConfig(valid);
  const pool = createDatabasePool(config.database, { error: (message) => logs.push(message) });

  assert.equal(pool.totalCount, 0);
  assert.equal(pool.options.connectionTimeoutMillis, 2000);
  assert.equal(pool.options.query_timeout, 2000);
  assert.equal(pool.options.statement_timeout, 2000);
  pool.emit('error', new Error('private credentials must stay private'));
  assert.equal(logs.length, 1);
  assert(!logs[0].includes('credentials'));
  await pool.end();
});
test('некорректный запуск завершается до прослушивания порта и не печатает учетные данные', async () => {
  const execute = promisify(execFile);
  const secret = 'startup-secret-must-not-appear';

  await assert.rejects(
    execute(process.execPath, [fileURLToPath(new URL('../../src/server.js', import.meta.url))], {
      env: {
        ...process.env,
        AUTH_JWT_SECRET: '0123456789abcdef'.repeat(4),
        PORT: 'invalid-port',
        PGPASSWORD: secret,
      },
      timeout: 5000,
    }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Invalid environment variables: PORT/);
      assert(!error.stderr.includes(secret));
      assert(!error.stdout.includes('listening'));

      return true;
    },
  );
});
