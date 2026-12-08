import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { marketplace, future } from '../helpers/marketplace.js';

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
  const other = await app.register();

  return { ...app, a, b, other };
}

const list = (app, actor, query = '') => app.api(actor, `/me/notifications${query}`);

test('API уведомлений о сроке различает одобрение, отклонение и автозакрытие без раскрытия метаданных', async (context) => {
  const app = await setup(context);
  const order = await app.order(app.a, app.b);

  for (const [decision, days] of [
    ['reject', 40],
    ['approve', 41],
  ]) {
    const request = await app.api(app.b, `/orders/${order.id}/deadline-requests`, 'POST', {
      proposedDeadlineAt: future(days),
      reason: 'Изменить срок',
    });

    assert.equal(request.response.status, 201);

    const result = await app.api(
      app.a,
      `/orders/${order.id}/deadline-requests/${request.body.requestId}/${decision}`,
      'POST',
      { reason: 'Решение заказчика' },
    );

    assert.equal(result.response.status, 200);
  }
  await app.api(app.b, `/orders/${order.id}/deadline-requests`, 'POST', {
    proposedDeadlineAt: future(42),
    reason: 'Ещё один запрос',
  });

  const submission = await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
    comment: 'Результат',
    links: ['https://example.org/result'],
  });

  assert.equal(submission.response.status, 201);

  const decisions = (await list(app, app.b, '?pageSize=24')).body.items.filter(
    (item) => item.type === 'DEADLINE_DECIDED',
  );

  assert.deepEqual(decisions.map((item) => item.outcome).sort(), [
    'DEADLINE_APPROVED',
    'DEADLINE_EXPIRED',
    'DEADLINE_REJECTED',
  ]);
  assert(
    decisions.every(
      (item) => item.href === `/orders/${order.id}` && !Object.hasOwn(item, 'metadata'),
    ),
  );
});
test('уведомления приватны, стабильно постраничны, содержат счетчик непрочитанных и идемпотентные команды прочтения', async (context) => {
  const app = await setup(context);

  for (let i = 0; i < 3; i++) {
    await app.proposal(app.b, await app.project(app.a));
  }

  const all = await list(app, app.a);

  assert.equal(all.response.status, 200);
  assert.match(all.response.headers.get('cache-control'), /no-store/);
  assert.equal(all.body.total, 3);
  assert.equal(all.body.unreadCount, 3);

  const ids = [];

  for (let page = 1; page <= 3; page++) {
    ids.push((await list(app, app.a, `?pageSize=1&page=${page}`)).body.items[0].id);
  }

  assert.deepEqual(
    ids,
    all.body.items.map((row) => row.id),
  );
  assert.equal((await list(app, app.a, '?page=99')).body.total, 3);
  assert.equal((await list(app, app.other)).body.total, 0);

  const item = all.body.items[0];

  assert(item.href.startsWith('/projects/'));
  assert(!JSON.stringify(item).includes('recipient_id'));
  assert.equal(
    (await app.api(app.other, `/me/notifications/${item.id}/read`, 'POST', {})).response.status,
    404,
  );
  assert.equal(
    (await app.api(app.a, `/me/notifications/${randomUUID()}/read`, 'POST', {})).response.status,
    404,
  );

  const first = await app.api(app.a, `/me/notifications/${item.id}/read`, 'POST', {});
  const again = await app.api(app.a, `/me/notifications/${item.id}/read`, 'POST', {});

  assert.equal(first.body.readAt, again.body.readAt);
  assert.equal((await list(app, app.a, '?read=read')).body.total, 1);
  assert.equal((await list(app, app.a, '?read=unread')).body.total, 2);
  assert.equal((await app.api(app.a, '/me/notifications/unread')).body.unreadCount, 2);
  assert.equal((await app.api(app.a, '/me/notifications/read-all', 'POST', {})).body.updated, 2);
  assert.equal((await app.api(app.a, '/me/notifications/read-all', 'POST', {})).body.updated, 0);
  assert.equal((await list(app, app.a, '?read=unread')).body.total, 0);
  await app.proposal(app.b, await app.project(app.a));
  assert.equal((await app.api(app.a, '/me/notifications/unread')).body.unreadCount, 1);
});
test('уведомления отклоняют гостей, заблокированные сессии, подмену владельца, неверные фильтры и cross-site запросы', async (context) => {
  const app = await setup(context);
  const project = await app.project(app.a);

  await app.proposal(app.b, project);

  const item = (await list(app, app.a)).body.items[0];

  for (const path of ['/me/notifications', '/me/notifications/unread']) {
    assert.equal((await app.api(null, path)).response.status, 401);
  }
  for (const query of [
    '?recipientId=' + app.b.id,
    '?read=invalid',
    '?page=0',
    '?pageSize=25',
    '?read=read&read=unread',
  ]) {
    assert.equal((await list(app, app.a, query)).response.status, 422);
  }
  assert.equal(
    (await app.api(app.a, `/me/notifications/${item.id}/read`, 'POST', { recipientId: app.b.id }))
      .response.status,
    422,
  );
  assert.equal(
    (await app.api(app.a, '/me/notifications/no-id/read', 'POST', {})).response.status,
    422,
  );
  assert.equal(
    (
      await app.request('/api/me/notifications/read-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${app.a.token}`, 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).response.status,
    403,
  );
  await pool.query(
    "UPDATE workify.users SET status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.a.id, app.b.id],
  );
  assert.equal((await list(app, app.a)).response.status, 403);
  assert.equal(
    (await app.api(app.a, '/me/notifications/read-all', 'POST', {})).response.status,
    403,
  );
});
test('бизнес-цикл доставляет все обязательные уведомления с валидными ссылками и отдельной историей предупреждений', async (context) => {
  const app = await setup(context);
  const admin = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [admin.id]);
  assert.equal((await list(app, admin)).body.total, 0);

  const order = await app.order(app.a, app.b);

  const request = (
    await app.api(app.b, `/orders/${order.id}/deadline-requests`, 'POST', {
      proposedDeadlineAt: future(40),
      reason: 'Проверка срока',
    })
  ).body;

  await app.api(
    app.a,
    `/orders/${order.id}/deadline-requests/${request.requestId}/approve`,
    'POST',
    {},
  );

  let version = (
    await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
      comment: 'Версия',
      links: ['https://example.org/one'],
    })
  ).body;

  await app.api(app.a, `/orders/${order.id}/submissions/${version.submissionId}/revision`, 'POST', {
    comment: 'Доработать',
  });
  version = (
    await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
      comment: 'Исправлено',
      links: ['https://example.org/two'],
    })
  ).body;
  await app.api(
    app.a,
    `/orders/${order.id}/submissions/${version.submissionId}/accept`,
    'POST',
    {},
  );

  const complaint = (
    await app.api(app.a, `/orders/${order.id}/complaints`, 'POST', {
      reason: 'Нарушение условий',
      description: 'Проверить',
    })
  ).body.complaint;

  await app.api(admin, `/admin/complaints/${complaint.id}/claim`, 'POST', {});
  await app.api(admin, `/admin/complaints/${complaint.id}/resolve`, 'POST', {
    resolutionNote: 'Проверено',
    actions: [{ targetId: app.b.id, type: 'WARNING', reason: 'Соблюдать условия' }],
  });

  const second = await app.order(app.a, app.b, { type: 'invitation' });

  await app.api(app.a, `/orders/${second.id}/cancel`, 'POST', { reason: 'Новый план' });

  const events = [
    ...(await list(app, app.a, '?pageSize=24')).body.items,
    ...(await list(app, app.b, '?pageSize=24')).body.items,
  ];

  for (const type of [
    'PROPOSAL_CREATED',
    'PROPOSAL_STATUS_CHANGED',
    'INVITATION_CREATED',
    'INVITATION_STATUS_CHANGED',
    'ORDER_CREATED',
    'DEADLINE_REQUESTED',
    'DEADLINE_DECIDED',
    'SUBMISSION_CREATED',
    'REVISION_REQUESTED',
    'ORDER_COMPLETED',
    'ORDER_CANCELLED',
    'COMPLAINT_RESOLVED',
  ]) {
    assert(
      events.some((row) => row.type === type),
      type,
    );
  }

  const resolution = events.find((row) => row.type === 'COMPLAINT_RESOLVED');

  assert.equal(resolution.href, `/me/complaints/${complaint.id}`);
  assert.equal(events.find((row) => row.type === 'MODERATION_ACTION').href, '/me/warnings');
  assert.equal((await app.api(app.b, '/me/warnings')).body.total, 1);
  assert(!events.some((row) => JSON.stringify(row).includes('Соблюдать условия')));
  assert.equal((await list(app, app.other)).body.total, 0);
});
test('изменение проекта закрывает ожидающие источники и уведомляет получателей однократно; сбой ничего не доставляет', async (context) => {
  const app = await setup(context);
  const project = await app.project(app.a);

  await app.proposal(app.b, project);
  await app.invitation(app.a, project, app.other);
  assert.equal(
    (await app.api(app.a, `/projects/${project.id}`, 'PATCH', { budget: '4000.00' })).response
      .status,
    200,
  );
  assert.equal(
    (await list(app, app.b)).body.items.filter((row) => row.type === 'PROPOSAL_STATUS_CHANGED')
      .length,
    1,
  );
  assert.equal(
    (await list(app, app.other)).body.items.filter(
      (row) => row.type === 'INVITATION_STATUS_CHANGED',
    ).length,
    1,
  );
  await app.api(app.a, `/projects/${project.id}`, 'PATCH', { budget: '4000.00' });
  assert.equal((await list(app, app.b)).body.total, 1);

  const failed = await setup(context, { failEvent: () => true });
  const p = await failed.project(failed.a);
  const proposal = await failed.proposal(failed.b, p);
  const before = (await list(failed, failed.b)).body.total;

  assert.equal(
    (await failed.api(failed.a, `/proposals/${proposal.id}/accept`, 'POST', {})).response.status,
    500,
  );
  assert.equal((await list(failed, failed.b)).body.total, before);
  assert.equal(
    (await list(failed, failed.a)).body.items.filter((row) => row.type === 'ORDER_CREATED').length,
    0,
  );
});
