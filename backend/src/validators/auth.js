import { object } from './object.js';
import { text } from './fields.js';

export const emailField = () =>
  text({
    max: 254,
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    patternMessage: 'Введите корректный email',
  });

export const usernameField = () =>
  text({
    min: 3,
    max: 40,
    pattern: /^[A-Za-z0-9_]+$/,
    patternMessage: 'Имя пользователя: 3–40 символов (латиница, цифры и _)',
    lengthMessage: 'Имя пользователя: 3–40 символов (латиница, цифры и _)',
  });

export const passwordField = () =>
  text({
    min: 12,
    max: 128,
    trim: false,
    lengthMessage: 'Пароль должен содержать от 12 до 128 символов',
  });

export const accountEmailInput = object({ email: emailField() });

export const registerInput = object({
  email: emailField(),
  username: usernameField(),
  password: passwordField(),
  firstName: text({ max: 100 }),
  lastName: text({ max: 100 }),
});

export const loginInput = object({
  email: emailField(),
  password: text({ min: 1, max: 128, trim: false }),
});
