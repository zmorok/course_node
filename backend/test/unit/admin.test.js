import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAdminRepository } from '../../src/repositories/admin.repository.js';
import {
  adminUserQuery,
  adminComplaintQuery,
  adminResolve,
  adminReject,
  adminBlock,
} from '../../src/validators/admin.js';

test('списки админки валидируют поиск, статусы, назначение, диапазоны дат, UUID и ограниченную пагинацию', () => {
  assert.equal(adminUserQuery({ search: '  %_  ', page: '2' }).search, '%_');
  assert.equal(adminComplaintQuery({ assignment: 'mine' }).assignment, 'mine');
  assert.equal(adminComplaintQuery({}).sort, 'oldest');
  assert.equal(adminComplaintQuery({ sort: 'newest' }).sort, 'newest');
  for (const value of [
    { role: 'ROOT' },
    { pageSize: '25' },
    { sort: 'email' },
    { password_hash: 'x' },
  ]) {
    assert.throws(() => adminUserQuery(value));
  }
  for (const value of [
    { assignment: 'other' },
    { status: 'CLOSED' },
    { sort: 'random' },
    { orderId: 'x' },
    { createdFrom: '2030-01-02T00:00:00Z', createdTo: '2030-01-01T00:00:00Z' },
  ]) {
    assert.throws(() => adminComplaintQuery(value));
  }
});
test('модерация требует явные причины и типизированные действия без произвольной установки статуса жалобы и админа', () => {
  const action = { targetId: randomUUID(), type: 'WARNING', reason: 'x' };

  assert.equal(adminResolve({ resolutionNote: 'x', actions: [action] }).actions[0].expiresAt, null);
  for (const value of [
    { resolutionNote: '', actions: [action] },
    { resolutionNote: 'x', actions: [] },
    { resolutionNote: 'x', actions: [action, action] },
    {
      resolutionNote: 'x',
      actions: [
        { targetId: action.targetId, type: 'PERMANENT_BLOCK', reason: 'x', expiresAt: null },
        {
          targetId: action.targetId,
          type: 'TEMPORARY_BLOCK',
          reason: 'y',
          expiresAt: '2030-01-01T00:00:00Z',
        },
      ],
    },
    { resolutionNote: 'x', actions: [{ ...action, adminId: randomUUID() }] },
    { resolutionNote: 'x', actions: [{ ...action, type: 'REJECT' }] },
  ]) {
    assert.throws(() => adminResolve(value));
  }
  assert.throws(() => adminReject({ resolutionNote: 'x', actions: [action] }));
});
test('администрирование пользователей принимает только команды модерации без массового присвоения прав и профиля', () => {
  assert.equal(adminBlock({ type: 'PERMANENT_BLOCK', reason: ' x ' }).reason, 'x');
  for (const key of ['role', 'status', 'blockedBy', 'password', 'email']) {
    assert.throws(() => adminBlock({ type: 'PERMANENT_BLOCK', reason: 'x', [key]: 'x' }));
  }
});

test('карточка и список пользователей очищают данные блокировки после истечения ее срока', async () => {
  const now = new Date('2026-12-03T18:00:00.000Z');
  const expiredUser = {
    id: randomUUID(),
    email: 'expired@example.test',
    username: 'expired_user',
    role: 'CLIENT',
    status: 'BLOCKED',
    deleted_at: null,
    blocked_by: randomUUID(),
    blocked_at: new Date('2026-12-03T17:00:00.000Z'),
    blocked_until: new Date('2026-12-03T17:30:00.000Z'),
    block_reason: 'proverka',
    profile: { first_name: 'Лев', last_name: 'Белов', avatar: null },
  };
  const activeBlockUser = {
    id: randomUUID(),
    email: 'blocked@example.test',
    username: 'blocked_user',
    role: 'CLIENT',
    status: 'BLOCKED',
    deleted_at: null,
    blocked_by: randomUUID(),
    blocked_at: new Date('2026-12-03T17:00:00.000Z'),
    blocked_until: new Date('2026-12-04T17:00:00.000Z'),
    block_reason: 'Активная временная блокировка',
    profile: { first_name: 'Анна', last_name: 'Серова', avatar: null },
  };
  const permanentBlockUser = {
    id: randomUUID(),
    email: 'perm@example.test',
    username: 'perm_user',
    role: 'CLIENT',
    status: 'BLOCKED',
    deleted_at: null,
    blocked_by: randomUUID(),
    blocked_at: new Date('2026-12-03T17:00:00.000Z'),
    blocked_until: null,
    block_reason: 'Постоянная блокировка',
    profile: { first_name: 'Илья', last_name: 'Ким', avatar: null },
  };
  const rows = [expiredUser, activeBlockUser, permanentBlockUser];
  const repository = createAdminRepository({
    $queryRaw: async () => [{ now }],
    users: {
      findUnique: async ({ where }) => rows.find((row) => row.id === where.id),
      count: async () => rows.length,
      findMany: async () => rows,
    },
    v_user_ratings: { findUnique: async () => null },
  });

  const expiredDetail = await repository.user(expiredUser.id);
  assert.equal(expiredDetail.status, 'ACTIVE');
  assert.equal(expiredDetail.blocked_by, null);
  assert.equal(expiredDetail.blocked_at, null);
  assert.equal(expiredDetail.blocked_until, null);
  assert.equal(expiredDetail.block_reason, null);

  const activeDetail = await repository.user(activeBlockUser.id);
  assert.equal(activeDetail.status, 'BLOCKED');
  assert.equal(activeDetail.block_reason, 'Активная временная блокировка');
  assert.equal(activeDetail.blocked_until.getTime(), activeBlockUser.blocked_until.getTime());

  const permDetail = await repository.user(permanentBlockUser.id);
  assert.equal(permDetail.status, 'BLOCKED');
  assert.equal(permDetail.block_reason, 'Постоянная блокировка');
  assert.equal(permDetail.blocked_until, null);

  const list = await repository.users({ page: 1, pageSize: 12, sort: 'newest' });
  assert.equal(list.items[0].status, 'ACTIVE');
  assert.equal(list.items[0].block_reason, null);
  assert.equal(list.items[1].status, 'BLOCKED');
  assert.equal(list.items[1].block_reason, 'Активная временная блокировка');
  assert.equal(list.items[2].status, 'BLOCKED');
  assert.equal(list.items[2].block_reason, 'Постоянная блокировка');
});
