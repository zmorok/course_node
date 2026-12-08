import test from 'node:test';
import assert from 'node:assert/strict';
import { withTransaction } from '../helpers/pg-transaction.js';

function fakePool({ failAt, failure = new Error('database failure') } = {}) {
  const calls = [];
  const releases = [];

  const client = {
    async query(sql) {
      calls.push(sql);

      if (sql === failAt) {
        throw failure;
      }
    },

    release(error) {
      releases.push(error);
    },
  };

  return {
    pool: {
      async connect() {
        return client;
      },
    },
    client,
    calls,
    releases,
    failure,
  };
}

test('транзакция возвращает результат операции и освобождает соединение ровно один раз', async () => {
  const fixture = fakePool();

  const result = await withTransaction(fixture.pool, async (client) => {
    assert.equal(client, fixture.client);
    await client.query('WRITE');

    return 42;
  });

  assert.equal(result, 42);
  assert.deepEqual(fixture.calls, ['BEGIN', 'WRITE', 'COMMIT']);
  assert.deepEqual(fixture.releases, [undefined]);
});
test('ошибки операции и commit выполняют откат до освобождения соединения', async () => {
  for (const phase of ['operation', 'COMMIT']) {
    const fixture = fakePool({ failAt: phase });
    const failure = fixture.failure;

    await assert.rejects(
      withTransaction(fixture.pool, async () => {
        if (phase === 'operation') {
          throw failure;
        }
      }),
      (error) => error === failure,
    );
    assert.deepEqual(
      fixture.calls,
      phase === 'operation' ? ['BEGIN', 'ROLLBACK'] : ['BEGIN', 'COMMIT', 'ROLLBACK'],
    );
    assert.deepEqual(fixture.releases, [undefined]);
  }
});
test('сбой BEGIN или rollback отбрасывает неисправное соединение, не скрывая исходную ошибку', async () => {
  const begin = fakePool({ failAt: 'BEGIN' });

  await assert.rejects(
    withTransaction(begin.pool, () => assert.fail('Операция транзакции не должна запускаться')),
    (error) => error === begin.failure,
  );
  assert.deepEqual(begin.calls, ['BEGIN']);
  assert.deepEqual(begin.releases, [begin.failure]);

  const rollback = fakePool({ failAt: 'ROLLBACK' });
  const original = new Error('original operation error');

  await assert.rejects(
    withTransaction(rollback.pool, () => {
      throw original;
    }),
    (error) => error === original,
  );
  assert.deepEqual(rollback.releases, [rollback.failure]);
});
test('сбой подключения не запускает операцию и не освобождает несуществующее соединение', async () => {
  const failure = new Error('connect failed');

  await assert.rejects(
    withTransaction(
      {
        connect: async () => {
          throw failure;
        },
      },
      () => assert.fail(),
    ),
    (error) => error === failure,
  );
});
