import { ApiError } from './ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { toObjectId } from './ids.js';

const BRAND = Symbol('ragbot.tenantContext');

/**
 * A TenantContext is the ONLY accepted proof of a trusted workspace. It must be created by server-side code after the
 * caller's membership/authorization was verified. It is branded so a plain object (e.g. parsed from req.body or a header)
 * can never be passed off as one.
 */
export function createTenantContext({
  workspaceId,
  userId = null,
  role = null,
  assistantId = null,
  knowledgeBaseId = null,
}) {
  const ctx = {
    workspaceId: toObjectId(workspaceId, 'workspaceId'),
    userId: userId ? toObjectId(userId, 'userId') : null,
    role,
    assistantId: assistantId ? toObjectId(assistantId, 'assistantId') : null,
    knowledgeBaseId: knowledgeBaseId ? toObjectId(knowledgeBaseId, 'knowledgeBaseId') : null,
  };
  Object.defineProperty(ctx, BRAND, { value: true });
  return Object.freeze(ctx);
}
export const isTenantContext = (v) => Boolean(v && v[BRAND] === true);

export function assertTenantContext(ctx) {
  if (!isTenantContext(ctx))
    throw new ApiError(500, ERROR_CODES.TENANT_VIOLATION, 'A trusted tenant context is required', {
      expose: false,
    });
  return ctx;
}

/** Request-scoped accessor. Phase 2's tenant middleware will set req.tenant after membership verification. */
export const getTenant = (req) => assertTenantContext(req.tenant);
