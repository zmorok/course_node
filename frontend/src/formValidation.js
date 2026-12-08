import { t, uiMessage } from './i18n.js';

const CONTROL_SELECTOR =
  "input:not([type='checkbox']):not([type='radio']):not([type='hidden']):not([type='file']):not([type='submit']):not([type='button']), textarea, select";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MIN_DATE_YEAR = 2000;
export const MAX_DATE_YEAR = 2100;
export const MIN_DATETIME_LOCAL = `${MIN_DATE_YEAR}-01-01T00:00`;
export const MAX_DATETIME_LOCAL = `${MAX_DATE_YEAR}-12-31T23:59`;

export function isTrackedControl(element) {
  return Boolean(element?.matches?.(CONTROL_SELECTOR));
}

function isWhitespaceEmpty(control) {
  if (!control.required) {
    return false;
  }

  const trimmable =
    control.tagName === 'TEXTAREA' ||
    ['text', 'search', 'tel', 'url', 'email'].includes(control.type);

  return trimmable && control.value.length > 0 && !control.value.trim();
}

function isInvalidEmailFormat(control) {
  return (
    control.type === 'email' &&
    control.value.trim().length > 0 &&
    !EMAIL_PATTERN.test(control.value.trim())
  );
}

function getDataMaxLength(control) {
  const raw = control.dataset?.maxLength;

  if (!raw) {
    return null;
  }

  const limit = Number(raw);

  return Number.isInteger(limit) && limit > 0 ? limit : null;
}

function isExceedingDataMaxLength(control) {
  const limit = getDataMaxLength(control);

  return limit !== null && control.value.length > limit;
}

export function isControlValid(control) {
  return (
    control.validity.valid &&
    !isWhitespaceEmpty(control) &&
    !isInvalidEmailFormat(control) &&
    !isExceedingDataMaxLength(control)
  );
}

function defaultRequiredMessage(control) {
  if (control.dataset.requiredMessage) {
    return uiMessage(control.dataset.requiredMessage);
  }

  if (control.type === 'email') {
    return uiMessage('Введите email');
  }

  if (control.type === 'password') {
    return uiMessage('Введите пароль');
  }

  return uiMessage('Заполните это поле');
}

export function fieldValidationMessage(control, customPatternMessage) {
  const { validity } = control;

  if (validity.badInput) {
    if (['datetime-local', 'date'].includes(control.type)) {
      return uiMessage('Введите корректную дату и время (максимальный год: {0})', [MAX_DATE_YEAR]);
    }

    if (control.type === 'time') {
      return uiMessage('Введите корректную дату и время');
    }

    if (control.type === 'number') {
      return uiMessage('Введите корректное число');
    }

    return uiMessage('Введите корректное значение');
  }

  if (validity.valueMissing || isWhitespaceEmpty(control)) {
    return defaultRequiredMessage(control);
  }

  if (validity.typeMismatch || isInvalidEmailFormat(control)) {
    if (control.type === 'email') {
      return uiMessage('Введите корректный email');
    }

    if (control.type === 'url') {
      return uiMessage('Введите корректный URL');
    }

    return uiMessage('Введите корректное значение');
  }

  if (validity.tooShort) {
    if (control.dataset.lengthMessage) {
      return uiMessage(control.dataset.lengthMessage);
    }

    if (control.type === 'password' && control.minLength >= 12) {
      return uiMessage('Пароль должен содержать от 12 до 128 символов');
    }

    return uiMessage('Минимум символов: {0}', [control.minLength]);
  }

  if (validity.tooLong || isExceedingDataMaxLength(control)) {
    if (control.dataset?.lengthMessage) {
      return uiMessage(control.dataset.lengthMessage);
    }

    const limit = getDataMaxLength(control) ?? control.maxLength;

    return uiMessage('Максимум символов: {0}', [limit]);
  }

  if (validity.patternMismatch) {
    const patternMsg = customPatternMessage ?? control.dataset.patternMessage;

    return patternMsg ? uiMessage(patternMsg) : uiMessage('Проверьте формат значения');
  }

  if (validity.rangeUnderflow) {
    if (['datetime-local', 'date'].includes(control.type)) {
      const minYear = control.min?.slice(0, 4) || String(MIN_DATE_YEAR);

      return uiMessage('Дата не может быть раньше {0} года', [minYear]);
    }

    return control.min
      ? uiMessage('Значение не должно быть меньше {0}', [control.min])
      : uiMessage('Значение слишком мало');
  }

  if (validity.rangeOverflow) {
    if (['datetime-local', 'date'].includes(control.type)) {
      const maxYear = control.max?.slice(0, 4) || String(MAX_DATE_YEAR);

      return uiMessage('Дата не может быть позже {0} года', [maxYear]);
    }

    return control.max
      ? uiMessage('Значение не должно быть больше {0}', [control.max])
      : uiMessage('Значение слишком велико');
  }

  if (validity.stepMismatch) {
    return uiMessage('Проверьте формат числа');
  }

  return uiMessage('Введите корректное значение');
}

function findErrorContainer(control) {
  return control.closest('.field') ?? control.parentElement;
}

function findInlineError(control) {
  const container = findErrorContainer(control);

  if (!container) {
    return null;
  }

  return container.querySelector(
    `small[data-validation-error="true"][data-for="${CSS.escape(control.id || control.name || '')}"]`,
  );
}

function renderInlineError(control, message) {
  const container = findErrorContainer(control);

  if (!container) {
    return;
  }

  const key = control.id || control.name || '';
  let note = findInlineError(control);

  if (!note) {
    note = document.createElement('small');
    note.className = 'field-error';
    note.dataset.validationError = 'true';
    note.dataset.for = key;
    container.appendChild(note);
  }

  note.textContent = t(message);
}

export function setControlError(control, message) {
  if (!control) {
    return;
  }

  control.dataset.invalid = 'true';
  renderInlineError(control, message);
}

export function clearControlError(control) {
  delete control.dataset.invalid;
  const note = findInlineError(control);

  if (note) {
    note.remove();
  }
}

export function markFormValidity(form) {
  let valid = true;
  let firstInvalid = null;

  for (const control of form.querySelectorAll(CONTROL_SELECTOR)) {
    if (control.disabled || !control.willValidate) {
      clearControlError(control);
      continue;
    }

    if (isControlValid(control)) {
      clearControlError(control);
    } else {
      control.dataset.invalid = 'true';
      renderInlineError(control, fieldValidationMessage(control));

      if (!firstInvalid) {
        firstInvalid = control;
      }

      valid = false;
    }
  }

  if (firstInvalid) {
    firstInvalid.focus({ preventScroll: false });
  }

  return valid;
}

export function clearFormErrors(form) {
  if (!form) {
    return;
  }

  for (const control of form.querySelectorAll(CONTROL_SELECTOR)) {
    clearControlError(control);
  }

  for (const note of form.querySelectorAll('small[data-validation-error="true"]')) {
    note.remove();
  }
}

export function clearValidControl(element) {
  if (!isTrackedControl(element)) {
    return;
  }

  if (!element.closest('.auth-card') && isExceedingDataMaxLength(element)) {
    setControlError(element, fieldValidationMessage(element));

    return;
  }

  if (element.dataset.invalid === 'true' && isControlValid(element)) {
    clearControlError(element);
  }
}

export function validatePortfolioSkillsInput(value) {
  const rawItems = Array.isArray(value) ? value : String(value ?? '').split(',');
  const items = rawItems.map((item) => String(item ?? '').trim()).filter(Boolean);

  if (items.length > 50) {
    return 'Укажите не более 50 навыков';
  }

  if (items.some((item) => item.length > 100)) {
    return 'Каждый навык должен содержать от 1 до 100 символов';
  }

  return null;
}

export function validateLinksInput(rawValue) {
  const items = String(rawValue ?? '')
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);

  if (items.length > 5) {
    return 'Укажите не более 5 ссылок';
  }

  for (const item of items) {
    if (item.length > 2048) {
      return 'Каждая ссылка должна быть не длиннее 2048 символов';
    }

    try {
      const url = new URL(item);

      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        /[\u0000-\u0020\u007f]/.test(item)
      ) {
        throw new Error('INVALID_URL');
      }
    } catch {
      return 'Нужна полная ссылка http:// или https:// без логина и пароля';
    }
  }

  return null;
}

export function normalizeMoneyInput(rawValue) {
  const trimmed = String(rawValue ?? '').trim();

  if (!trimmed) {
    return '';
  }

  const unsigned = trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;

  if (/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(unsigned)) {
    const [wholeRaw, fraction] = unsigned.split('.');
    const whole = (wholeRaw || '0').replace(/^0+(?=\d)/, '') || '0';

    return fraction !== undefined ? `${whole}.${fraction}` : whole;
  }

  if (/^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+$/.test(trimmed)) {
    const num = Number(trimmed);

    if (Number.isFinite(num) && num >= 0 && num <= 9999999999.99) {
      return num.toFixed(2);
    }
  }

  return trimmed;
}
