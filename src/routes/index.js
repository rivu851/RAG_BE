import { Router } from 'express';
import { createHealthRoutes } from './health.routes.js';

/**
 * Phase 1 mounts ONLY health. The business routers (auth, workspace, assistant, …) exist as empty scaffolds and are
 * deliberately not mounted, so unfinished functionality is unreachable (404) rather than half-working.
 */
export function createApiRouter({ healthController }) {
  const api = Router();
  api.use('/health', createHealthRoutes(healthController));
  return api;
}
