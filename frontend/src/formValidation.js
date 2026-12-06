import { t, uiMessage } from './i18n.js';

const CONTROL_SELECTOR =
  "input:not([type='checkbox']):not([type='radio']):not([type='hidden']):not([type='file']):not([type='submit']):not([type='button']), textarea, select";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    if (['datetime-local', 'date', 'time'].includes(control.type)) {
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
    return control.min
      ? uiMessage('Значение не должно быть меньше {0}', [control.min])
      : uiMessage('Значение слишком мало');
  }

  if (validity.rangeOverflow) {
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
