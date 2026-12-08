import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { marketplace, future } from '../helpers/marketplace.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error('Используйте временную базу данных тестовой инфраструктуры');
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
const pool = createDatabasePool(config.database);

after(() => pool.end());

const result = { comment: 'Готовая версия', links: ['https://example.org/result'] };

async function setup(context, options) {
  const app = await marketplace(context, pool, config, options);
  const customer = await app.register();
  const freelancer = await app.register();

  return {
    ...app,
    customer,
    freelancer,
    cancel: (order, actor = customer, body = { reason: 'Изменились приоритеты' }) =>
      app.api(actor, `/orders/${order.id}/cancel`, 'POST', body),

    submit: (order) => app.api(freelancer, `/orders/${order.id}/submissions`, 'POST', result),

    get: async (order) => (await app.api(customer, `/orders/${order.id}`)).body.order,
  };
}

test('любой участник может отменить активный заказ из любого источника с сохранением истории и переоткрытием проекта', async (context) => {
  const app = await setup(context);

  for (const state of ['IN_PROGRESS', 'SUBMITTED', 'REVISION_REQUESTED']) {
    for (const actor of [app.customer, app.freelancer]) {
      const order = await app.order(app.customer, app.freelancer, {
        type: actor === app.customer ? 'proposal' : 'invitation',
      });
      let submitted;

      if (state !== 'IN_PROGRESS') {
        submitted = await app.submit(order);
        assert.equal(submitted.response.status, 201);

        if (state === 'REVISION_REQUESTED') {
          assert.equal(
            (
              await app.api(
                app.customer,
                `/orders/${order.id}/submissions/${submitted.body.submissionId}/revision`,
                'POST',
                { comment: 'Нужны исправления' },
              )
            ).response.status,
            200,
          );
        }
      }

      if (state !== 'SUBMITTED') {
        assert.equal(
          (
            await app.api(app.freelancer, `/orders/${order.id}/deadline-requests`, 'POST', {
              proposedDeadlineAt: future(40),
              reason: 'Нужно время',
            })
          ).response.status,
          201,
        );
      }

      assert.equal((await app.cancel(order, actor)).response.status, 200);

      const cancelled = await app.get(order);

      assert.equal(cancelled.status, 'CANCELLED');
      assert.equal(cancelled.project.status, 'OPEN');
      assert.equal(cancelled.cancelledBy, actor.id);
      assert.equal(cancelled.cancellationReason, 'Изменились приоритеты');
      assert.equal(cancelled.permissions.cancel, false);
      assert.equal((await app.api(null, `/projects/${order.project.id}`)).response.status, 200);
      assert(
        (await app.api(app.customer, '/me/orders?scope=history')).body.items.some(
          (row) => row.id === order.id,
        ),
      );

      const versions = (await app.api(app.customer, `/orders/${order.id}/submissions`)).body.items;

      if (submitted) {
        assert.equal(
          versions[0].status,
          state === 'SUBMITTED' ? 'CANCELLED' : 'REVISION_REQUESTED',
        );
      }

      const requests = (await app.api(app.customer, `/orders/${order.id}/deadline-requests`)).body
        .items;

      assert(requests.every((row) => row.status === 'EXPIRED'));

      if (state !== 'SUBMITTED') {
        assert.equal(requests[0].decisionReason, 'ORDER_CANCELLED');
      }

      assert.equal((await app.cancel(order)).response.status, 409);
      assert.equal((await app.submit(order)).response.status, 409);
      assert.equal(
        (await app.api(app.customer, `/orders/${order.id}`, 'DELETE')).response.status,
        404,
      );

      const notification = (
        await pool.query(
          "SELECT recipient_id FROM workify.notifications WHERE order_id=$1 AND event_type='ORDER_CANCELLED'",
          [order.id],
        )
      ).rows;

      assert.deepEqual(
        notification.map((row) => row.recipient_id),
        [actor === app.customer ? app.freelancer.id : app.customer.id],
      );
    }
  }
});
test('отмена перепроверяет участие CLIENT, отклоняет неверные команды и позволяет действие незаблокированной стороне', async (context) => {
  const app = await setup(context);
  const order = await app.order(app.customer, app.freelancer);
  const other = await app.register();

  assert.equal((await app.cancel(order, null)).response.status, 401);
  assert.equal((await app.cancel(order, other)).response.status, 404);
  for (const body of [{}, { reason: '' }, { reason: 'x', cancelledBy: other.id }]) {
    assert.equal((await app.cancel(order, app.customer, body)).response.status, 422);
  }
  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [app.freelancer.id]);
  assert.equal((await app.cancel(order, app.freelancer)).response.status, 403);
  await pool.query(
    "UPDATE workify.users SET role='CLIENT',status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.freelancer.id, app.customer.id],
  );
  assert.equal((await app.cancel(order, app.freelancer)).response.status, 403);
  assert.equal((await app.get(order)).status, 'IN_PROGRESS');
  assert.equal((await app.cancel(order)).response.status, 200);
});
test('гонка приемки с отменой и двойная отмена дают один согласованный итог и одно завершающее событие', async (context) => {
  const app = await setup(context);

  for (let i = 0; i < 3; i++) {
    const order = await app.order(app.customer, app.freelancer);
    const submitted = await app.submit(order);

    const outcomes = await Promise.all([
      app.api(
        app.customer,
        `/orders/${order.id}/submissions/${submitted.body.submissionId}/accept`,
        'POST',
        {},
      ),
      app.cancel(order, app.freelancer),
    ]);

    assert.deepEqual(outcomes.map((row) => row.response.status).sort(), [200, 409]);

    const actual = await app.get(order);

    assert.equal(actual.project.status, actual.status === 'COMPLETED' ? 'COMPLETED' : 'OPEN');

    const version = (await app.api(app.customer, `/orders/${order.id}/submissions`)).body.items[0];

    assert.equal(version.status, actual.status === 'COMPLETED' ? 'ACCEPTED' : 'CANCELLED');
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM workify.order_events WHERE order_id=$1 AND event_type IN ('ORDER_COMPLETED','ORDER_CANCELLED')",
          [order.id],
        )
      ).rows[0].count,
      '1',
    );
  }

  const order = await app.order(app.customer, app.freelancer);
  const outcomes = await Promise.all([app.cancel(order), app.cancel(order, app.freelancer)]);

  assert.deepEqual(outcomes.map((row) => row.response.status).sort(), [200, 409]);
});
test('переоткрытый проект получает новый заказ без раскрытия старых результатов и без перезаписи прежнего соглашения', async (context) => {
  const app = await setup(context);
  const other = await app.register();
  const order = await app.order(app.customer, app.freelancer);
  const form = new FormData();

  form.append(
    'file',
    new Blob(['Исторический результат'], { type: 'text/plain' }),
    'Результат.txt',
  );

  const file = (
    await app.request('/api/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${app.freelancer.token}` },
      body: form,
    })
  ).body.file;

  assert.equal(
    (
      await app.api(app.freelancer, `/orders/${order.id}/submissions`, 'POST', {
        comment: 'Первая версия',
        fileIds: [file.id],
      })
    ).response.status,
    201,
  );
  assert.equal((await app.cancel(order)).response.status, 200);
  assert.equal(
    (
      await app.api(app.customer, `/projects/${order.project.id}`, 'PATCH', {
        title: 'Новые условия',
        description: 'Другое задание',
        fileIds: [],
      })
    ).response.status,
    200,
  );

  const next = await app.order(app.customer, other, { type: 'invitation', project: order.project });

  assert.notEqual(next.id, order.id);
  assert.equal((await app.api(app.freelancer, `/orders/${next.id}`)).response.status, 404);
  assert.equal((await app.api(other, `/orders/${order.id}`)).response.status, 404);
  assert.equal((await app.api(other, `/orders/${order.id}/events`)).response.status, 404);
  assert.equal((await app.api(other, `/files/${file.id}`)).response.status, 404);
  assert.equal((await app.api(app.customer, `/files/${file.id}`)).response.status, 200);

  const previous = await app.get(order);

  assert.equal(previous.title, order.title);
  assert.equal(previous.description, order.description);
  assert.equal(previous.files[0].id, order.files[0].id);
  assert.equal((await app.get(next)).title, 'Новые условия');
  assert.equal(
    (
      await pool.query(
        "SELECT count(*) FROM workify.orders WHERE project_id=$1 AND status IN ('IN_PROGRESS','SUBMITTED','REVISION_REQUESTED')",
        [order.project.id],
      )
    ).rows[0].count,
    '1',
  );
});
test('поздний сбой события отмены откатывает переоткрытие проекта, закрытие версий, аудит и уведомления', async (context) => {
  let fail = false;
  const app = await setup(context, { failWorkEvent: (type) => fail && type === 'ORDER_CANCELLED' });

  for (const submitted of [false, true]) {
    const order = await app.order(app.customer, app.freelancer);

    if (submitted) {
      await app.submit(order);
    } else {
      await app.api(app.freelancer, `/orders/${order.id}/deadline-requests`, 'POST', {
        proposedDeadlineAt: future(40),
        reason: 'Дополнительный день',
      });
    }

    const before = (await app.api(app.customer, `/orders/${order.id}/events`)).body.total;

    fail = true;
    assert.equal((await app.cancel(order)).response.status, 500);

    const actual = await app.get(order);

    assert.equal(actual.status, submitted ? 'SUBMITTED' : 'IN_PROGRESS');
    assert.equal(actual.project.status, 'IN_PROGRESS');
    assert.equal(actual.cancelledAt, null);
    assert.equal((await app.api(app.customer, `/orders/${order.id}/events`)).body.total, before);

    if (submitted) {
      assert.equal(
        (await app.api(app.customer, `/orders/${order.id}/submissions`)).body.items[0].status,
        'SUBMITTED',
      );
    } else {
      assert.equal(
        (await app.api(app.customer, `/orders/${order.id}/deadline-requests`)).body.items[0].status,
        'PENDING',
      );
    }

    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM workify.audit_logs WHERE entity_id=$1 AND action='ORDER_CANCELLED'",
          [order.id],
        )
      ).rows[0].count,
      '0',
    );
    fail = false;
    assert.equal((await app.cancel(order)).response.status, 200);
  }
});
test('история событий приватна, неизменна, постранична и полно отражает версии, сроки и итоговые решения', async (context) => {
  const app = await setup(context);
  const order = await app.order(app.customer, app.freelancer);
  const other = await app.register();

  const request = await app.api(app.freelancer, `/orders/${order.id}/deadline-requests`, 'POST', {
    proposedDeadlineAt: future(40),
    reason: 'Изменение срока',
  });

  await app.api(
    app.customer,
    `/orders/${order.id}/deadline-requests/${request.body.requestId}/approve`,
    'POST',
    {},
  );

  const submitted = await app.submit(order);

  await app.api(
    app.customer,
    `/orders/${order.id}/submissions/${submitted.body.submissionId}/revision`,
    'POST',
    { comment: 'Исправить' },
  );

  const second = await app.submit(order);

  assert.equal(
    (
      await app.api(
        app.customer,
        `/orders/${order.id}/submissions/${second.body.submissionId}/accept`,
        'POST',
        {},
      )
    ).response.status,
    200,
  );

  const response = await app.api(app.customer, `/orders/${order.id}/events`);
  const history = response.body;

  assert.match(response.response.headers.get('cache-control'), /no-store/);
  assert.equal(history.total, 7);
  assert.equal(history.items[0].type, 'ORDER_COMPLETED');
  assert.equal(history.items[0].metadata.version, 2);
  assert(history.items.some((row) => row.actor?.participantMode === 'freelancer'));
  assert(
    history.items.every((row) =>
      Object.keys(row.metadata).every((key) =>
        ['version', 'reason', 'previousDeadlineAt', 'proposedDeadlineAt'].includes(key),
      ),
    ),
  );
  assert(!JSON.stringify(history).includes('email'));

  const paged = (await app.api(app.freelancer, `/orders/${order.id}/events?pageSize=2&page=2`))
    .body;

  assert.equal(paged.total, 7);
  assert.deepEqual(
    paged.items.map((row) => row.id),
    history.items.slice(2, 4).map((row) => row.id),
  );
  assert.equal((await app.api(app.customer, `/orders/${order.id}/events?page=99`)).body.total, 7);
  assert.equal((await app.api(null, `/orders/${order.id}/events`)).response.status, 401);
  assert.equal((await app.api(other, `/orders/${order.id}/events`)).response.status, 404);
  assert.equal(
    (await app.api(app.customer, `/orders/${order.id}/events?actorId=${other.id}`)).response.status,
    422,
  );
  await assert.rejects(
    pool.query('DELETE FROM workify.order_events WHERE id=$1', [history.items[0].id]),
  );
  assert.equal((await app.api(null, `/projects/${order.project.id}`)).response.status, 404);
});

test('отмена заказа при заблокированном заказчике не переоткрывает проект в каталог, а приглашение проверяет срок ответа', async (context) => {
  const app = await setup(context);
  const admin = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [admin.id]);

  const draftProject = await app.project(app.customer);

  assert.equal(
    (
      await app.invite(app.customer, draftProject, app.freelancer, {
        offeredDeadlineAt: future(5),
        expiresAt: future(10),
      })
    ).response.status,
    422,
  );

  const proposal = await app.proposal(app.freelancer, draftProject);
  const invitation = await app.invitation(app.customer, draftProject, app.freelancer, {
    offeredDeadlineAt: future(10),
    expiresAt: future(5),
  });
  const race = await Promise.all([
    app.api(app.customer, `/proposals/${proposal.id}/accept`, 'POST', {}),
    app.act(app.freelancer, invitation, 'accept'),
  ]);

  assert.deepEqual(race.map((r) => r.response.status).sort(), [200, 409]);

  const orderId = (
    await pool.query('SELECT id FROM workify.orders WHERE project_id=$1', [draftProject.id])
  ).rows[0].id;

  assert.equal(
    (await app.api(app.freelancer, `/orders/${orderId}/submissions`, 'POST', result)).response
      .status,
    201,
  );
  assert.equal(
    (
      await app.api(admin, `/admin/users/${app.customer.id}/block`, 'POST', {
        type: 'PERMANENT_BLOCK',
        reason: 'Нарушение правил',
        expiresAt: null,
      })
    ).response.status,
    200,
  );

  const cancelled = await app.cancel({ id: orderId }, app.freelancer, {
    reason: 'Заказчик заблокирован',
  });

  assert.equal(cancelled.response.status, 200);

  const detail = await app.api(app.freelancer, `/orders/${orderId}`);

  assert.equal(detail.response.status, 200);
  assert.equal(detail.body.order.status, 'CANCELLED');
  assert.equal(detail.body.order.project.status, 'CANCELLED');
  assert.equal(detail.body.order.customer.isPublic, false);
  assert.equal((await app.api(null, `/projects/${draftProject.id}`)).response.status, 404);

  assert.equal(
    (
      await app.api(admin, `/admin/users/${app.customer.id}/unblock`, 'POST', {
        reason: 'Разбан для проверки проекта',
      })
    ).response.status,
    200,
  );
  assert.equal((await app.api(null, `/projects/${draftProject.id}`)).response.status, 404);
});
