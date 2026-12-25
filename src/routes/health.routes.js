import { Router } from 'express';

/** Mounted at the root (/health…) and at /api/v1/health by routes/index.js. */
export function createHealthRoutes(controller) {
  const router = Router();
  router.get('/', controller.root);
  router.get('/live', controller.live);
  router.get('/ready', controller.ready);
  return router;
}
