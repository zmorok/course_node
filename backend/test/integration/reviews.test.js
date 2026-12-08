import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { marketplace } from '../helpers/marketplace.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error('Используйте временную базу данных тестовой инфраструктуры');
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
const pool = createDatabasePool(config.database);

after(() => pool.end());

async function setup(context, options) {
  const app = await marketplace(context, pool, config, options);
  const a = await app.register();
  const b = await app.register();

  return {
    ...app,
    a,
    b,
    async terminal(
      customer = a,
      freelancer = b,
      { status = 'CANCELLED', type = 'proposal', project } = {},
    ) {
      const order = await app.order(customer, freelancer, { type, project });

      if (status === 'CANCELLED') {
        assert.equal(
          (
            await app.api(customer, `/orders/${order.id}/cancel`, 'POST', {
              reason: 'Тестовая отмена',
            })
          ).response.status,
          200,
        );
      } else {
        const submission = await app.api(freelancer, `/orders/${order.id}/submissions`, 'POST', {
          comment: 'Готово',
          links: ['https://example.org/result'],
        });

        assert.equal(submission.response.status, 201);
        assert.equal(
          (
            await app.api(
              customer,
              `/orders/${order.id}/submissions/${submission.body.submissionId}/accept`,
              'POST',
              {},
            )
          ).response.status,
          200,
        );
      }

      return order;
    },

    review: (actor, order, rating = 5, text = 'Хорошая совместная работа') =>
      app.api(actor, `/orders/${order.id}/reviews`, 'POST', { rating, text }),
  };
}

test('обе стороны оставляют отзывы по завершенным и отмененным заказам с серверным получателем и пересчетом рейтингов по ролям', async (context) => {
  const app = await setup(context);

  for (const status of ['COMPLETED', 'CANCELLED']) {
    for (const type of ['proposal', 'invitation']) {
      const order = await app.terminal(app.a, app.b, { status, type });
      const first = await app.review(app.a, order, 5);
      const second = await app.review(app.b, order, 4);

      assert.equal(first.response.status, 201);
      assert.equal(second.response.status, 201);
      assert.equal(first.body.review.recipient.id, app.b.id);
      assert.equal(second.body.review.recipient.id, app.a.id);
      assert.equal(first.body.review.recipientMode, 'freelancer');
      assert.equal(second.body.review.recipientMode, 'customer');

      const privateRows = (await app.api(app.a, `/orders/${order.id}/reviews`)).body;

      assert.equal(privateRows.items.length, 2);
      assert.equal(privateRows.canReview, false);
      assert.equal(privateRows.ownReview.id, first.body.review.id);
      assert.equal((await app.review(app.a, order)).response.status, 409);
    }
  }

  const b = (await app.api(null, `/users/${app.b.id}`)).body.profile;
  const a = (await app.api(null, `/users/${app.a.id}`)).body.profile;

  assert.equal(b.freelancerRating, '5.00');
  assert.equal(b.freelancerReviewCount, 4);
  assert.equal(b.customerRating, null);
  assert.equal(a.customerRating, '4.00');
  assert.equal(a.customerReviewCount, 4);
});
test('активные заказы, гости, посторонние, админы, заблокированные сессии и подмена получателя не могут создать отзыв', async (context) => {
  const app = await setup(context);
  const order = await app.order(app.a, app.b);
  const other = await app.register();

  assert.equal((await app.review(null, order)).response.status, 401);
  assert.equal((await app.review(other, order)).response.status, 404);
  assert.equal((await app.review(app.a, order)).response.status, 409);
  assert.equal((await app.api(app.a, `/orders/${order.id}/reviews`)).body.canReview, false);

  const submitted = await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
    comment: 'x',
    links: ['https://example.org'],
  });

  assert.equal((await app.review(app.a, order)).response.status, 409);
  await app.api(
    app.a,
    `/orders/${order.id}/submissions/${submitted.body.submissionId}/revision`,
    'POST',
    { comment: 'Доработать' },
  );
  assert.equal((await app.review(app.a, order)).response.status, 409);
  await app.api(app.a, `/orders/${order.id}/cancel`, 'POST', { reason: 'Отмена' });
  for (const key of [
    'recipientId',
    'targetUserId',
    'authorId',
    'customerId',
    'freelancerId',
    'orderId',
    'mode',
  ]) {
    assert.equal(
      (
        await app.api(app.a, `/orders/${order.id}/reviews`, 'POST', {
          rating: 5,
          text: 'x',
          [key]: app.a.id,
        })
      ).response.status,
      422,
    );
  }
  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [app.a.id]);
  assert.equal((await app.review(app.a, order)).response.status, 403);
  await pool.query(
    "UPDATE workify.users SET role='CLIENT',status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.a.id, app.b.id],
  );
  assert.equal((await app.review(app.a, order)).response.status, 403);
  await pool.query(
    "UPDATE workify.users SET blocked_at=now()-interval '2 days',blocked_until=now()-interval '1 day' WHERE id=$1",
    [app.a.id],
  );
  assert.equal((await app.review(app.a, order)).response.status, 201);
});
test('конкурентное создание отзыва одним автором имеет одного победителя, а встречные отзывы независимы', async (context) => {
  const app = await setup(context);
  const order = await app.terminal();

  const results = await Promise.all([
    app.review(app.a, order, 5),
    app.review(app.a, order, 3),
    app.review(app.b, order, 4),
  ]);

  assert.deepEqual(
    results
      .slice(0, 2)
      .map((row) => row.response.status)
      .sort(),
    [201, 409],
  );
  assert.equal(results[2].response.status, 201);
  assert.equal((await app.api(app.a, `/orders/${order.id}/reviews`)).body.items.length, 2);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*) FROM workify.audit_logs WHERE action='REVIEW_CREATED' AND metadata->>'orderId'=$1",
        [order.id],
      )
    ).rows[0].count,
    '2',
  );
});
test('только автор редактирует и удаляет отзыв с записью снимка в аудит и пересчетом рейтинга', async (context) => {
  const app = await setup(context);
  const order = await app.terminal();
  const created = await app.review(app.a, order);
  const id = created.body.review.id;
  const other = await app.register();

  for (const actor of [app.b, other]) {
    assert.equal(
      (await app.api(actor, `/reviews/${id}`, 'PUT', { rating: 1, text: 'Чужая правка' })).response
        .status,
      404,
    );
    assert.equal((await app.api(actor, `/reviews/${id}`, 'DELETE')).response.status, 404);
  }

  const updated = await app.api(app.a, `/reviews/${id}`, 'PUT', {
    rating: 3,
    text: 'Уточнённый отзыв',
  });

  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.review.id, id);
  assert.equal(updated.body.review.createdAt, created.body.review.createdAt);
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, '3.00');

  const removed = await app.api(app.a, `/reviews/${id}`, 'DELETE');

  assert.equal(removed.response.status, 200);
  assert.equal(removed.body.deleted, true);
  assert.equal(removed.body.id, id);
  assert.equal((await app.api(app.a, `/reviews/${id}`, 'DELETE')).response.status, 404);
  assert.equal(
    (await app.api(app.a, `/reviews/${id}`, 'PUT', { rating: 4, text: 'После удаления' })).response
      .status,
    404,
  );
  assert.equal((await app.api(app.a, `/reviews/${id}/restore`, 'POST', {})).response.status, 404);
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 0);
  assert.equal((await app.api(app.b, `/orders/${order.id}/reviews`)).body.items.length, 0);

  const afterOrder = (await app.api(app.a, `/orders/${order.id}/reviews`)).body;

  assert.equal(afterOrder.ownReview, null);
  assert.equal(afterOrder.canReview, true);
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, null);

  const auditRows = (
    await pool.query(
      "SELECT action, metadata, old_data FROM workify.audit_logs WHERE action='REVIEW_DELETED' AND entity_id=$1",
      [id],
    )
  ).rows;

  assert.equal(auditRows.length, 1);
  assert.equal(auditRows[0].metadata.orderId, order.id);
  assert.equal(auditRows[0].old_data.rating, 3);
  assert.equal(auditRows[0].old_data.text, 'Уточнённый отзыв');
  assert.equal(auditRows[0].old_data.authorId, app.a.id);
  assert.equal(auditRows[0].old_data.recipientId, app.b.id);

  const recreated = await app.review(app.a, order, 4);

  assert.equal(recreated.response.status, 201);
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, '4.00');
});
test('режимы полученных и оставленных отзывов используют участие клиента, а средний рейтинг совпадает с поиском исполнителей', async (context) => {
  const app = await setup(context);
  const c = await app.register();
  const one = await app.terminal();
  const two = await app.terminal(app.b, app.a, { status: 'COMPLETED', type: 'invitation' });
  const three = await app.terminal(c, app.b);
  const a1 = (await app.review(app.a, one, 5)).body.review;
  const b1 = (await app.review(app.b, one, 2)).body.review;
  const a2 = (await app.review(app.a, two, 4)).body.review;
  const b2 = (await app.review(app.b, two, 3)).body.review;

  await app.review(c, three, 3);
  for (const [mode, direction, id] of [
    ['customer', 'written', a1.id],
    ['customer', 'received', b1.id],
    ['freelancer', 'written', a2.id],
    ['freelancer', 'received', b2.id],
  ]) {
    const value = (await app.api(app.a, `/me/reviews?mode=${mode}&direction=${direction}`)).body;

    assert.equal(value.total, 1);
    assert.equal(value.items[0].id, id);
  }

  const publicFr = (await app.api(null, `/users/${app.b.id}/reviews?mode=freelancer`)).body;
  const publicCustomer = (await app.api(null, `/users/${app.b.id}/reviews?mode=customer`)).body;

  assert.equal(publicFr.total, 2);
  assert.equal(publicFr.rating, '4.00');
  assert.equal(publicCustomer.rating, '4.00');
  assert.equal(publicCustomer.total, 1);

  const directory = (await app.api(null, `/freelancers?search=${app.b.user.username}&minRating=4`))
    .body;

  assert.equal(directory.total, 1);
  assert.equal(Number(directory.items[0].freelancerRating), 4);
  assert.equal(
    (await app.api(null, `/freelancers?search=${app.b.user.username}&minRating=4.01`)).body.total,
    0,
  );
});
test('публичные отзывы не раскрывают детали соглашения и скрытые записи и используют стабильную пагинацию', async (context) => {
  const app = await setup(context);
  const orders = [];

  for (let i = 0; i < 3; i++) {
    const order = await app.terminal();

    orders.push(order);
    await app.review(app.a, order, 5 - i);
  }

  const publicRows = await app.api(null, `/users/${app.b.id}/reviews?mode=freelancer`);

  assert.equal(publicRows.response.status, 200);
  assert.match(publicRows.response.headers.get('cache-control'), /no-store/);
  assert.equal(publicRows.body.total, 3);
  assert(!Object.hasOwn(publicRows.body.items[0].order, 'title'));
  for (const key of [
    'email',
    'phone',
    'description',
    'agreedPrice',
    'deadlineAt',
    'storageKey',
    'password_hash',
    'deletedAt',
  ]) {
    assert(!JSON.stringify(publicRows.body).includes(`"${key}"`));
  }

  const seen = [];

  for (let page = 1; page <= 3; page++) {
    const value = (await app.api(null, `/users/${app.b.id}/reviews?pageSize=1&page=${page}`)).body;

    assert.equal(value.total, 3);
    seen.push(value.items[0].id);
  }

  assert.deepEqual(
    seen,
    publicRows.body.items.map((row) => row.id),
  );
  assert.equal(
    (await app.api(null, `/users/${app.b.id}/reviews?pageSize=1&page=10`)).body.total,
    3,
  );
  assert.equal((await app.api(app.a, `/me/reviews?authorId=${app.b.id}`)).response.status, 422);
  assert.equal(
    (await app.api(null, `/users/${app.b.id}/reviews?direction=written`)).response.status,
    422,
  );
  assert.equal((await app.api(null, '/me/reviews')).response.status, 401);
  assert.equal((await app.api(null, `/users/${randomUUID()}/reviews`)).response.status, 404);
});
test('видимость отзывов следует за профилем получателя, а последующая блокировка автора не стирает опубликованные отзывы', async (context) => {
  const app = await setup(context);
  const order = await app.terminal();

  await app.review(app.a, order);
  await pool.query(
    "UPDATE workify.users SET status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.a.id, app.b.id],
  );
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 1);
  await pool.query(
    "UPDATE workify.users SET status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.b.id, app.a.id],
  );
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).response.status, 404);
  await pool.query(
    "UPDATE workify.users SET blocked_at=now()-interval '2 days',blocked_until=now()-interval '1 day' WHERE id=$1",
    [app.b.id],
  );
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 1);
  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [app.b.id]);
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).response.status, 404);
  assert.equal((await app.api(app.b, '/me/reviews')).response.status, 403);
});
test('новое назначение по проекту не меняет адресата и контекст старых отзывов', async (context) => {
  const app = await setup(context);
  const order = await app.terminal();
  const c = await app.register();

  await app.api(app.a, `/projects/${order.project.id}`, 'PATCH', {
    title: 'Новое задание',
    description: 'Новые условия',
    fileIds: [],
  });

  const next = await app.order(app.a, c, { type: 'invitation', project: order.project });
  const review = await app.review(app.a, order);

  assert.equal(review.response.status, 201);
  assert.equal(review.body.review.recipient.id, app.b.id);
  assert.equal(review.body.review.order.title, order.title);
  assert.equal((await app.api(c, `/orders/${order.id}/reviews`)).response.status, 404);
  assert.equal((await app.review(app.a, next)).response.status, 409);
});
test('сбой аудита отзыва откатывает создание, правку и удаление без изменения публичного рейтинга', async (context) => {
  let failure = 'REVIEW_CREATED';
  const app = await setup(context, { failReviewAudit: (action) => action === failure });
  const order = await app.terminal();

  assert.equal((await app.review(app.a, order)).response.status, 500);
  assert.equal((await app.api(app.a, `/orders/${order.id}/reviews`)).body.canReview, true);
  failure = null;

  const id = (await app.review(app.a, order)).body.review.id;

  failure = 'REVIEW_UPDATED';
  assert.equal(
    (await app.api(app.a, `/reviews/${id}`, 'PUT', { rating: 1, text: 'Правка' })).response.status,
    500,
  );
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, '5.00');
  failure = 'REVIEW_DELETED';
  assert.equal((await app.api(app.a, `/reviews/${id}`, 'DELETE')).response.status, 500);
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 1);
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, '5.00');
  failure = null;
  assert.equal((await app.api(app.a, `/reviews/${id}`, 'DELETE')).response.status, 200);
  assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 0);
  assert.equal((await app.api(null, `/users/${app.b.id}`)).body.profile.freelancerRating, null);
});
test('создание отзыва перепроверяет роль внутри транзакции после ожидания лока участника', async (context) => {
  const app = await setup(context);
  const order = await app.terminal();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM workify.users WHERE id=$1 FOR UPDATE', [app.a.id]);

    const command = app.review(app.a, order);
    let waiting = false;

    for (let i = 0; i < 100; i++) {
      waiting = (
        await pool.query(
          'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS waiting',
          [client.processID],
        )
      ).rows[0].waiting;

      if (waiting) {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    assert(waiting);
    await client.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [app.a.id]);
    await client.query('COMMIT');
    assert.equal((await command).response.status, 403);
    assert.equal((await app.api(null, `/users/${app.b.id}/reviews`)).body.total, 0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
