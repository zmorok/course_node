import { AppError } from '../utils/app-error.js';
import { requireFileActor } from './file.service.js';
import { orderMode } from './order-policy.js';

const missingOrder = () => new AppError(404, 'ORDER_NOT_FOUND', 'Заказ не найден');
const missingReview = () => new AppError(404, 'REVIEW_NOT_FOUND', 'Отзыв не найден');
const terminal = (order) => ['COMPLETED', 'CANCELLED'].includes(order.status);

function toReviewDto(row, isPublic = false) {
  return {
    id: row.id,
    rating: row.rating,
    text: row.text,
    files: row.files ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: { id: row.author_id, firstName: row.author_first_name, lastName: row.author_last_name },
    recipient: {
      id: row.recipient_id,
      firstName: row.recipient_first_name,
      lastName: row.recipient_last_name,
    },
    recipientMode: row.recipient_id === row.customer_id ? 'customer' : 'freelancer',
    projectTitle: row.project_title ?? null,
    order: {
      id: row.order_id,
      status: row.order_status,
      ...(isPublic ? {} : { title: row.title_snapshot }),
    },
    ...(isPublic ? {} : { deletedAt: row.deleted_at }),
  };
}

export function createReviewService({
  repository,
  transaction,
  fileService = null,
  realtime = null,
}) {
  // замена изображений отзыва с проверкой владельца и очисткой старых вложений
  async function replaceReviewAttachments(transactionRepository, actor, id, ids = []) {
    const before = (await transactionRepository.find(id)).files ?? [];
    const retained = before.map((file) => file.id);
    const rows = await transactionRepository.files.lockFiles(ids);

    if (rows.length !== ids.length || rows.some((file) => file.uploaded_by !== actor.id)) {
      throw new AppError(404, 'FILE_NOT_FOUND', 'Файл не найден');
    }

    for (const file of rows) {
      if (!file.mime_type.startsWith('image/')) {
        throw new AppError(422, 'REVIEW_IMAGE_REQUIRED', 'Для отзыва выберите изображение');
      }

      if (!retained.includes(file.id) && (await transactionRepository.files.used(file.id))) {
        throw new AppError(409, 'FILE_IN_USE', 'Файл уже используется');
      }
    }
    await transactionRepository.replaceFiles(id, ids);
    await transactionRepository.files.markUnusedDeleted(
      retained.filter((fileId) => !ids.includes(fileId)),
    );
  }

  // выполнение операции с отзывом в транзакции после проверки участников и статуса заказа
  async function runReviewOperation(actor, context, operation) {
    requireFileActor(actor);

    if (!orderMode(actor, context)) {
      throw missingOrder();
    }

    try {
      return await transaction(async (transactionRepository) => {
        const users = await transactionRepository.lockUsers([
          context.customer_id,
          context.freelancer_id,
        ]);

        requireFileActor(users.find((user) => user.id === actor.id));

        const project = await transactionRepository.lockProject(context.project_id);
        const order = await transactionRepository.lockOrder(context.order_id ?? context.id);

        if (
          !project ||
          !order ||
          !orderMode(actor, order) ||
          order.project_id !== context.project_id ||
          order.customer_id !== context.customer_id ||
          order.freelancer_id !== context.freelancer_id
        ) {
          throw missingOrder();
        }

        if (!terminal(order)) {
          throw new AppError(
            409,
            'REVIEW_ORDER_NOT_TERMINAL',
            'Отзыв доступен после завершения или отмены заказа',
          );
        }

        return operation(transactionRepository, order);
      });
    } catch (error) {
      if (error.code === '23505') {
        throw new AppError(
          409,
          'REVIEW_ALREADY_EXISTS',
          'Ваш отзыв по этому заказу уже существует. Измените или удалите его',
        );
      }

      throw error;
    }
  }

  // изменение собственного отзыва с проверкой вложений и записью аудита
  async function updateReview(actor, id, input) {
    requireFileActor(actor);

    const context = await repository.context(id);

    if (!context || context.author_id !== actor.id) {
      throw missingReview();
    }

    const result = await runReviewOperation(
      actor,
      context,
      async (transactionRepository, order) => {
        const row = await transactionRepository.lockOwn(order.id, actor.id);

        if (!row || row.id !== id) {
          throw missingReview();
        }

        await replaceReviewAttachments(transactionRepository, actor, id, input.fileIds);
        await transactionRepository.update(id, input);
        await transactionRepository.audit(actor.id, 'REVIEW_UPDATED', 'review', id, {
          orderId: order.id,
          rating: input.rating,
        });

        return toReviewDto(await transactionRepository.find(id));
      },
    );

    await fileService?.drainDeletes();

    realtime?.emitToUsers([result.author.id, result.recipient.id], 'data.changed', {
      scopes: ['reviews', 'orders'],
      orderId: result.order.id,
    });
    realtime?.emitToAll('data.changed', {
      scopes: ['public-reviews', 'public-profile', 'freelancers'],
      userId: result.recipient.id,
    });
    realtime?.emitToAdmins('data.changed', { scopes: ['admin-audit'] });

    return result;
  }

  // физическое удаление собственного отзыва с сохранением снимка в журнале аудита
  async function removeReview(actor, id) {
    requireFileActor(actor);

    const context = await repository.context(id);

    if (!context || context.author_id !== actor.id) {
      throw missingReview();
    }

    const result = await runReviewOperation(
      actor,
      context,
      async (transactionRepository, order) => {
        const row = await transactionRepository.lockOwn(order.id, actor.id);

        if (!row || row.id !== id) {
          throw missingReview();
        }

        const before = await transactionRepository.find(id);
        const fileIds = (before?.files ?? []).map((file) => file.id);

        await transactionRepository.remove(id);
        await transactionRepository.files.markUnusedDeleted(fileIds);
        await transactionRepository.audit(
          actor.id,
          'REVIEW_DELETED',
          'review',
          id,
          { orderId: order.id },
          {
            oldData: {
              orderId: order.id,
              authorId: before.author_id,
              recipientId: before.recipient_id,
              rating: before.rating,
              text: before.text,
              createdAt: before.created_at,
            },
          },
        );

        return {
          deleted: true,
          id,
          orderId: order.id,
          authorId: before.author_id,
          recipientId: before.recipient_id,
        };
      },
    );

    await fileService?.drainDeletes();

    realtime?.emitToUsers([result.authorId, result.recipientId], 'data.changed', {
      scopes: ['reviews', 'orders'],
      orderId: result.orderId,
    });
    realtime?.emitToAll('data.changed', {
      scopes: ['public-reviews', 'public-profile', 'freelancers'],
      userId: result.recipientId,
    });
    realtime?.emitToAdmins('data.changed', { scopes: ['admin-audit'] });

    return { deleted: true, id: result.id };
  }

  return {
    // метод создания отзыва о второй стороне завершенного или отмененного заказа
    async create(actor, orderId, input) {
      requireFileActor(actor);

      const context = await repository.orderContext(orderId);

      if (!context || !orderMode(actor, context)) {
        throw missingOrder();
      }

      const result = await runReviewOperation(
        actor,
        context,
        async (transactionRepository, order) => {
          if (await transactionRepository.lockOwn(order.id, actor.id)) {
            throw new AppError(
              409,
              'REVIEW_ALREADY_EXISTS',
              'Ваш отзыв по этому заказу уже существует. Измените или восстановите его',
            );
          }

          const recipientId =
            actor.id === order.customer_id ? order.freelancer_id : order.customer_id;
          const id = await transactionRepository.create(order, actor.id, recipientId, input);

          await replaceReviewAttachments(transactionRepository, actor, id, input.fileIds);
          await transactionRepository.audit(actor.id, 'REVIEW_CREATED', 'review', id, {
            orderId,
            recipientId,
            rating: input.rating,
          });

          return toReviewDto(await transactionRepository.find(id));
        },
      );

      await fileService?.drainDeletes();

      realtime?.emitToUsers([result.author.id, result.recipient.id], 'data.changed', {
        scopes: ['reviews', 'orders'],
        orderId,
      });
      realtime?.emitToAll('data.changed', {
        scopes: ['public-reviews', 'public-profile', 'freelancers'],
        userId: result.recipient.id,
      });
      realtime?.emitToAdmins('data.changed', { scopes: ['admin-audit'] });

      return result;
    },

    // метод получения отзывов по заказу и возможности оставить свой отзыв
    async order(actor, orderId) {
      requireFileActor(actor);

      const order = await repository.orderContext(orderId);

      if (!order || !orderMode(actor, order)) {
        throw missingOrder();
      }

      const rows = await repository.forOrder(orderId);
      const own = rows.find((row) => row.author_id === actor.id);

      return {
        items: terminal(order)
          ? rows.filter((row) => !row.deleted_at).map((row) => toReviewDto(row))
          : [],
        ownReview: own ? toReviewDto(own) : null,
        canReview: terminal(order) && !own,
        participantMode: orderMode(actor, order),
        recipientId: actor.id === order.customer_id ? order.freelancer_id : order.customer_id,
      };
    },

    // метод получения своих отправленных или полученных отзывов по фильтрам
    async own(actor, query) {
      requireFileActor(actor);

      const result = await repository.list(query, { actorId: actor.id });
      const { available, ...data } = result;

      return {
        ...data,
        items: data.items.map((row) => toReviewDto(row)),
        mode: query.mode,
        direction: query.direction,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    // метод получения публичных отзывов о пользователе
    async public(userId, query) {
      const result = await repository.list(query, { userId });

      if (!result.available) {
        throw new AppError(404, 'PROFILE_NOT_FOUND', 'Профиль не найден');
      }

      const { available, ...data } = result;

      return {
        ...data,
        items: data.items.map((row) => toReviewDto(row, true)),
        mode: query.mode,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    // метод изменения оценки, текста и изображений собственного отзыва
    update: (actor, id, input) => updateReview(actor, id, input),

    // метод физического удаления собственного отзыва с сохранением снимка в аудите
    remove: (actor, id) => removeReview(actor, id),
  };
}
