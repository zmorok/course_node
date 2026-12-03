import { databaseNow, newest, page } from './database-tools.js';

export function createNotificationRepository(database) {
  return {
    // метод получения страницы уведомлений пользователя со счетчиком непрочитанных
    async list(recipientId, query) {
      const where = {
        recipient_id: recipientId,
        ...(query.read === 'unread'
          ? { read_at: null }
          : query.read === 'read'
            ? { read_at: { not: null } }
            : {}),
      };

      const paged = await page(database, 'notifications', query, { where, orderBy: newest });
      const orderIds = [...new Set(paged.items.map((row) => row.order_id).filter(Boolean))];
      const projectIds = [
        ...new Set(
          paged.items.filter((row) => !row.order_id && row.project_id).map((row) => row.project_id),
        ),
      ];
      const complaintIds = [...new Set(paged.items.map((row) => row.complaint_id).filter(Boolean))];
      const [orders, projects, complaints, unread_count] = await Promise.all([
        orderIds.length
          ? database.orders.findMany({
              where: { id: { in: orderIds } },
              select: { id: true, title_snapshot: true },
            })
          : [],
        projectIds.length
          ? database.projects.findMany({
              where: { id: { in: projectIds } },
              select: { id: true, title: true },
            })
          : [],
        complaintIds.length
          ? database.complaints.findMany({
              where: { id: { in: complaintIds }, reporter_id: recipientId },
              select: { id: true, reason: true },
            })
          : [],
        this.unread(recipientId),
      ]);
      const orderTitles = new Map(orders.map((row) => [row.id, row.title_snapshot]));
      const projectTitles = new Map(projects.map((row) => [row.id, row.title]));
      const complaintReasons = new Map(complaints.map((row) => [row.id, row.reason]));

      return {
        total: paged.total,
        items: paged.items.map((row) => ({
          ...row,
          ...(row.order_id && orderTitles.has(row.order_id)
            ? { order_title: orderTitles.get(row.order_id) }
            : {}),
          ...(row.project_id && projectTitles.has(row.project_id)
            ? { project_title: projectTitles.get(row.project_id) }
            : {}),
          ...(row.complaint_id && complaintReasons.has(row.complaint_id)
            ? { complaint_reason: complaintReasons.get(row.complaint_id) }
            : {}),
        })),
        unread_count,
      };
    },

    // метод подсчета непрочитанных уведомлений пользователя
    unread: (recipientId) =>
      database.notifications.count({ where: { recipient_id: recipientId, read_at: null } }),

    // метод отметки собственного уведомления как прочитанного с сохранением первой даты
    async markRead(recipientId, id) {
      await database.notifications.updateMany({
        where: { id, recipient_id: recipientId, read_at: null },
        data: { read_at: await databaseNow(database) },
      });

      return database.notifications.findFirst({
        where: { id, recipient_id: recipientId },
        select: { id: true, read_at: true },
      });
    },

    // метод отметки всех непрочитанных уведомлений пользователя как прочитанных
    async markAllRead(recipientId) {
      return (
        await database.notifications.updateMany({
          where: { recipient_id: recipientId, read_at: null },
          data: { read_at: await databaseNow(database) },
        })
      ).count;
    },
  };
}
