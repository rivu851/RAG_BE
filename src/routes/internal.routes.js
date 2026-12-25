import { Router } from 'express';
import { internalAuth, internalTenantClaim } from '../middleware/internalAuth.middleware.js';
import { internalController } from '../controllers/internal.controller.js';
import { CALLBACKS } from '../integrations/ai/ai.contracts.js';

/**
 * Mounted at "/" so the paths match the AI contract EXACTLY (/internal/ai/...; no /api/v1 prefix). Order: token auth first, then
 * tenant-header parsing (claims only), then the handler. Not part of the public OpenAPI document and never exposed to browsers
 * (block `/internal` at the edge/ingress).
 */
export function createInternalRoutes(config) {
  const router = Router();
  router.use('/internal', internalAuth(config));
  for (const cb of CALLBACKS) {
    const handlers = [
      ...(cb.tenantHeaders ? [internalTenantClaim({ required: true })] : []),
      internalController[cb.key],
    ];
    router[cb.method.toLowerCase()](cb.path, ...handlers);
  }
  return router;
}
