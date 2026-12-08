import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePortfolioSkillsInput,
  validateLinksInput,
  normalizeMoneyInput,
} from '../src/formValidation.js';

test('validatePortfolioSkillsInput проверяет лимиты числа навыков и длины каждого навыка', () => {
  assert.equal(validatePortfolioSkillsInput(''), null);
  assert.equal(validatePortfolioSkillsInput('React, Node.js, CSS'), null);
  assert.equal(
    validatePortfolioSkillsInput(
      Array.from({ length: 50 }, (_, index) => `Skill-${index}`).join(','),
    ),
    null,
  );
  assert.equal(
    validatePortfolioSkillsInput(
      Array.from({ length: 51 }, (_, index) => `Skill-${index}`).join(','),
    ),
    'Укажите не более 50 навыков',
  );
  assert.equal(
    validatePortfolioSkillsInput(['React', 'a'.repeat(101)]),
    'Каждый навык должен содержать от 1 до 100 символов',
  );
  assert.equal(validatePortfolioSkillsInput(['React', ` ${'a'.repeat(100)} `]), null);
});

test('validateLinksInput проверяет количество, длину и корректность URL', () => {
  assert.equal(validateLinksInput(''), null);
  assert.equal(validateLinksInput('https://example.org\nhttp://localhost:3000/demo'), null);
  assert.equal(
    validateLinksInput(
      Array.from({ length: 6 }, (_, index) => `https://example.org/${index}`).join('\n'),
    ),
    'Укажите не более 5 ссылок',
  );
  assert.equal(
    validateLinksInput(`https://example.org/${'a'.repeat(2035)}`),
    'Каждая ссылка должна быть не длиннее 2048 символов',
  );
  assert.equal(
    validateLinksInput('javascript:alert(1)'),
    'Нужна полная ссылка http:// или https:// без логина и пароля',
  );
  assert.equal(
    validateLinksInput('https://user:pass@example.org'),
    'Нужна полная ссылка http:// или https:// без логина и пароля',
  );
  assert.equal(
    validateLinksInput('https://example.org/with space'),
    'Нужна полная ссылка http:// или https:// без логина и пароля',
  );
});

test('normalizeMoneyInput нормализует ведущие нули, + и экспоненту', () => {
  assert.equal(normalizeMoneyInput(''), '');
  assert.equal(normalizeMoneyInput('   '), '');
  assert.equal(normalizeMoneyInput('0100'), '100');
  assert.equal(normalizeMoneyInput('.5'), '0.5');
  assert.equal(normalizeMoneyInput('+25.50'), '25.50');
  assert.equal(normalizeMoneyInput('000'), '0');
  assert.equal(normalizeMoneyInput('1e3'), '1000.00');
  assert.equal(normalizeMoneyInput('9999999999.99'), '9999999999.99');
});
