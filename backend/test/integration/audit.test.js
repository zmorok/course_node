import { createPrismaClient } from '../../src/config/prisma.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { createAuditRepository } from '../../src/repositories/audit.repository.js';
import { marketplace, future } from '../helpers/marketplace.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error('Используйте временную базу данных тестовой инфраструктуры');
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
const pool = createDatabasePool(config.database);
const prisma = createPrismaClient(pool);

after(async () => {
  await prisma.$disconnect();
  await pool.end();
});

async function setup(context, options) {
  const app = await marketplace(context, pool, config, options);
  const a = await app.register();
  const b = await app.register();
  const admin = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [admin.id]);

  return { ...app, a, b, admin };
}

const login = (app, actor) =>
  app.api(null, '/auth/login', 'POST', {
    email: actor.user.email,
    password: 'invitation test password',
  });

test('центральный аудит покрывает вход, профиль и жизненный цикл от проекта до модерации без смешения с событиями заказа', async (context) => {
  const app = await setup(context);

  assert.equal((await login(app, app.a)).response.status, 200);
  await app.api(app.a, '/me/profile', 'PATCH', { headline: 'Обновлённый профиль' });

  const order = await app.order(app.a, app.b);

  const request = await app.api(app.b, `/orders/${order.id}/deadline-requests`, 'POST', {
    proposedDeadlineAt: future(40),
    reason: 'Нужно тестирование',
  });

  await app.api(
    app.a,
    `/orders/${order.id}/deadline-requests/${request.body.requestId}/approve`,
    'POST',
    {},
  );

  let version = await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
    comment: 'Первая версия',
    links: ['https://example.org/result'],
  });

  await app.api(
    app.a,
    `/orders/${order.id}/submissions/${version.body.submissionId}/revision`,
    'POST',
    { comment: 'Уточнить' },
  );
  version = await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
    comment: 'Исправлено',
    links: ['https://example.org/result-2'],
  });
  await app.api(
    app.a,
    `/orders/${order.id}/submissions/${version.body.submissionId}/accept`,
    'POST',
    {},
  );

  const complaint = (
    await app.api(app.a, `/orders/${order.id}/complaints`, 'POST', {
      reason: 'Нарушение условий',
      description: 'Проверить историю',
    })
  ).body.complaint;

  await app.api(app.admin, `/admin/complaints/${complaint.id}/claim`, 'POST', {});
  await app.api(app.admin, `/admin/complaints/${complaint.id}/resolve`, 'POST', {
    resolutionNote: 'Проверено',
    actions: [{ targetId: app.b.id, type: 'WARNING', reason: 'Соблюдайте договорённости' }],
  });

  const project = await app.project(app.a);
  const invitation = await app.invitation(app.a, project, app.b);

  await app.act(app.b, invitation, 'decline', { reason: 'Нет времени' });

  const rows = (
    await pool.query(
      'SELECT action,metadata FROM workify.audit_logs WHERE actor_id=ANY($1::uuid[])',
      [[app.a.id, app.b.id, app.admin.id]],
    )
  ).rows;

  const actions = new Set(rows.map((row) => row.action));

  for (const action of [
    'AUTH_REGISTERED',
    'AUTH_LOGIN',
    'PROFILE_UPDATED',
    'PROJECT_CREATED',
    'PROJECT_PUBLISHED',
    'FILE_UPLOADED',
    'PROPOSAL_CREATED',
    'PROPOSAL_STATUS_CHANGED',
    'INVITATION_CREATED',
    'INVITATION_STATUS_CHANGED',
    'ORDER_CREATED',
    'DEADLINE_REQUESTED',
    'DEADLINE_APPROVED',
    'SUBMISSION_CREATED',
    'REVISION_REQUESTED',
    'ORDER_COMPLETED',
    'COMPLAINT_CREATED',
    'COMPLAINT_CLAIMED',
    'COMPLAINT_RESOLVED',
    'MODERATION_ACTION_CREATED',
  ]) {
    assert(actions.has(action), `Отсутствует запись аудита ${action}`);
  }
  assert.equal(
    (
      await pool.query(
        "SELECT count(*) FROM workify.order_events WHERE order_id=$1 AND event_type LIKE 'AUTH_%'",
        [order.id],
      )
    ).rows[0].count,
    '0',
  );
  assert(!JSON.stringify(rows).includes('invitation test password'));
  assert(!JSON.stringify(rows).includes(app.a.token));
});
test('фильтры, поиск, стабильная сортировка, пагинация, снимки и контекст запроса в аудите работают без логирования чтений', async (context) => {
  const app = await setup(context);

  for (let i = 0; i < 3; i++) {
    const response = await app.request('/api/me/profile', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${app.a.token}`,
        'Content-Type': 'application/json',
        'X-Workify-Client': 'browser',
        'X-Request-Id': 'forged',
        'X-Forwarded-For': '198.51.100.99',
      },
      body: JSON.stringify({ headline: `Правка ${i}` }),
    });

    assert.equal(response.response.status, 200);

    const row = (
      await pool.query(
        "SELECT metadata,ip_address FROM workify.audit_logs WHERE actor_id=$1 AND action='PROFILE_UPDATED' ORDER BY created_at DESC,id DESC LIMIT 1",
        [app.a.id],
      )
    ).rows[0];

    assert.equal(row.metadata.requestId, response.response.headers.get('x-request-id'));
    assert.notEqual(row.ip_address, '198.51.100.99');
  }

  const path = `/admin/audit?actorId=${app.a.id}&action=PROFILE_UPDATED&entityType=user&entityId=${app.a.id}`;
  const list = await app.api(app.admin, path);

  assert.equal(list.response.status, 200);
  assert.equal(list.body.total, 3);
  assert.equal(list.body.items[0].oldData.headline, 'Правка 1');
  assert.equal(list.body.items[0].newData.headline, 'Правка 2');

  const seen = [];

  for (let page = 1; page <= 3; page++) {
    seen.push((await app.api(app.admin, `${path}&pageSize=1&page=${page}`)).body.items[0].id);
  }

  assert.deepEqual(
    seen,
    list.body.items.map((row) => row.id),
  );
  assert.equal((await app.api(app.admin, `${path}&pageSize=1&page=99`)).body.total, 3);
  assert.deepEqual(
    (await app.api(app.admin, `${path}&sort=oldest`)).body.items.map((row) => row.id),
    [...seen].reverse(),
  );
  assert.equal(
    (await app.api(app.admin, `/admin/audit?search=${app.a.user.username}&action=PROFILE_UPDATED`))
      .body.total,
    3,
  );
  assert.equal((await app.api(app.admin, '/admin/audit?search=%25_')).body.total, 0);

  const before = (
    await pool.query('SELECT count(*) FROM workify.audit_logs WHERE actor_id=$1', [app.a.id])
  ).rows[0].count;

  await app.api(app.a, '/me/profile');
  await app.api(app.admin, path);
  assert.equal(
    (await pool.query('SELECT count(*) FROM workify.audit_logs WHERE actor_id=$1', [app.a.id]))
      .rows[0].count,
    before,
  );
  assert.match(list.response.headers.get('cache-control'), /no-store/);
});
test('только действующие администраторы читают аудит; ни приложение, ни SQL-команды не изменяют его историю', async (context) => {
  const app = await setup(context);

  assert.equal((await app.api(null, '/admin/audit')).response.status, 401);
  assert.equal((await app.api(app.a, '/admin/audit')).response.status, 403);
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    assert.equal(
      (await app.api(app.admin, '/admin/audit', method, { action: 'FAKE' })).response.status,
      404,
    );
  }
  await pool.query("UPDATE workify.users SET role='CLIENT' WHERE id=$1", [app.admin.id]);
  assert.equal((await app.api(app.admin, '/admin/audit')).response.status, 403);
  await pool.query(
    "UPDATE workify.users SET role='ADMIN',status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.admin.id, app.a.id],
  );
  assert.equal((await app.api(app.admin, '/admin/audit')).response.status, 403);

  const id = (
    await pool.query('SELECT id FROM workify.audit_logs WHERE actor_id=$1 LIMIT 1', [app.a.id])
  ).rows[0].id;

  await assert.rejects(
    pool.query("UPDATE workify.audit_logs SET action='FAKE' WHERE id=$1", [id]),
    { code: '23514' },
  );
  await assert.rejects(pool.query('DELETE FROM workify.audit_logs WHERE id=$1', [id]), {
    code: '23514',
  });
});
test('запись и чтение аудита удаляют вложенные учетные данные, включая старые снимки', async (context) => {
  const app = await setup(context);
  const repo = createAuditRepository(prisma);
  const id = randomUUID();

  await repo.audit(
    app.a.id,
    'TEST_REDACTION',
    'user',
    id,
    { password: 'do-not-store', nested: { refreshToken: 'do-not-store', visible: 'yes' } },
    { oldData: { passwordHash: 'do-not-store' }, newData: { name: 'After' } },
  );

  const stored = (
    await pool.query('SELECT metadata,old_data FROM workify.audit_logs WHERE entity_id=$1', [id])
  ).rows[0];

  assert(!JSON.stringify(stored).includes('do-not-store'));
  await pool.query(
    "INSERT INTO workify.audit_logs(actor_id,action,entity_type,entity_id,metadata,old_data) VALUES($1,'LEGACY_TEST','user',$2,$3::jsonb,$4::jsonb)",
    [
      app.a.id,
      id,
      JSON.stringify({
        authorization: 'legacy-private',
        safe: { apiKey: 'legacy-private', value: 1 },
      }),
      JSON.stringify({ password_hash: 'legacy-private' }),
    ],
  );

  const response = await app.api(app.admin, `/admin/audit?entityId=${id}`);

  assert.equal(response.body.total, 2);
  assert(!JSON.stringify(response.body).includes('legacy-private'));
  assert.equal(
    response.body.items.find((row) => row.action === 'LEGACY_TEST').metadata.safe.value,
    1,
  );
});
test('сбой записи аудита атомарно откатывает регистрацию, вход, изменения профиля и проектов', async (context) => {
  let action = null;

  const app = await setup(context, {
    failAuthAudit: (kind) => kind === action,

    failProfileAudit: (kind) => kind === action,

    failProjectAudit: (kind) => kind === action,
  });

  const sessions = async () =>
    (await pool.query('SELECT count(*) FROM workify.auth_sessions WHERE user_id=$1', [app.a.id]))
      .rows[0].count;
  const before = await sessions();

  action = 'AUTH_LOGIN';
  assert.equal((await login(app, app.a)).response.status, 500);
  assert.equal(await sessions(), before);
  assert.equal((await app.api(app.a, '/auth/me')).response.status, 200);
  action = 'AUTH_REGISTERED';

  const suffix = randomUUID().replaceAll('-', '');
  const email = `${suffix}@example.invalid`;

  assert.equal(
    (
      await app.api(null, '/auth/register', 'POST', {
        email,
        username: `r_${suffix}`,
        password: 'audit failure password',
        firstName: 'Rollback',
        lastName: 'Test',
      })
    ).response.status,
    500,
  );
  assert.equal(
    (await pool.query('SELECT count(*) FROM workify.users WHERE email=$1', [email])).rows[0].count,
    '0',
  );
  action = 'PROFILE_UPDATED';
  assert.equal(
    (await app.api(app.a, '/me/profile', 'PATCH', { headline: 'Не сохранится' })).response.status,
    500,
  );
  assert.equal((await app.api(app.a, '/me/profile')).body.profile.headline, '');
  action = 'PROJECT_CREATED';
  assert.equal(
    (await app.api(app.a, '/projects', 'POST', { title: 'Не сохранится' })).response.status,
    500,
  );
  assert.equal(
    (await pool.query('SELECT count(*) FROM workify.projects WHERE customer_id=$1', [app.a.id]))
      .rows[0].count,
    '0',
  );
});
test('изменение условий проекта логирует закрытые источники соглашений и точные старые и новые значения однократно', async (context) => {
  const app = await setup(context);
  const third = await app.register();
  const project = await app.project(app.a);
  const proposal = await app.proposal(app.b, project);
  const invitation = await app.invitation(app.a, project, third);

  await app.api(app.a, `/projects/${project.id}`, 'PATCH', { budget: '3500.25' });
  for (const [id, kind] of [
    [proposal.id, 'PROPOSAL'],
    [invitation.id, 'INVITATION'],
  ]) {
    assert.equal(
      (
        await pool.query(
          'SELECT count(*) FROM workify.audit_logs WHERE entity_id=$1 AND action=$2',
          [id, `${kind}_STATUS_CHANGED`],
        )
      ).rows[0].count,
      '1',
    );
  }

  const rows = (
    await app.api(app.admin, `/admin/audit?entityId=${project.id}&action=PROJECT_UPDATED`)
  ).body;

  assert.equal(rows.total, 1);
  assert.equal(rows.items[0].oldData.budget, '3000.00');
  assert.equal(rows.items[0].newData.budget, '3500.25');
  await app.api(app.a, `/projects/${project.id}`, 'PATCH', { budget: '3500.25' });
  assert.equal(
    (await app.api(app.admin, `/admin/audit?entityId=${project.id}&action=PROJECT_UPDATED`)).body
      .total,
    1,
  );
});
test('вход перепроверяет блокировку после ожидания лока пользователя и не создает ни сессию, ни запись аудита', async (context) => {
  const app = await setup(context);
  const client = await pool.connect();
  const before = (
    await pool.query('SELECT count(*) FROM workify.auth_sessions WHERE user_id=$1', [app.a.id])
  ).rows[0].count;

  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM workify.users WHERE id=$1 FOR UPDATE', [app.a.id]);

    const pending = login(app, app.a);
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
    await client.query(
      "UPDATE workify.users SET status='BLOCKED',blocked_by=$2,blocked_at=clock_timestamp(),block_reason='test' WHERE id=$1",
      [app.a.id, app.admin.id],
    );
    await client.query('COMMIT');
    assert.equal((await pending).response.status, 403);
    assert.equal(
      (await pool.query('SELECT count(*) FROM workify.auth_sessions WHERE user_id=$1', [app.a.id]))
        .rows[0].count,
      before,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*) FROM workify.audit_logs WHERE actor_id=$1 AND action='AUTH_LOGIN'",
          [app.a.id],
        )
      ).rows[0].count,
      '0',
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
test('гонка refresh и блокировки модерации соблюдает порядок локов и не оставляет активную сессию', async (context) => {
  const app = await setup(context);
  const logged = await login(app, app.a);
  const cookie = logged.response.headers.get('set-cookie').split(';')[0];

  const [refresh, block] = await Promise.all([
    app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Workify-Client': 'browser' },
    }),
    app.api(app.admin, `/admin/users/${app.a.id}/block`, 'POST', {
      type: 'PERMANENT_BLOCK',
      reason: 'Проверка конкуренции',
    }),
  ]);

  assert.equal(block.response.status, 200);
  assert([200, 401, 403].includes(refresh.response.status));
  assert.equal(
    (
      await app.api(
        { ...app.a, token: refresh.body.accessToken ?? logged.body.accessToken },
        '/auth/me',
      )
    ).response.status,
    401,
  );
});
