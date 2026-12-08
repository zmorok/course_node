import { AppError } from '../utils/app-error.js';
import { requireAdmin } from './admin-policy.js';
import { hashPassword } from '../utils/password.js';

const missing = () => new AppError(404, 'USER_NOT_FOUND', 'Пользователь не найден');

export function createAdminAccountsService({
  repository,
  transaction,
  dto: toUserDto,
  fileService = null,
  realtime = null,
}) {
  // выполнение операции с аккаунтом в транзакции с повторной проверкой прав
  async function runAccountOperation(actor, id, operation) {
    requireAdmin(actor);

    try {
      return await transaction(async (transactionRepository) => {
        await transactionRepository.lockAccountChanges();

        const users = await transactionRepository.lockUsers(id ? [actor.id, id] : [actor.id]);

        requireAdmin(users.find((user) => user.id === actor.id));

        const target = id ? await transactionRepository.account(id) : null;

        if (id && (!target || target.deleted_at)) {
          throw missing();
        }

        return operation(transactionRepository, target);
      });
    } catch (error) {
      if (error.code === '23505') {
        throw new AppError(409, 'ACCOUNT_EXISTS', 'Email или имя пользователя уже заняты');
      }

      throw error;
    }
  }

  // проверка смены роли с защитой последнего администратора, собственной роли и активных связей
  async function canChangeRole(transactionRepository, actor, target, next) {
    if (target.role === next) {
      return;
    }

    if (target.role === 'ADMIN' && (await transactionRepository.activeAdmins()) <= 1) {
      throw new AppError(
        409,
        'LAST_ADMIN',
        'Нельзя удалить или понизить последнего администратора',
      );
    }

    if (actor.id === target.id) {
      throw new AppError(409, 'SELF_ROLE_CHANGE_FORBIDDEN', 'Нельзя изменить собственную роль');
    }

    const isBlocked =
      target.status === 'BLOCKED' &&
      (!target.blocked_until || new Date(target.blocked_until).getTime() > Date.now());

    if (next === 'ADMIN' && isBlocked) {
      throw new AppError(
        409,
        'ACCOUNT_BLOCKED',
        'Сначала снимите блокировку, прежде чем назначить администратором',
      );
    }

    if (await transactionRepository.accountInUse(target.id)) {
      throw new AppError(
        409,
        'ACCOUNT_IN_USE',
        'Сначала завершите активные заказы или рассмотрение назначенных жалоб',
      );
    }
  }

  return {
    // метод создания аккаунта администратором с хешированием пароля
    createUser: async (actor, input) => {
      const result = await runAccountOperation(actor, null, async (transactionRepository) => {
        const id = await transactionRepository.insertAccount(
          input,
          await hashPassword(input.password),
        );

        await transactionRepository.audit(actor.id, 'ADMIN_USER_CREATED', 'user', id, {
          role: input.role,
        });

        return { user: toUserDto(await transactionRepository.user(id)) };
      });

      realtime?.emitToAdmins('data.changed', {
        scopes: ['admin-users', 'admin-audit'],
        userId: result.user.id,
      });
      realtime?.emitToAll('data.changed', {
        scopes: ['freelancers', 'public-profile'],
        userId: result.user.id,
      });

      return result;
    },

    // метод изменения аккаунта с отзывом сессий при смене важных данных
    updateUser: async (actor, id, input) => {
      let revoked = false;

      const result = await runAccountOperation(actor, id, async (transactionRepository, target) => {
        if (input.role) {
          await canChangeRole(transactionRepository, actor, target, input.role);
        }

        const before = toUserDto(await transactionRepository.user(id));
        const { newPassword, ...patch } = input;

        if (newPassword) {
          patch.passwordHash = await hashPassword(newPassword);
        }

        await transactionRepository.patchAccount(id, patch);

        if (
          newPassword ||
          (patch.role && patch.role !== target.role) ||
          (patch.email && patch.email.toLowerCase() !== target.email.toLowerCase())
        ) {
          await transactionRepository.revokeSessions(id);
          revoked = true;
        }

        const after = toUserDto(await transactionRepository.user(id));

        await transactionRepository.audit(
          actor.id,
          'ADMIN_USER_UPDATED',
          'user',
          id,
          {
            fields: Object.keys(input).filter((key) => key !== 'newPassword'),
            passwordReset: Boolean(newPassword),
          },
          { oldData: before, newData: after },
        );

        return { user: after };
      });

      if (revoked) {
        realtime?.emitSessionRevoked(id, {
          code: 'SESSION_REVOKED',
          message: 'Данные аккаунта изменены администратором. Войдите снова',
        });
      } else {
        realtime?.emitToUser(id, 'data.changed', { scopes: ['profile'] });
      }

      realtime?.emitToAdmins('data.changed', {
        scopes: ['admin-users', 'admin-audit'],
        userId: id,
      });
      realtime?.emitToAll('data.changed', {
        scopes: ['freelancers', 'public-profile'],
        userId: id,
      });

      return result;
    },

    // метод удаления аккаунта с защитой последнего администратора, себя и активных связей
    deleteUser: async (actor, id, input) => {
      const result = await runAccountOperation(actor, id, async (transactionRepository, target) => {
        if (target.role === 'ADMIN' && (await transactionRepository.activeAdmins()) <= 1) {
          throw new AppError(409, 'LAST_ADMIN', 'Нельзя удалить последнего администратора');
        }

        if (actor.id === id) {
          throw new AppError(409, 'SELF_DELETE_FORBIDDEN', 'Нельзя удалить собственный аккаунт');
        }

        if (await transactionRepository.accountInUse(id)) {
          throw new AppError(
            409,
            'ACCOUNT_IN_USE',
            'Сначала завершите активные заказы или рассмотрение назначенных жалоб',
          );
        }

        await transactionRepository.deleteAccount(id, actor.id, input.reason);
        await transactionRepository.revokeSessions(id);
        await transactionRepository.audit(actor.id, 'ADMIN_USER_DELETED', 'user', id, {
          reason: input.reason,
        });

        return { removed: true };
      });

      await fileService?.drainDeletes();

      realtime?.emitSessionRevoked(id, {
        code: 'ACCOUNT_DELETED',
        message: 'Аккаунт удален администратором',
      });
      realtime?.emitToAdmins('data.changed', {
        scopes: ['admin-users', 'admin-audit'],
        userId: id,
      });
      realtime?.emitToAll('data.changed', {
        scopes: ['freelancers', 'public-profile'],
        userId: id,
      });

      return result;
    },
  };
}
