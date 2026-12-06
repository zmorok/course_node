import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { profilePatch, profileParams, userSkillsInput } from '../../src/validators/profile.js';
import { ValidationError } from '../../src/utils/app-error.js';

test('частичное обновление профиля нормализует только переданные поля и сохраняет пробелы в пароле', () => {
  const input = {
    firstName: '  Анна  ',
    city: ' ',
    phone: null,
    description: ' Текст\nВторая строка ',
    currentPassword: ' password with spaces ',
  };

  assert.deepEqual(
    { ...profilePatch(input) },
    {
      firstName: 'Анна',
      city: null,
      phone: null,
      description: 'Текст\nВторая строка',
      currentPassword: input.currentPassword,
    },
  );
  assert.equal(input.firstName, '  Анна  ');
  assert(!Object.hasOwn(profilePatch({ headline: '' }), 'lastName'));
});
test('профиль отклоняет поля идентификатора, владения, роли, блокировки, хеша пароля и рейтинга', () => {
  for (const key of [
    'id',
    'userId',
    'user_id',
    'role',
    'status',
    'blocked_by',
    'blockedUntil',
    'password',
    'password_hash',
    'customerRating',
    'skills',
    'createdAt',
  ]) {
    assert.throws(
      () => profilePatch({ firstName: 'Имя', [key]: 'untrusted-value' }),
      ValidationError,
    );
  }
});
test('профиль отклоняет пустые команды, неверные данные, превышение лимитов и управляющие символы', () => {
  for (const value of [
    {},
    { currentPassword: 'password-only' },
    { firstName: '' },
    { lastName: null },
    { firstName: 'x'.repeat(101) },
    { headline: 'x'.repeat(201) },
    { description: 'x'.repeat(5001) },
    { description: 'text\0private' },
    { city: 'city\nother' },
    { phone: 'call me' },
    { phone: 123 },
    { phone: '1234567890' },
    { phone: '+0123456789' },
    { phone: '+12345' },
    { phone: '+1234567890123456' },
    { phone: '+-----' },
    { phone: '123456+7890' },
    { email: 'invalid' },
    { email: 'a\0b@example.invalid' },
    { username: 'bad name' },
    { username: 'ab' },
  ]) {
    assert.throws(() => profilePatch(value), ValidationError);
  }
});
test('маршрут публичного профиля валидирует UUID независимо от тела запроса', () => {
  const id = randomUUID();

  assert.equal(profileParams({ userId: id.toUpperCase() }).userId, id);
  assert.throws(() => profileParams({ userId: 'not-a-uuid' }), ValidationError);
});
test('замена навыков принимает пустой выбор и нормализует уникальный список', () => {
  assert.deepEqual(userSkillsInput({ skillIds: [] }).skillIds, []);

  const ids = [randomUUID(), randomUUID()];

  assert.deepEqual(userSkillsInput({ skillIds: ids.map((id) => id.toUpperCase()) }).skillIds, ids);
});
test('навыки отклоняют дубликаты, неверные идентификаторы, превышение количества и лишние поля', () => {
  const id = randomUUID();

  for (const input of [
    {},
    { skillIds: null },
    { skillIds: 'react' },
    { skillIds: ['react'] },
    { skillIds: [id, id.toUpperCase()] },
    { skillIds: Array.from({ length: 51 }, () => randomUUID()) },
    { skillIds: [], userId: id },
  ]) {
    assert.throws(() => userSkillsInput(input), ValidationError);
  }
});
