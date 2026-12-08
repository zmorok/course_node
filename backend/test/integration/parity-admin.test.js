import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createDatabasePool } from '../../src/config/database.js';
import { marketplace } from '../helpers/marketplace.js';

if (process.env.WORKIFY_DB_TESTS !== '1') {
  throw new Error('Используйте временную тестовую инфраструктуру');
}

const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
const pool = createDatabasePool(config.database);

after(() => pool.end());

const expect = (r, status) => {
  assert.equal(r.response.status, status, JSON.stringify(r.body));

  return r.body;
};

test('администратор создает, редактирует, сбрасывает пароли, меняет роли и удаляет аккаунты с сохранением истории', async (context) => {
  const app = await marketplace(context, pool, config);
  const admin = await app.register();
  const client = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id=$1", [admin.id]);

  const input = {
    email: `${randomUUID()}@example.invalid`,
    username: `u_${randomUUID().replaceAll('-', '')}`,
    password: 'created account password',
    firstName: 'Новый',
    lastName: 'Пользователь',
    role: 'CLIENT',
  };

  expect(await app.api(client, '/admin/users', 'POST', input), 403);

  const created = expect(await app.api(admin, '/admin/users', 'POST', input), 201).user;

  const login = expect(
    await app.api(null, '/auth/login', 'POST', { email: input.email, password: input.password }),
    200,
  );

  const edited = expect(
    await app.api(admin, `/admin/users/${created.id}`, 'PATCH', {
      middleName: 'Иванович',
      gender: 'Male',
      role: 'ADMIN',
      newPassword: 'reset account password',
    }),
    200,
  ).user;

  assert.equal(edited.middleName, 'Иванович');
  assert.equal(edited.role, 'ADMIN');
  expect(await app.api({ token: login.accessToken }, '/auth/me'), 401);
  expect(await app.api(admin, `/admin/users/${created.id}`, 'PATCH', { role: 'CLIENT' }), 200);

  const order = await app.order(client, await app.register());

  expect(
    await app.api(admin, `/admin/users/${client.id}`, 'DELETE', {
      reason: 'Проверка активного заказа',
    }),
    409,
  );
  expect(await app.api(client, `/orders/${order.id}/cancel`, 'POST', { reason: 'Закончили' }), 200);
  expect(
    await app.api(admin, `/admin/users/${client.id}`, 'DELETE', { reason: 'Удаление аккаунта' }),
    200,
  );
  expect(await app.api(client, '/auth/me'), 401);
  expect(await app.api(null, `/users/${client.id}`), 404);
  assert.equal(
    (await pool.query('SELECT count(*) FROM workify.orders WHERE customer_id=$1', [client.id]))
      .rows[0].count,
    '1',
  );
  expect(
    await app.api(admin, `/admin/users/${created.id}`, 'DELETE', { reason: 'Тест завершён' }),
    200,
  );
});
test('последнего активного администратора нельзя понизить в роли или удалить', async () => {
  const { createAdminAccountsService } =
    await import('../../src/services/admin-accounts.service.js');
  const actor = { id: 'last-admin', role: 'ADMIN', status: 'ACTIVE' };

  const repo = {
    lockAccountChanges: async () => {},

    lockUsers: async () => [actor],

    account: async () => actor,

    activeAdmins: async () => 1,
  };

  const service = createAdminAccountsService({
    repository: repo,
    transaction: (operation) => operation(repo),

    dto: (value) => value,
  });

  await assert.rejects(service.updateUser(actor, actor.id, { role: 'CLIENT' }), {
    code: 'LAST_ADMIN',
  });
  await assert.rejects(service.deleteUser(actor, actor.id, { reason: 'Нельзя' }), {
    code: 'LAST_ADMIN',
  });
});

test('самоудаление админа, повышение заблокированного, предупреждение удаленному и хвосты при удалении защищены', async (context) => {
  const app = await marketplace(context, pool, config);
  const admin1 = await app.register();
  const admin2 = await app.register();
  const customer = await app.register();
  const freelancer = await app.register();
  const third = await app.register();

  await pool.query("UPDATE workify.users SET role='ADMIN' WHERE id = ANY($1::uuid[])", [
    [admin1.id, admin2.id],
  ]);

  // 2.1. Самоудаление и смена собственной роли при нескольких админах дают 409 (а не 500 от CHECK-ограничения)
  assert.equal(
    expect(
      await app.api(admin1, `/admin/users/${admin1.id}`, 'DELETE', { reason: 'Самоудаление' }),
      409,
    ).error.code,
    'SELF_DELETE_FORBIDDEN',
  );
  assert.equal(
    expect(await app.api(admin1, `/admin/users/${admin1.id}`, 'PATCH', { role: 'CLIENT' }), 409)
      .error.code,
    'SELF_ROLE_CHANGE_FORBIDDEN',
  );

  // 2.2. Заблокированного клиента нельзя повысить до ADMIN до снятия блокировки
  expect(
    await app.api(admin1, `/admin/users/${third.id}/block`, 'POST', {
      type: 'PERMANENT_BLOCK',
      reason: 'Бан перед повышением',
      expiresAt: null,
    }),
    200,
  );
  assert.equal(
    expect(await app.api(admin1, `/admin/users/${third.id}`, 'PATCH', { role: 'ADMIN' }), 409).error
      .code,
    'ACCOUNT_BLOCKED',
  );
  expect(
    await app.api(admin1, `/admin/users/${third.id}/unblock`, 'POST', { reason: 'Разбан' }),
    200,
  );
  expect(await app.api(admin1, `/admin/users/${third.id}`, 'PATCH', { role: 'ADMIN' }), 200);

  // 2.3 + 2.4. Завершаем заказ с отзывом-картинкой и жалобой
  const completedOrder = await app.order(customer, freelancer);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const imgForm = new FormData();

  imgForm.append('file', new Blob([png], { type: 'image/png' }), 'review.png');

  const reviewFile = (
    await app.request('/api/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${customer.token}` },
      body: imgForm,
    })
  ).body.file;
  const sub = expect(
    await app.api(freelancer, `/orders/${completedOrder.id}/submissions`, 'POST', {
      comment: 'Готово',
      links: ['https://example.org/done'],
    }),
    201,
  );

  expect(
    await app.api(
      customer,
      `/orders/${completedOrder.id}/submissions/${sub.submissionId}/accept`,
      'POST',
      {},
    ),
    200,
  );
  expect(
    await app.api(customer, `/orders/${completedOrder.id}/reviews`, 'POST', {
      rating: 5,
      text: 'Отлично',
      fileIds: [reviewFile.id],
    }),
    201,
  );

  const complaint = expect(
    await app.api(customer, `/orders/${completedOrder.id}/complaints`, 'POST', {
      reason: 'Спор',
      description: 'Описание спора',
    }),
    201,
  ).complaint;

  expect(await app.api(admin1, `/admin/complaints/${complaint.id}/claim`, 'POST', {}), 200);

  // Пока жалоба IN_REVIEW, нельзя удалить ответчика (предотвращает тупик при резолве)
  assert.equal(
    expect(
      await app.api(admin2, `/admin/users/${freelancer.id}`, 'DELETE', {
        reason: 'Попытка удалить во время жалобы',
      }),
      409,
    ).error.code,
    'ACCOUNT_IN_USE',
  );

  // Резолв жалобы банит исполнителя, но админ по-прежнему может открыть картинку отзыва по жалобе
  expect(
    await app.api(admin1, `/admin/complaints/${complaint.id}/resolve`, 'POST', {
      resolutionNote: 'Бан нарушителя',
      actions: [
        { targetId: freelancer.id, type: 'PERMANENT_BLOCK', reason: 'Нарушение', expiresAt: null },
      ],
    }),
    200,
  );
  assert.equal((await app.api(admin1, `/files/${reviewFile.id}`)).response.status, 200);

  // Удаление пользователя с аватаром, открытым проектом, откликом и приглашением закрывает хвосты
  const victim = await app.register();
  const avatarForm = new FormData();

  avatarForm.append('file', new Blob([png], { type: 'image/png' }), 'avatar.png');

  const avatar = (
    await app.request('/api/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${victim.token}` },
      body: avatarForm,
    })
  ).body.file;

  expect(await app.api(victim, '/me/avatar', 'PUT', { fileId: avatar.id }), 200);

  const victimProject = await app.project(victim);
  const customerProject = await app.project(customer);
  const victimProposal = await app.proposal(victim, customerProject);
  const victimInvitation = await app.invitation(customer, customerProject, victim);

  expect(
    await app.api(admin1, `/admin/users/${victim.id}`, 'DELETE', { reason: 'Полная очистка' }),
    200,
  );
  // Предупреждение удаленному пользователю запрещено (404)
  expect(
    await app.api(admin1, `/admin/users/${victim.id}/warnings`, 'POST', {
      message: 'Запоздалое предупреждение',
    }),
    404,
  );
  assert.equal((await app.api(null, `/projects/${victimProject.id}`)).response.status, 404);
  assert.equal(
    (await pool.query('SELECT status FROM workify.proposals WHERE id=$1', [victimProposal.id]))
      .rows[0].status,
    'WITHDRAWN',
  );
  assert.equal(
    (
      await pool.query('SELECT status FROM workify.project_invitations WHERE id=$1', [
        victimInvitation.id,
      ])
    ).rows[0].status,
    'EXPIRED',
  );
  assert.equal(
    (await pool.query('SELECT count(*) FROM workify.profile_files WHERE user_id=$1', [victim.id]))
      .rows[0].count,
    '0',
  );
});
