import { AppError, ValidationError } from '../utils/app-error.js';
import { requireFileActor } from './file.service.js';
import { activeClient, sourceDto } from './source-dto.js';
import { recordInvitationChange } from './invitation-events.js';
import { recordProposalChange } from './proposal-events.js';

const missing = () => new AppError(404, 'INVITATION_NOT_FOUND', 'Приглашение не найдено');

function toInvitationDto(row, actor) {
  const value = sourceDto(row);

  return {
    ...value,
    expiresAt: row.expires_at,
    canRespond:
      actor.id === row.freelancer_id &&
      row.status === 'PENDING' &&
      !value.expired &&
      row.project_status === 'OPEN',
  };
}

export function createInvitationService({
  repository,
  transaction,
  assignmentService,
  realtime = null,
}) {
  // закрытие просроченных приглашений и откликов с аудитом и уведомлениями
  async function expirePendingSources(transactionRepository, proposalRepository, projectId) {
    const rows = await transactionRepository.expire(projectId);

    for (const row of rows) {
      await recordInvitationChange(transactionRepository, row, null, 'EXPIRED', row.closure_reason);
    }
    for (const row of await proposalRepository.expire(projectId)) {
      await recordProposalChange(proposalRepository, row, null, 'REJECTED', 'TERMS_EXPIRED');
    }

    return rows.map((row) => row.id);
  }

  // выполнение транзакции с обработкой конфликта и ошибки после ее фиксации
  async function runInvitationTransaction(operation) {
    try {
      const result = await transaction(operation);

      if (result?.error) {
        throw result.error;
      }

      return result;
    } catch (error) {
      if (error.code === '23505') {
        throw new AppError(
          409,
          'INVITATION_CONFLICT',
          'Ожидающее приглашение или заказ уже существует',
        );
      }

      throw error;
    }
  }

  // принятие или отклонение приглашения после проверки прав и актуальности условий
  async function decideInvitation(actor, id, kind, reason) {
    const context = await repository.context(id);

    if (!context || context.freelancer_id !== actor.id) {
      throw missing();
    }

    const result = await runInvitationTransaction(
      async (transactionRepository, assignmentRepository, proposalRepository) => {
        const users = await transactionRepository.lockUsers([
          context.customer_id,
          context.freelancer_id,
        ]);

        requireFileActor(users.find((user) => user.id === actor.id));

        const project = await transactionRepository.lockProject(context.project_id);
        const source = await transactionRepository.lockInvitation(id);

        if (
          !project ||
          !source ||
          source.customer_id !== context.customer_id ||
          source.freelancer_id !== actor.id ||
          source.project_id !== project.id
        ) {
          throw missing();
        }

        if (source.status !== 'PENDING') {
          throw new AppError(
            409,
            'INVITATION_STATE_CONFLICT',
            'Приглашение уже рассмотрено или закрыто',
          );
        }

        if (project.status !== 'OPEN') {
          throw new AppError(409, 'PROJECT_NOT_OPEN', 'Проект уже недоступен для приглашения');
        }

        if (
          kind === 'accept' &&
          !activeClient(users.find((user) => user.id === source.customer_id))
        ) {
          throw new AppError(
            409,
            'COUNTERPARTY_UNAVAILABLE',
            'Заказчик сейчас недоступен для назначения',
          );
        }

        if (
          (
            await expirePendingSources(transactionRepository, proposalRepository, project.id)
          ).includes(id)
        ) {
          return {
            error: new AppError(
              409,
              'INVITATION_EXPIRED',
              'Срок приглашения или предложенные условия истекли',
            ),
          };
        }

        const current = await transactionRepository.lockInvitation(id);

        if (kind === 'accept') {
          await assignmentService.acceptInvitation({
            project,
            invitation: current,
            actor,
            invitations: transactionRepository,
            proposals: proposalRepository,
            assignments: assignmentRepository,
          });
        } else {
          await transactionRepository.decide(id, 'DECLINED', reason);
          await recordInvitationChange(
            transactionRepository,
            current,
            actor.id,
            'DECLINED',
            reason,
          );
        }

        return toInvitationDto(await transactionRepository.find(id, actor.id), actor);
      },
    );

    if (kind === 'decline') {
      realtime?.emitToUser(result.customer.id, 'notification.created', {
        type: 'INVITATION_STATUS_CHANGED',
        message: 'Статус приглашения изменен',
        href: `/projects/${result.project.id}`,
      });
      realtime?.emitToUsers([result.customer.id, result.freelancer.id], 'data.changed', {
        scopes: ['notifications', 'invitations'],
        projectId: result.project.id,
      });
    } else {
      realtime?.emitToUser(result.customer.id, 'notification.created', {
        type: 'ORDER_CREATED',
        message: 'Создан заказ по согласованному предложению',
        href: result.order ? `/orders/${result.order.id}` : '/me/orders',
      });
      realtime?.emitToUsers([result.customer.id, result.freelancer.id], 'data.changed', {
        scopes: ['notifications', 'proposals', 'invitations', 'orders', 'projects'],
        projectId: result.project.id,
        orderId: result.order?.id ?? null,
      });
      realtime?.emitToAll('data.changed', { scopes: ['projects'], projectId: result.project.id });
      realtime?.emitToAdmins('data.changed', { scopes: ['admin-audit'] });
    }

    return result;
  }

  return {
    // метод получения собственных проектов, на которые можно пригласить исполнителя
    async availableProjects(actor, freelancerId) {
      requireFileActor(actor);

      if (actor.id === freelancerId) {
        throw new AppError(403, 'SELF_INVITATION', 'Нельзя пригласить себя');
      }

      if (!(await repository.candidate(freelancerId))) {
        throw new AppError(404, 'PROFILE_NOT_FOUND', 'Профиль не найден');
      }

      return (await repository.availableProjects(actor.id, freelancerId)).map((row) => ({
        id: row.id,
        title: row.title,
        budget: row.budget,
        desiredDeadlineAt: row.desired_deadline_at,
      }));
    },

    // метод приглашения исполнителя на свой открытый проект с проверкой срока и дубликатов
    async create(actor, projectId, input) {
      const context = await repository.projectContext(projectId);

      if (!context || context.customer_id !== actor.id) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Проект не найден');
      }

      if (actor.id === input.freelancerId) {
        throw new AppError(403, 'SELF_INVITATION', 'Нельзя пригласить себя');
      }

      const result = await runInvitationTransaction(
        async (transactionRepository, assignmentRepository, proposalRepository) => {
          const users = await transactionRepository.lockUsers([actor.id, input.freelancerId]);

          requireFileActor(users.find((user) => user.id === actor.id));

          const project = await transactionRepository.lockProject(projectId);

          if (!project || project.customer_id !== actor.id) {
            throw new AppError(404, 'PROJECT_NOT_FOUND', 'Проект не найден');
          }

          if (!activeClient(users.find((user) => user.id === input.freelancerId))) {
            throw new AppError(404, 'PROFILE_NOT_FOUND', 'Профиль не найден');
          }

          if (project.status !== 'OPEN' || (await assignmentRepository.blockingOrder(project.id))) {
            throw new AppError(409, 'PROJECT_NOT_OPEN', 'Проект уже недоступен для приглашения');
          }

          const issues = [];

          for (const [field, value] of [
            ['offeredDeadlineAt', input.offeredDeadlineAt],
            ['expiresAt', input.expiresAt],
          ]) {
            if (value && new Date(value).getTime() <= Date.now()) {
              issues.push({ field: `body.${field}`, message: 'Укажите дату и время в будущем' });
            }
          }

          if (
            input.expiresAt &&
            input.offeredDeadlineAt &&
            new Date(input.expiresAt).getTime() > new Date(input.offeredDeadlineAt).getTime()
          ) {
            issues.push({
              field: 'body.expiresAt',
              message: 'Срок действия приглашения не может быть позже срока выполнения',
            });
          }

          if (issues.length) {
            throw new ValidationError(issues);
          }

          await expirePendingSources(transactionRepository, proposalRepository, project.id);

          if (await transactionRepository.pending(project.id, input.freelancerId)) {
            return {
              error: new AppError(
                409,
                'DUPLICATE_INVITATION',
                'Этот исполнитель уже получил ожидающее приглашение на проект',
              ),
            };
          }

          const id = await transactionRepository.create(project, input);
          const row = { id, project_id: project.id };

          await transactionRepository.audit(actor.id, 'INVITATION_CREATED', 'invitation', id, {
            projectId: project.id,
          });
          await transactionRepository.notify(
            input.freelancerId,
            'INVITATION_CREATED',
            row,
            'Вас пригласили выполнить проект',
          );

          return toInvitationDto(await transactionRepository.find(id, actor.id), actor);
        },
      );

      realtime?.emitToUser(input.freelancerId, 'notification.created', {
        type: 'INVITATION_CREATED',
        message: 'Вас пригласили выполнить проект',
        href: '/me/invitations',
      });
      realtime?.emitToUsers([result.customer.id, result.freelancer.id], 'data.changed', {
        scopes: ['notifications', 'invitations'],
        projectId: result.project.id,
      });

      return result;
    },

    // метод получения приглашения, доступного текущему участнику
    async get(actor, id) {
      requireFileActor(actor);

      const row = await repository.find(id, actor.id);

      if (!row) {
        throw missing();
      }

      return toInvitationDto(row, actor);
    },

    // метод получения отправленных или полученных приглашений по фильтрам
    async listOwn(actor, query) {
      requireFileActor(actor);

      const result = await repository.list(query, {
        [query.box === 'sent' ? 'customerId' : 'freelancerId']: actor.id,
        projectId: query.projectId,
      });

      return {
        ...result,
        items: result.items.map((row) => toInvitationDto(row, actor)),
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    // метод получения приглашений по собственному проекту
    async listProject(actor, projectId, query) {
      requireFileActor(actor);

      const project = await repository.projectContext(projectId);

      if (!project || project.customer_id !== actor.id) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Проект не найден');
      }

      const result = await repository.list(query, { projectId });

      return {
        ...result,
        items: result.items.map((row) => toInvitationDto(row, actor)),
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    // метод принятия приглашения с назначением исполнителя и созданием заказа
    accept: (actor, id) => decideInvitation(actor, id, 'accept'),

    // метод отклонения приглашения с указанием причины
    decline: (actor, id, reason) => decideInvitation(actor, id, 'decline', reason),
  };
}
