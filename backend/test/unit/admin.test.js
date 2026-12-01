import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
