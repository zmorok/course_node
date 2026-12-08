import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePortfolioSkillsInput,
  validateLinksInput,
  normalizeMoneyInput,
  fieldValidationMessage,
  MIN_DATE_YEAR,
  MAX_DATE_YEAR,
  MIN_DATETIME_LOCAL,
  MAX_DATETIME_LOCAL,
} from '../src/formValidation.js';
import { t } from '../src/i18n.js';
import { getLanguage, setLanguage } from '../src/preferences.js';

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

test('fieldValidationMessage показывает максимальный (2100) и минимальный (2000) годы для полей даты', () => {
  const prevLanguage = getLanguage();
  const baseControl = (overrides) => ({
    type: 'datetime-local',
    min: MIN_DATETIME_LOCAL,
    max: MAX_DATETIME_LOCAL,
    dataset: {},
    validity: {
      badInput: false,
      valueMissing: false,
      typeMismatch: false,
      tooShort: false,
      tooLong: false,
      patternMismatch: false,
      rangeUnderflow: false,
      rangeOverflow: false,
      stepMismatch: false,
      ...overrides,
    },
  });

  try {
    setLanguage('ru');

    const overflowRu = t(fieldValidationMessage(baseControl({ rangeOverflow: true })));
    const underflowRu = t(fieldValidationMessage(baseControl({ rangeUnderflow: true })));
    const badInputRu = t(fieldValidationMessage(baseControl({ badInput: true })));

    assert(overflowRu.includes(String(MAX_DATE_YEAR)), overflowRu);
    assert(underflowRu.includes(String(MIN_DATE_YEAR)), underflowRu);
    assert(badInputRu.includes(String(MAX_DATE_YEAR)), badInputRu);

    setLanguage('en');

    const overflowEn = t(fieldValidationMessage(baseControl({ rangeOverflow: true })));
    const underflowEn = t(fieldValidationMessage(baseControl({ rangeUnderflow: true })));
    const badInputEn = t(fieldValidationMessage(baseControl({ badInput: true })));

    assert(overflowEn.includes(String(MAX_DATE_YEAR)), overflowEn);
    assert(underflowEn.includes(String(MIN_DATE_YEAR)), underflowEn);
    assert(badInputEn.includes(String(MAX_DATE_YEAR)), badInputEn);
  } finally {
    setLanguage(prevLanguage);
  }
});
