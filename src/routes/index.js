import { Router } from 'express';
import { createHealthRoutes } from './health.routes.js';
import { createAuthRouter } from './auth.routes.js';
import { createWorkspaceRouter } from './workspace.routes.js';
import { createPublicWidgetRouter } from './widget.routes.js';

/**
 * The other business routers are still empty scaffolds and are deliberately not mounted, so unfinished functionality is
 * unreachable (404) rather than half-working.
 */
export function createApiRouter({ config, healthController, deps }) {
  const api = Router();
  api.use('/health', createHealthRoutes(healthController));
  api.use('/auth', createAuthRouter(config));
  api.use('/workspaces', createWorkspaceRouter(config, deps));
  api.use('/widget', createPublicWidgetRouter(deps, deps.widgetLimits));
  return api;
}
