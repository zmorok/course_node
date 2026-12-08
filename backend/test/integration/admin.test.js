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
  const admin = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [admin.id]);

  return {
    ...app,
    a,
    b,
    admin,
    async terminal(type = 'proposal', complete = false) {
      const order = await app.order(a, b, { type });

      if (complete) {
        const version = await app.api(b, `/orders/${order.id}/submissions`, 'POST', {
          comment: 'Версия для проверки',
          links: ['https://example.org/result'],
        });

        await app.api(
          a,
          `/orders/${order.id}/submissions/${version.body.submissionId}/accept`,
          'POST',
          {},
        );
      } else {
        await app.api(a, `/orders/${order.id}/cancel`, 'POST', { reason: 'Изменение планов' });
      }

      const complaint = (
        await app.api(a, `/orders/${order.id}/complaints`, 'POST', {
          reason: 'Нарушение условий',
          description: 'Проверить историю заказа',
        })
      ).body.complaint;

      return { order, complaint };
    },
  };
}

test('поиск и фильтрация пользователей скрывают пароли; смена роли – отдельной командой', async (context) => {
  const app = await setup(context);
  const prefix = `m${randomUUID().slice(0, 8)}`;
  const first = await app.register({ username: `${prefix}_1` });
  const second = await app.register({ username: `${prefix}_2` });

  const list = await app.api(
    app.admin,
    `/admin/users?search=${prefix}&role=CLIENT&status=ACTIVE&sort=name`,
  );

  assert.equal(list.response.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.total, 2);
  assert.equal(
    (await app.api(app.admin, `/admin/users?search=${prefix}&pageSize=1&page=99`)).body.total,
    2,
  );
  assert.equal((await app.api(app.admin, '/admin/users?search=%25_')).body.total, 0);

  const ids = [];

  for (let page = 1; page <= 2; page++) {
    ids.push(
      (await app.api(app.admin, `/admin/users?search=${prefix}&sort=name&pageSize=1&page=${page}`))
        .body.items[0].id,
    );
  }

  assert.deepEqual(
    ids,
    list.body.items.map((row) => row.id),
  );

  const detail = await app.api(app.admin, `/admin/users/${first.id}`);

  assert.equal(detail.body.user.email, first.user.email);
  assert(!JSON.stringify(detail.body).includes('password_hash'));
  assert(!JSON.stringify(detail.body).includes('token_hash'));
  assert.equal(
    (await app.api(app.admin, `/admin/users/${second.id}`, 'PATCH', { role: 'ADMIN' })).response
      .status,
    200,
  );
});
test('маршруты администратора отклоняют гостей, клиентов, заблокированных и снятых админов', async (context) => {
  const app = await setup(context);
  const { complaint } = await app.terminal();

  for (const path of [
    '/admin/users',
    `/admin/users/${app.a.id}`,
    '/admin/complaints',
    `/admin/complaints/${complaint.id}`,
    `/admin/complaints/${complaint.id}/events`,
  ]) {
    assert.equal((await app.api(null, path)).response.status, 401);
    assert.equal((await app.api(app.a, path)).response.status, 403);
  }
  assert.equal(
    (await app.api(app.a, `/admin/complaints/${complaint.id}/claim`, 'POST', {})).response.status,
    403,
  );
  await pool.query("UPDATE workify.users SET role='CLIENT' WHERE id=$1", [app.admin.id]);
  assert.equal((await app.api(app.admin, '/admin/users')).response.status, 403);
  await pool.query(
    "UPDATE workify.users SET role='ADMIN',status='BLOCKED',blocked_by=$2,blocked_at=now(),block_reason='test' WHERE id=$1",
    [app.admin.id, app.a.id],
  );
  assert.equal((await app.api(app.admin, '/admin/complaints')).response.status, 403);
});
test('контекст жалобы сохраняет заказ, версии, отзывы и доказательства без лишнего доступа', async (context) => {
  const app = await setup(context);

  for (const type of ['proposal', 'invitation']) {
    const { order, complaint } = await app.terminal(type, true);
    const detail = await app.api(app.admin, `/admin/complaints/${complaint.id}`);

    assert.equal(detail.response.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.order.source.type, type);
    assert.equal(detail.body.order.source.price, type === 'proposal' ? '2000.00' : '2400.50');
    assert.equal(detail.body.order.description, 'Задание исполнителю');
    assert.equal(detail.body.customer.id, app.a.id);
    assert.equal(detail.body.freelancer.id, app.b.id);
    for (const section of ['submissions', 'deadline-requests', 'events', 'reviews']) {
      const result = await app.api(app.admin, `/admin/complaints/${complaint.id}/${section}`);

      assert.equal(result.response.status, 200);
      assert(Array.isArray(result.body.items));
    }
    assert.equal((await app.api(app.admin, `/files/${order.project.fileId}`)).response.status, 200);

    const queue = await app.api(
      app.admin,
      `/admin/complaints?id=${complaint.id}&orderId=${order.id}&projectId=${order.project.id}&reporter=${app.a.user.username}&target=${app.b.user.username}&status=NEW&assignment=unassigned`,
    );

    assert.equal(queue.body.total, 1);
  }

  const form = new FormData();

  form.append(
    'file',
    new Blob(['Недоступный свободный файл'], { type: 'text/plain' }),
    'Свободный.txt',
  );

  const free = (
    await app.request('/api/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${app.a.token}` },
      body: form,
    })
  ).body.file;

  assert.equal((await app.api(app.admin, `/files/${free.id}`)).response.status, 404);
});
test('доступ к доказательствам сохраняется после перезаказа и снимается при понижении роли', async (context) => {
  const app = await setup(context);
  const order = await app.order(app.a, app.b);

  async function upload(actor, text) {
    const form = new FormData();

    form.append('file', new Blob([text], { type: 'text/plain' }), 'Материал.txt');

    const result = await app.request('/api/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${actor.token}` },
      body: form,
    });

    assert.equal(result.response.status, 201);

    return result.body.file;
  }

  const result = await upload(app.b, 'Старый результат');
  const proof = await upload(app.a, 'Приватная жалоба');

  await app.api(app.b, `/orders/${order.id}/deadline-requests`, 'POST', {
    reason: 'Больше времени',
    proposedDeadlineAt: future(40),
  });
  await app.api(app.b, `/orders/${order.id}/submissions`, 'POST', {
    comment: 'Старая версия',
    fileIds: [result.id],
  });
  await app.api(app.a, `/orders/${order.id}/cancel`, 'POST', {
    reason: 'Прекращение сотрудничества',
  });

  const complaint = (
    await app.api(app.a, `/orders/${order.id}/complaints`, 'POST', {
      reason: 'Нарушение',
      description: 'История для разбора',
      fileIds: [proof.id],
    })
  ).body.complaint;

  const review = (
    await app.api(app.a, `/orders/${order.id}/reviews`, 'POST', {
      rating: 2,
      text: 'Скрытая оценка',
    })
  ).body.review;

  await app.api(app.a, `/reviews/${review.id}`, 'DELETE');
  await app.api(app.a, `/projects/${order.project.id}`, 'PATCH', {
    title: 'Новое задание',
    description: 'Другие условия',
  });

  const next = await app.register();

  await app.order(app.a, next, { type: 'invitation', project: order.project });

  const path = `/admin/complaints/${complaint.id}`;
  const detail = (await app.api(app.admin, path)).body;

  assert.equal(detail.order.title, order.title);
  assert.equal(detail.order.cancellationReason, 'Прекращение сотрудничества');
  assert.equal(detail.project.title, 'Новое задание');
  assert.equal(detail.complaint.files[0].id, proof.id);
  assert.equal((await app.api(app.admin, `${path}/submissions`)).body.items[0].status, 'CANCELLED');
  assert.equal(
    (await app.api(app.admin, `${path}/deadline-requests`)).body.items[0].status,
    'EXPIRED',
  );
  const complaintReviews = (await app.api(app.admin, `${path}/reviews`)).body;

  assert.equal(complaintReviews.total, 1);
  assert(complaintReviews.items[0].deleted_at);
  assert.equal(complaintReviews.items[0].rating, 2);
  assert.equal(complaintReviews.items[0].text, 'Скрытая оценка');
  for (const file of [proof, result]) {
    assert.equal((await app.api(app.admin, `/files/${file.id}`)).response.status, 200);
    assert.equal((await app.api(next, `/files/${file.id}`)).response.status, 404);
    assert.equal((await app.api(null, `/files/${file.id}`)).response.status, 404);
  }
  await pool.query("UPDATE workify.users SET role='CLIENT' WHERE id=$1", [app.admin.id]);
  assert.equal((await app.api(app.admin, `/files/${proof.id}`)).response.status, 404);
});
test('конкурентное взятие жалобы в работу имеет одного победителя; отказ требует причину', async (context) => {
  const app = await setup(context);
  const other = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [other.id]);

  const { complaint } = await app.terminal();
  const path = `/admin/complaints/${complaint.id}`;

  const results = await Promise.all([
    app.api(app.admin, `${path}/claim`, 'POST', {}),
    app.api(other, `${path}/claim`, 'POST', {}),
  ]);

  assert.deepEqual(results.map((row) => row.response.status).sort(), [200, 409]);

  const winner = results[0].response.status === 200 ? app.admin : other;
  const loser = winner === app.admin ? other : app.admin;

  assert.equal(
    (await app.api(loser, `${path}/reject`, 'POST', { resolutionNote: 'Чужое решение' })).response
      .status,
    409,
  );
  assert.equal(
    (
      await app.api(winner, `${path}/reject`, 'POST', {
        resolutionNote: 'Нарушение не подтверждено',
      })
    ).response.status,
    200,
  );
  assert.equal(
    (await app.api(winner, `${path}/reject`, 'POST', { resolutionNote: 'Повтор' })).response.status,
    409,
  );

  const own = (await app.api(app.a, `/me/complaints/${complaint.id}`)).body.complaint;

  assert.equal(own.status, 'REJECTED');
  assert.equal(own.resolutionNote, 'Нарушение не подтверждено');
  assert.equal(
    (
      await pool.query(
        'SELECT action_type,target_id FROM workify.moderation_actions WHERE complaint_id=$1',
        [complaint.id],
      )
    ).rows[0].action_type,
    'REJECT',
  );
  assert.equal(
    (
      await pool.query(
        'SELECT count(*) FROM workify.warnings w JOIN workify.moderation_actions a ON a.id=w.moderation_action_id WHERE a.complaint_id=$1',
        [complaint.id],
      )
    ).rows[0].count,
    '0',
  );
});
test('решение по жалобе атомарно выдает предупреждение, блокировку и отзывает сессии', async (context) => {
  const app = await setup(context);
  const { order, complaint } = await app.terminal();
  const path = `/admin/complaints/${complaint.id}`;

  assert.equal(
    (
      await app.api(app.admin, `${path}/resolve`, 'POST', {
        resolutionNote: 'Преждевременно',
        actions: [{ targetId: app.b.id, type: 'WARNING', reason: 'x' }],
      })
    ).response.status,
    409,
  );
  await app.api(app.admin, `${path}/claim`, 'POST', {});

  const result = await app.api(app.admin, `${path}/resolve`, 'POST', {
    resolutionNote: 'Обе стороны нарушили договорённости',
    actions: [
      { targetId: app.a.id, type: 'WARNING', reason: 'Уточняйте требования' },
      {
        targetId: app.b.id,
        type: 'TEMPORARY_BLOCK',
        reason: 'Нарушение сроков',
        expiresAt: future(3),
      },
    ],
  });

  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  assert.equal((await app.api(app.a, '/me/warnings')).body.items[0].complaintId, complaint.id);
  assert.equal(
    (await app.api(app.a, `/me/complaints/${complaint.id}`)).body.complaint.status,
    'RESOLVED',
  );
  assert.equal((await app.api(app.b, '/auth/me')).response.status, 401);
  assert.equal((await app.api(app.admin, `/admin/users/${app.b.id}`)).body.user.status, 'BLOCKED');
  assert.equal(
    (
      await app.api(app.admin, `${path}/resolve`, 'POST', {
        resolutionNote: 'Повтор',
        actions: [{ targetId: app.a.id, type: 'WARNING', reason: 'Повтор' }],
      })
    ).response.status,
    409,
  );
  assert.equal(
    (
      await pool.query('SELECT count(*) FROM workify.moderation_actions WHERE complaint_id=$1', [
        complaint.id,
      ])
    ).rows[0].count,
    '2',
  );
  assert.equal(
    (
      await app.api(app.admin, `/admin/complaints?userId=${app.a.id}&assignment=mine`)
    ).body.items.some((row) => row.id === complaint.id),
    true,
  );
  assert.equal(
    (await pool.query('SELECT status FROM workify.orders WHERE id=$1', [order.id])).rows[0].status,
    'CANCELLED',
  );
});
test('модерация отклоняет посторонних, неверные сроки и поддельные решения без санкций', async (context) => {
  const app = await setup(context);
  const third = await app.register();
  const { complaint } = await app.terminal();
  const path = `/admin/complaints/${complaint.id}`;

  await app.api(app.admin, `${path}/claim`, 'POST', {});
  for (const action of [
    { targetId: third.id, type: 'WARNING', reason: 'Третья сторона' },
    { targetId: app.b.id, type: 'TEMPORARY_BLOCK', reason: 'Без срока' },
    {
      targetId: app.b.id,
      type: 'TEMPORARY_BLOCK',
      reason: 'Прошлый срок',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    },
    { targetId: app.b.id, type: 'PERMANENT_BLOCK', reason: 'Лишний срок', expiresAt: future() },
  ]) {
    assert.equal(
      (
        await app.api(app.admin, `${path}/resolve`, 'POST', {
          resolutionNote: 'x',
          actions: [action],
        })
      ).response.status,
      422,
    );
  }
  assert.equal(
    (
      await pool.query('SELECT count(*) FROM workify.moderation_actions WHERE complaint_id=$1', [
        complaint.id,
      ])
    ).rows[0].count,
    '0',
  );
  assert.equal((await app.api(app.admin, path)).body.complaint.status, 'IN_REVIEW');
});
test('блокировка сохраняет более строгий лимит; разблокировка не восстанавливает старые', async (context) => {
  const app = await setup(context);
  const path = `/admin/users/${app.b.id}`;

  const block = (type, expiresAt) =>
    app.api(app.admin, `${path}/block`, 'POST', {
      type,
      reason: 'Административное решение',
      ...(expiresAt ? { expiresAt } : {}),
    });

  await block('TEMPORARY_BLOCK', future(7));

  const seven = (await app.api(app.admin, path)).body.user.blockedUntil;

  await block('TEMPORARY_BLOCK', future(1));
  assert.equal((await app.api(app.admin, path)).body.user.blockedUntil, seven);
  await block('PERMANENT_BLOCK');

  const countAfterPermanent = (await app.api(app.admin, `${path}/sanctions`)).body.total;
  const repeatPermanent = await block('PERMANENT_BLOCK');
  const tempOverPermanent = await block('TEMPORARY_BLOCK', future(20));

  assert.equal(repeatPermanent.response.status, 409);
  assert.equal(repeatPermanent.body.error.code, 'ALREADY_PERMANENTLY_BLOCKED');
  assert.equal(tempOverPermanent.response.status, 409);
  assert.equal(tempOverPermanent.body.error.code, 'ALREADY_PERMANENTLY_BLOCKED');
  assert.equal((await app.api(app.admin, path)).body.user.blockedUntil, null);
  assert.equal((await app.api(app.admin, `${path}/sanctions`)).body.total, countAfterPermanent);
  assert.equal(
    (await app.api(app.admin, `${path}/unblock`, 'POST', { reason: 'Причина устранена' })).body.user
      .status,
    'ACTIVE',
  );
  await app.api(app.admin, `${path}/unblock`, 'POST', { reason: 'Повтор' });
  assert.equal(
    (await app.api(app.admin, `${path}/sanctions`)).body.items.filter((row) => row.current).length,
    0,
  );
  await block('TEMPORARY_BLOCK', future(2));
  assert.notEqual((await app.api(app.admin, path)).body.user.blockedUntil, null);
  assert.equal(
    (
      await app.api(app.admin, `/admin/users/${app.admin.id}/block`, 'POST', {
        type: 'PERMANENT_BLOCK',
        reason: 'Самоблокировка',
      })
    ).response.status,
    404,
  );
  assert.equal(
    (
      await pool.query(
        "SELECT count(*) FROM workify.audit_logs WHERE action='USER_UNBLOCKED' AND entity_id=$1",
        [app.b.id],
      )
    ).rows[0].count,
    '1',
  );
});
test('сбой записи аудита при модерации откатывает санкции, жалобу, сессии и уведомления', async (context) => {
  let fail = false;
  const app = await setup(context, {
    failAdminAudit: (action) => fail && action === 'COMPLAINT_RESOLVED',
  });
  const { complaint } = await app.terminal();
  const path = `/admin/complaints/${complaint.id}`;

  await app.api(app.admin, `${path}/claim`, 'POST', {});
  fail = true;

  const result = await app.api(app.admin, `${path}/resolve`, 'POST', {
    resolutionNote: 'Сбой решения',
    actions: [
      { targetId: app.a.id, type: 'WARNING', reason: 'x' },
      { targetId: app.b.id, type: 'PERMANENT_BLOCK', reason: 'x' },
    ],
  });

  assert.equal(result.response.status, 500);
  assert.equal((await app.api(app.b, '/auth/me')).response.status, 200);
  assert.equal((await app.api(app.a, '/me/warnings')).body.total, 0);
  assert.equal((await app.api(app.admin, path)).body.complaint.status, 'IN_REVIEW');
  assert.equal(
    (
      await pool.query('SELECT count(*) FROM workify.moderation_actions WHERE complaint_id=$1', [
        complaint.id,
      ])
    ).rows[0].count,
    '0',
  );
  assert.equal(
    (
      await pool.query(
        "SELECT count(*) FROM workify.notifications WHERE complaint_id=$1 AND event_type='MODERATION_ACTION'",
        [complaint.id],
      )
    ).rows[0].count,
    '0',
  );
});
test('админ-команды перепроверяют роль под блокировкой пользователя до взятия жалобы', async (context) => {
  const app = await setup(context);
  const { complaint } = await app.terminal();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM workify.users WHERE id=$1 FOR UPDATE', [app.admin.id]);

    const pending = app.api(app.admin, `/admin/complaints/${complaint.id}/claim`, 'POST', {});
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
    await client.query("UPDATE workify.users SET role='CLIENT' WHERE id=$1", [app.admin.id]);
    await client.query('COMMIT');
    assert.equal((await pending).response.status, 403);
    assert.equal(
      (await app.api(app.a, `/me/complaints/${complaint.id}`)).body.complaint.status,
      'NEW',
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
