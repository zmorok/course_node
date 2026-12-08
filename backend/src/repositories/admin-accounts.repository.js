import { createAuthRepository } from './auth.repository.js';
import { createFileRepository } from './file.repository.js';
import {
  lockAccountChanges,
  databaseNow,
  fields,
  activeUser,
  activeStatuses,
} from './database-tools.js';

const account = {
  email: 'email',
  username: 'username',
  role: 'role',
  passwordHash: 'password_hash',
};
const profile = {
  firstName: 'first_name',
  lastName: 'last_name',
  middleName: 'middle_name',
  gender: 'gender',
  phone: 'phone',
  headline: 'headline',
  description: 'description',
  city: 'city',
  country: 'country',
};

export function createAdminAccountsRepository(database) {
  return {
    // метод блокировки параллельных административных изменений аккаунтов
    lockAccountChanges: () => lockAccountChanges(database),

    // метод получения записи аккаунта по идентификатору
    account: (id) => database.users.findUnique({ where: { id } }),

    // метод подсчета неудаленных администраторов без действующей блокировки
    async activeAdmins() {
      return database.users.count({
        where: { role: 'ADMIN', deleted_at: null, ...activeUser(await databaseNow(database)) },
      });
    },

    // метод проверки участия аккаунта в активных заказах или рассмотрении жалоб
    async accountInUse(id) {
      return (
        Boolean(
          await database.orders.findFirst({
            where: {
              OR: [{ customer_id: id }, { freelancer_id: id }],
              status: { in: activeStatuses },
            },
            select: { id: true },
          }),
        ) ||
        Boolean(
          await database.complaints.findFirst({
            where: {
              status: 'IN_REVIEW',
              OR: [{ assigned_admin_id: id }, { target_id: id }, { reporter_id: id }],
            },
            select: { id: true },
          }),
        )
      );
    },

    // метод создания аккаунта с профилем и применения административных настроек
    async insertAccount(input, passwordHash) {
      const user = await createAuthRepository(database).createUser({ ...input, passwordHash });

      await this.patchAccount(user.id, input);

      return user.id;
    },

    // метод изменения только разрешенных полей аккаунта и профиля
    async patchAccount(id, input) {
      const userData = fields(input, account),
        profileData = fields(input, profile);

      if (Object.keys(userData).length)
        await database.users.updateMany({ where: { id }, data: userData });

      if (Object.keys(profileData).length)
        await database.profiles.updateMany({ where: { user_id: id }, data: profileData });
    },

    // метод обезличивания и пометки аккаунта как удаленного с закрытием открытых предложений и проектов
    async deleteAccount(id, actorId, reason) {
      const now = await databaseNow(database);
      const files = createFileRepository(database);
      const avatarFileId = await files.avatar(id);
      const openProjects = await database.projects.findMany({
        where: { customer_id: id, status: 'OPEN' },
        select: { id: true },
      });
      const openProjectIds = openProjects.map((project) => project.id);

      if (openProjectIds.length) {
        await database.proposals.updateMany({
          where: { project_id: { in: openProjectIds }, status: 'PENDING' },
          data: { status: 'REJECTED', decided_at: now, closure_reason: 'PROJECT_CANCELLED' },
        });
        await database.project_invitations.updateMany({
          where: { project_id: { in: openProjectIds }, status: 'PENDING' },
          data: { status: 'EXPIRED', decided_at: now, closure_reason: 'PROJECT_CANCELLED' },
        });
        await database.projects.updateMany({
          where: { id: { in: openProjectIds }, status: 'OPEN' },
          data: {
            status: 'CANCELLED',
            cancelled_at: now,
            cancellation_reason: 'Аккаунт заказчика удален администратором',
          },
        });
      }

      await database.proposals.updateMany({
        where: { freelancer_id: id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', decided_at: now, closure_reason: 'ACCOUNT_DELETED' },
      });
      await database.project_invitations.updateMany({
        where: { freelancer_id: id, status: 'PENDING' },
        data: { status: 'EXPIRED', decided_at: now, closure_reason: 'ACCOUNT_DELETED' },
      });

      await database.users.updateMany({
        where: { id },
        data: {
          deleted_at: now,
          email: 'deleted-' + id + '@example.invalid',
          username: 'deleted_' + id.replaceAll('-', ''),
          status: 'BLOCKED',
          blocked_by: actorId,
          blocked_at: now,
          blocked_until: null,
          block_reason: reason,
        },
      });
      await database.profiles.updateMany({
        where: { user_id: id },
        data: {
          first_name: 'Удаленный',
          last_name: 'пользователь',
          middle_name: null,
          gender: null,
          phone: null,
          headline: '',
          description: '',
          city: null,
          country: null,
        },
      });

      if (avatarFileId) {
        await files.setAvatar(id, null);
        await files.markUnusedDeleted([avatarFileId]);
      }
    },
  };
}
