import { Router } from 'express';

import { asyncHandler } from '../utils/async-handler.js';
import { createRateLimit } from '../utils/rate-limit.js';

import {
  notificationQuery,
  notificationParams,
  notificationEmpty,
  notificationEmptyQuery,
} from '../validators/notifications.js';

import { authMiddleware, authCsrf } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

import { createNotificationController } from '../controllers/notification.controller.js';

export function createNotificationRouter(service, authService) {
  const router = Router();
  const controller = createNotificationController(service);
  const authenticate = authMiddleware(authService);
  const writeRateLimit = createRateLimit(1, 300);

  router.get(
    '/me/notifications',
    authenticate,
    validate(notificationQuery, 'query'),
    asyncHandler(controller.list),
  );

  router.get(
    '/me/notifications/unread',
    authenticate,
    validate(notificationEmptyQuery, 'query'),
    asyncHandler(controller.unread),
  );

  router.post(
    '/me/notifications/read-all',
    authenticate,
    authCsrf,
    writeRateLimit,
    validate(notificationEmptyQuery, 'query'),
    validate(notificationEmpty),
    asyncHandler(controller.markAllRead),
  );

  router.post(
    '/me/notifications/:notificationId/read',
    authenticate,
    authCsrf,
    writeRateLimit,
    validate(notificationParams, 'params'),
    validate(notificationEmptyQuery, 'query'),
    validate(notificationEmpty),
    asyncHandler(controller.markRead),
  );

  return router;
}
