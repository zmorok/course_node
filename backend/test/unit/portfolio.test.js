import test from 'node:test';
import assert from 'node:assert/strict';
import { portfolioInput } from '../../src/validators/portfolio.js';
import { ValidationError } from '../../src/utils/app-error.js';

function captureValidation(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ValidationError);

    return error;
  }

  assert.fail('Ожидалась ошибка ValidationError');
}

test('портфолио валидирует навыки и ссылки и отклоняет превышение лимитов с понятным сообщением', () => {
  const valid = portfolioInput({
    title: 'Веб-приложение',
    description: 'Первая строка\nВторая строка',
    experience: 'Полный цикл разработки\nИнтеграция API',
    skills: ['React', 'Node.js', 'React'],
    links: ['https://example.org/demo'],
    fileIds: [],
  });

  assert.deepEqual(valid.skills, ['React', 'Node.js']);
  assert.deepEqual(valid.links, ['https://example.org/demo']);

  const manySkills = captureValidation(() =>
    portfolioInput({
      title: 'Работа',
      description: 'Описание',
      skills: Array.from({ length: 51 }, (_, index) => `Skill-${index}`),
    }),
  );

  assert.equal(manySkills.details[0].message, 'Укажите не более 50 навыков');

  const longSkill = captureValidation(() =>
    portfolioInput({ title: 'Работа', description: 'Описание', skills: ['a'.repeat(101)] }),
  );

  assert.equal(longSkill.details[0].message, 'Каждый навык должен содержать от 1 до 100 символов');

  const longLink = captureValidation(() =>
    portfolioInput({
      title: 'Работа',
      description: 'Описание',
      links: [`https://example.org/${'a'.repeat(2035)}`],
    }),
  );

  assert.equal(longLink.details[0].message, 'Каждая ссылка должна быть не длиннее 2048 символов');

  assert.throws(() =>
    portfolioInput({ title: 'Работа', description: 'Описание', links: ['javascript:alert(1)'] }),
  );
});
