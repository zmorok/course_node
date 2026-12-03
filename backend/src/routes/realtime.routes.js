import { Router } from 'express';

import { createRateLimit } from '../utils/rate-limit.js';

import { authMiddleware } from '../middleware/auth.js';

import { createRealtimeController } from '../controllers/realtime.controller.js';

export function createRealtimeRouter(service, authService) {
  const router = Router();
  const controller = createRealtimeController(service);
  const streamRateLimit = createRateLimit(1, 60);

  router.get('/events', authMiddleware(authService), streamRateLimit, controller.stream);

  return router;
}
