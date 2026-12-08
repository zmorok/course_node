import { Prisma } from '@prisma/client';
import { auditEntry } from '../utils/audit-entry.js';
import { databaseNow, lockRows, page, newest, oldest, date } from './database-tools.js';

function importedEventTime(row) {
  const parsed = Date.parse(row.original_data?.createdAt ?? row.original_data?.changed_at);

  return Number.isFinite(parsed) ? parsed : new Date(row.imported_at).getTime();
}

export function createAuditRepository(database) {
  return {
    // метод блокировки строки аккаунта перед повторной проверкой прав администратора
    async lockAdmin(id) {
      await lockRows(database, 'users', [id]);

      return database.users.findUnique({ where: { id } });
    },

    // метод сохранения импортированных событий с пропуском дубликатов по хешу
    async importEntries(actorId, entries) {
      return (
        await database.audit_imported_entries.createMany({
          skipDuplicates: true,
          data: entries.map((entry) => ({
            digest: entry.digest,
            imported_by: actorId,
            original_data: entry.data,
          })),
        })
      ).count;
    },

    // метод получения страницы импортированных событий аудита с сортировкой по дате события и фильтрами
    async imported(query) {
      const from = query.createdFrom ? date(query.createdFrom).getTime() : null;
      const to = query.createdTo ? date(query.createdTo).getTime() : null;
      const search = query.search ? query.search.toLowerCase() : null;
      const order = query.sort === 'oldest' ? 1 : -1;

      const rows = (await database.audit_imported_entries.findMany())
        .filter((row) => {
          const data = row.original_data ?? {};
          const eventTime = importedEventTime(row);
          const entityType = data.entityType ?? data.table_name ?? null;
          const actorId = data.actor?.id ?? data.actorId ?? null;

          if (query.action && data.action !== query.action) return false;
          if (query.entityType && entityType !== query.entityType) return false;
          if (query.entityId && data.entityId !== query.entityId) return false;
          if (query.actorId && actorId !== query.actorId) return false;
          if (from !== null && eventTime < from) return false;
          if (to !== null && eventTime > to) return false;

          if (search) {
            const haystack = [
              data.actor?.username,
              data.actor?.firstName,
              data.actor?.lastName,
              data.action,
              data.entityType,
              data.table_name,
              data.entityId,
              data.proc_name,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();

            if (!haystack.includes(search)) return false;
          }

          return true;
        })
        .sort((left, right) => {
          const diff = importedEventTime(left) - importedEventTime(right);

          if (diff !== 0) return diff * order;

          const importedDiff =
            new Date(left.imported_at).getTime() - new Date(right.imported_at).getTime();

          if (importedDiff !== 0) return importedDiff * order;

          return String(left.id).localeCompare(String(right.id)) * order;
        });

      const pageNumber = query.page ?? 1;
      const pageSize = query.pageSize ?? 12;

      return {
        total: rows.length,
        items: rows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
      };
    },

    // метод сохранения события аудита с контекстом запроса и очищенными снимками данных
    async audit(...args) {
      const entry = auditEntry(...args);

      await database.audit_logs.create({
        data: {
          actor_id: entry.actorId,
          action: entry.action,
          entity_type: entry.entityType,
          entity_id: entry.entityId,
          metadata: JSON.parse(entry.metadata),
          old_data: entry.oldData ? JSON.parse(entry.oldData) : Prisma.DbNull,
          new_data: entry.newData ? JSON.parse(entry.newData) : Prisma.DbNull,
          ip_address: entry.ip,
          created_at: await databaseNow(database),
        },
      });
    },

    // метод поиска событий аудита с данными автора, фильтрами и пагинацией
    async list(query) {
      const where = {};

      for (const [key, column] of Object.entries({
        actorId: 'actor_id',
        action: 'action',
        entityType: 'entity_type',
        entityId: 'entity_id',
      }))
        if (query[key]) where[column] = query[key];

      if (query.createdFrom || query.createdTo)
        where.created_at = {
          gte: query.createdFrom ? date(query.createdFrom) : undefined,
          lte: query.createdTo ? date(query.createdTo) : undefined,
        };

      const options = {
        where,
        include: { actor: { include: { profile: true } } },
        orderBy: query.sort === 'oldest' ? oldest : newest,
      };

      const flatten = ({ actor, ...row }) => ({
        ...row,
        username: actor?.username ?? null,
        first_name: actor?.profile?.first_name ?? null,
        last_name: actor?.profile?.last_name ?? null,
      });

      if (query.search) {
        const rows = (await database.audit_logs.findMany(options))
          .map(flatten)
          .filter((row) =>
            [
              row.username,
              row.first_name,
              row.last_name,
              row.action,
              row.entity_type,
              row.entity_id,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
              .includes(query.search.toLowerCase()),
          );

        return {
          total: rows.length,
          items: rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
        };
      }

      const result = await page(database, 'audit_logs', query, options);

      return { ...result, items: result.items.map(flatten) };
    },
  };
}
