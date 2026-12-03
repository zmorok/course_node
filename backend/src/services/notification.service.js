import { AppError } from '../utils/app-error.js';

// проверка входа в аккаунт и отсутствия действующей блокировки
function requireActiveUser(actor) {
  if (!actor) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Войдите в аккаунт');
  }

  if (
    actor.status === 'BLOCKED' &&
    (!actor.blocked_until || new Date(actor.blocked_until) > new Date())
  ) {
    throw new AppError(403, 'ACCOUNT_BLOCKED', 'Аккаунт заблокирован');
  }
}

// если связано несколько сущностей, выбираем первую по указанному ниже приоритету
// выбор ссылки для уведомления по приоритету связанных сущностей
function getNotificationHref(row) {
  if (row.moderation_action_id) {
    return '/me/warnings';
  }

  if (row.complaint_id) {
    return `/me/complaints/${row.complaint_id}`;
  }

  if (row.order_id) {
    return `/orders/${row.order_id}`;
  }

  if (row.invitation_id) {
    return '/me/invitations';
  }

  if (row.proposal_id) {
    return row.event_type === 'PROPOSAL_CREATED' ? `/projects/${row.project_id}` : '/me/proposals';
  }

  if (row.project_id) {
    return `/projects/${row.project_id}`;
  }

  return null;
}

const commentEventTypes = new Set([
  'ORDER_COMPLETED',
  'REVISION_REQUESTED',
  'ORDER_CANCELLED',
  'DEADLINE_REQUESTED',
  'DEADLINE_DECIDED',
]);

function getNotificationContext(row) {
  if (row.moderation_action_id) {
    return { kind: 'warning', title: null };
  }

  if (row.complaint_id) {
    return { kind: 'complaint', title: row.complaint_reason ?? null };
  }

  if (row.order_id) {
    return { kind: 'order', title: row.order_title ?? null };
  }

  if (row.invitation_id) {
    return { kind: 'invitation', title: row.project_title ?? null };
  }

  if (row.proposal_id) {
    return {
      kind: row.event_type === 'PROPOSAL_CREATED' ? 'project' : 'proposal',
      title: row.project_title ?? null,
    };
  }

  if (row.project_id) {
    return { kind: 'project', title: row.project_title ?? null };
  }

  return null;
}

function getNotificationComment(row) {
  if (!commentEventTypes.has(row.event_type)) {
    return undefined;
  }

  if (row.event_type === 'DEADLINE_DECIDED' && row.metadata?.status === 'DEADLINE_EXPIRED') {
    return undefined;
  }

  const reason = typeof row.metadata?.reason === 'string' ? row.metadata.reason.trim() : '';

  return reason || undefined;
}

function toNotificationDto(row) {
  const href = getNotificationHref(row);
  const context = getNotificationContext(row);
  const comment = getNotificationComment(row);

  const outcome =
    row.event_type === 'DEADLINE_DECIDED' &&
    ['DEADLINE_APPROVED', 'DEADLINE_REJECTED', 'DEADLINE_EXPIRED'].includes(row.metadata?.status)
      ? row.metadata.status
      : undefined;

  return {
    id: row.id,
    type: row.event_type,
    ...(outcome ? { outcome } : {}),
    message: row.message,
    ...(comment ? { comment } : {}),
    ...(context ? { context } : {}),
    createdAt: new Date(row.created_at).toISOString(),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    href,
  };
}

export function createNotificationService({ repository, realtime = null }) {
  return {
    // метод получения своих уведомлений с количеством непрочитанных
    async list(actor, query) {
      requireActiveUser(actor);

      const result = await repository.list(actor.id, query);

      return {
        items: result.items.map(toNotificationDto),
        total: result.total,
        unreadCount: result.unread_count,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    // метод получения количества непрочитанных уведомлений
    async unread(actor) {
      requireActiveUser(actor);

      return { unreadCount: await repository.unread(actor.id) };
    },

    // метод отметки одного собственного уведомления как прочитанного
    async markRead(actor, id) {
      requireActiveUser(actor);

      const row = await repository.markRead(actor.id, id);

      if (!row) {
        throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Уведомление не найдено');
      }

      realtime?.emitToUser(actor.id, 'data.changed', { scopes: ['notifications'] });

      return { id: row.id, readAt: row.read_at };
    },

    // метод отметки всех собственных уведомлений как прочитанных
    async markAllRead(actor) {
      requireActiveUser(actor);

      const updated = await repository.markAllRead(actor.id);

      realtime?.emitToUser(actor.id, 'data.changed', { scopes: ['notifications'] });

      return { updated };
    },
  };
}
