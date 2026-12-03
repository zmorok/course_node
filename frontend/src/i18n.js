import { english } from './en.js';
import { getLanguage } from './preferences.js';

export const locale = () => (getLanguage() === 'en' ? 'en-GB' : 'ru-RU');

export function formatByn(value, emptyLabel) {
  if (value === null || value === undefined || value === '') {
    return emptyLabel;
  }

  const amount = Number(value);
  const digits = Number.isInteger(amount) ? 0 : 2;

  return `${new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)} BYN`;
}

const messageKey = Symbol('interface-message');

export const uiMessage = (key, values = []) => ({ [messageKey]: true, key, values });

export function t(message, values = [], language = getLanguage()) {
  if (message?.[messageKey]) {
    return t(
      message.key,
      message.values.map((value) => (value?.[messageKey] ? t(value, [], language) : value)),
      language,
    );
  }

  if (typeof message !== 'string') {
    return message;
  }

  const key = message.trim();
  const translation = language === 'en' ? (english[key] ?? key) : key;
  const leading = message.match(/^\s*/)[0];
  const trailing = message.match(/\s*$/)[0];

  return (
    leading + translation.replace(/\{(\d+)\}/g, (match, index) => values[index] ?? match) + trailing
  );
}

export function errorText(
  message,
  fallback = 'Could not complete the request. Check the form and try again.',
) {
  if (getLanguage() !== 'en') {
    return message;
  }

  if (/^Длина должна быть от \d+ до \d+$/.test(message)) {
    return message.replace(
      /^Длина должна быть от (\d+) до (\d+)$/,
      'Length must be $1 to $2 characters',
    );
  }

  if (/^Ожидается целое число от/.test(message)) {
    return message.replace(
      /^Ожидается целое число от (.+) до (.+)$/,
      'Enter a whole number from $1 to $2',
    );
  }

  const result = t(message);

  return /[А-Яа-яЁё]/.test(result) ? fallback : result;
}

const notificationTitles = {
  PROPOSAL_CREATED: 'New project proposal',
  PROPOSAL_STATUS_CHANGED: 'Proposal status changed',
  INVITATION_CREATED: 'New project invitation',
  INVITATION_STATUS_CHANGED: 'Invitation status changed',
  ORDER_CREATED: 'Order created',
  SUBMISSION_CREATED: 'A new result version was submitted',
  REVISION_REQUESTED: 'The customer requested a revision',
  ORDER_COMPLETED: 'The customer accepted the result',
  ORDER_CANCELLED: 'Order cancelled',
  DEADLINE_REQUESTED: 'New deadline requested',
  DEADLINE_APPROVED: 'New deadline approved',
  DEADLINE_REJECTED: 'Deadline request rejected',
  DEADLINE_EXPIRED: 'Deadline request closed',
  COMPLAINT_IN_REVIEW: 'Your complaint is under review',
  COMPLAINT_RESOLVED: 'Your complaint has been reviewed',
  MODERATION_ACTION: 'An administrator made an account decision',
};

const ruNotificationTitles = {
  PROPOSAL_CREATED: 'Получен новый отклик на проект',
  PROPOSAL_STATUS_CHANGED: 'Статус отклика изменен',
  INVITATION_CREATED: 'Вас пригласили выполнить проект',
  INVITATION_STATUS_CHANGED: 'Статус приглашения изменен',
  ORDER_CREATED: 'Создан заказ по согласованному предложению',
  SUBMISSION_CREATED: 'Исполнитель сдал новую версию результата',
  REVISION_REQUESTED: 'Заказчик запросил доработку результата',
  ORDER_COMPLETED: 'Заказчик принял результат. Заказ завершен',
  ORDER_CANCELLED: 'Заказ отменен',
  DEADLINE_REQUESTED: 'Исполнитель предложил изменить срок',
  DEADLINE_APPROVED: 'Заказчик одобрил новый срок',
  DEADLINE_REJECTED: 'Заказчик отклонил изменение срока',
  DEADLINE_EXPIRED: 'Запрос изменения срока закрыт',
  COMPLAINT_IN_REVIEW: 'Ваша жалоба взята на рассмотрение',
  COMPLAINT_RESOLVED: 'Ваша жалоба рассмотрена',
  MODERATION_ACTION: 'Решение администратора по аккаунту',
};

const normalizeNotificationText = (value) =>
  String(value ?? '')
    .trim()
    .replace(/\.+$/, '')
    .replace(/[ёЁ]/g, 'е')
    .toLowerCase();

const genericNotificationMessages = new Set(
  [
    ...Object.values(ruNotificationTitles),
    'Статус вашего отклика изменен',
    'Заказ отменен с указанием причины. Проект снова открыт',
    'Ваша жалоба рассмотрена. Решение сохранено',
    'Администратор взял жалобу на рассмотрение',
    'Рассмотрение жалобы завершилось',
    'Исполнитель отправил результат на проверку',
  ].map(normalizeNotificationText),
);

export function notificationTitle(item) {
  if (getLanguage() !== 'en') {
    return item.message;
  }

  if (item.type === 'DEADLINE_DECIDED') {
    return notificationTitles[item.outcome] ?? 'Deadline request updated';
  }

  return notificationTitles[item.type] ?? 'New workspace event';
}

export function notificationHeading(item) {
  if (getLanguage() === 'en') {
    if (item.type === 'DEADLINE_DECIDED') {
      return notificationTitles[item.outcome] ?? 'Deadline request updated';
    }

    return notificationTitles[item.type] ?? 'New workspace event';
  }

  if (item.type === 'DEADLINE_DECIDED') {
    return ruNotificationTitles[item.outcome] ?? 'Решение по запросу срока';
  }

  return ruNotificationTitles[item.type] ?? item.message ?? 'Новое событие';
}

export function notificationDetail(item) {
  const comment = typeof item.comment === 'string' ? item.comment.trim() : '';

  if (comment) {
    return comment;
  }

  const raw = typeof item.message === 'string' ? item.message.trim() : '';

  if (!raw || genericNotificationMessages.has(normalizeNotificationText(raw))) {
    return null;
  }

  return t(raw);
}
