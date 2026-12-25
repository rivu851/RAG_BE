import { ApiError } from '../utils/ApiError.js';

/**
 * Phase 1 SCAFFOLD. Phase 2 resolves the workspace from the authenticated user's MEMBERSHIP (never from a client-supplied
 * workspaceId alone), then sets req.tenant = createTenantContext(...). Fails closed until then.
 */
export const resolveTenant = () => (_req, _res, next) =>
  next(ApiError.notImplemented('Tenant resolution is not implemented yet'));
