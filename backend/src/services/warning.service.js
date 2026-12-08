import { AppError, ValidationError } from '../utils/app-error.js';
import { requireFileActor } from './file.service.js';
import { requireAdmin } from './admin-policy.js';

export function createWarningService({ repository, transaction, realtime = null }) {
  return {
    // метод получения предупреждений и блокировок текущего клиента по фильтрам
    async list(actor, query) {
      requireFileActor(actor);

      const data = await repository.list(actor.id, query);

      return {
        ...data,
        items: data.items.map((row) => ({
          id: row.moderation_action_id,
          warningId: row.warning_id,
          type: row.action_type,
          message: row.message ?? row.reason,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          complaintId: row.complaint_id,
          admin: { firstName: row.first_name, lastName: row.last_name },
        })),
        page: query.page,
        pageSize: query.pageSize,
        type: query.type ?? null,
      };
    },

    // метод выдачи предупреждения клиенту администратором с аудитом и уведомлением
    async issue(actor, targetId, input) {
      requireAdmin(actor);

      const result = await transaction(async (transactionRepository) => {
        const users = await transactionRepository.lockUsers([actor.id, targetId]);

        requireAdmin(users.find((user) => user.id === actor.id));

        const target = users.find((user) => user.id === targetId);

        if (!target || target.deleted_at || target.role !== 'CLIENT') {
          throw new AppError(404, 'USER_NOT_FOUND', 'Клиент не найден');
        }

        if (input.expiresAt && new Date(input.expiresAt).getTime() <= Date.now()) {
          throw new ValidationError([
            { field: 'body.expiresAt', message: 'Укажите будущий срок предупреждения' },
          ]);
        }

        const created = await transactionRepository.create(actor.id, targetId, input);

        await transactionRepository.audit(
          actor.id,
          'WARNING_ISSUED',
          'moderation_action',
          created.actionId,
          { targetId, warningId: created.id },
        );
        await transactionRepository.notify(targetId, created.actionId);

        return created;
      });

      realtime?.emitToUser(targetId, 'notification.created', {
        type: 'MODERATION_ACTION',
        message: 'Вам выдано предупреждение администратора',
        href: '/me/warnings',
      });
      realtime?.emitToUser(targetId, 'data.changed', { scopes: ['notifications', 'warnings'] });
      realtime?.emitToAdmins('data.changed', {
        scopes: ['admin-users', 'admin-audit'],
        userId: targetId,
      });

      return result;
    },
  };
}
