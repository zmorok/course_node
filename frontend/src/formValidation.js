import { uiMessage } from './i18n.js';

const CONTROL_SELECTOR =
  "input:not([type='checkbox']):not([type='radio']):not([type='hidden']):not([type='file']):not([type='submit']):not([type='button']), textarea, select";

export function isTrackedControl(element) {
  return Boolean(element?.matches?.(CONTROL_SELECTOR));
}

export function fieldValidationMessage(control, customPatternMessage) {
  const { validity } = control;

  if (validity.valueMissing) {
    return uiMessage('Заполните это поле');
  }

  if (validity.typeMismatch) {
    if (control.type === 'email') {
      return uiMessage('Введите корректный email');
    }

    if (control.type === 'url') {
      return uiMessage('Введите корректный URL');
    }

    return uiMessage('Введите корректное значение');
  }

  if (validity.tooShort) {
    return uiMessage('Минимум символов: {0}', [control.minLength]);
  }

  if (validity.tooLong) {
    return uiMessage('Максимум символов: {0}', [control.maxLength]);
  }

  if (validity.patternMismatch) {
    return customPatternMessage
      ? uiMessage(customPatternMessage)
      : uiMessage('Проверьте формат значения');
  }

  if (validity.rangeUnderflow) {
    return uiMessage('Значение слишком мало');
  }

  if (validity.rangeOverflow) {
    return uiMessage('Значение слишком велико');
  }

  return uiMessage('Введите корректное значение');
}

export function markFormValidity(form) {
  let valid = true;

  for (const control of form.querySelectorAll(CONTROL_SELECTOR)) {
    if (control.disabled || !control.willValidate) {
      delete control.dataset.invalid;
      continue;
    }

    if (control.validity.valid) {
      delete control.dataset.invalid;
    } else {
      control.dataset.invalid = 'true';
      valid = false;
    }
  }

  return valid;
}

export function clearValidControl(element) {
  if (!isTrackedControl(element)) {
    return;
  }

  if (element.dataset.invalid === 'true' && element.validity.valid) {
    delete element.dataset.invalid;
  }
}
