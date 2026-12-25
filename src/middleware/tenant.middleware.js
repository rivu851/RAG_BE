import { asyncHandler } from '../utils/asyncHandler.js';
import { createTenantContext } from '../utils/tenantContext.js';
import { findMembership } from '../repositories/membership.repository.js';
import { Workspace } from '../models/Workspace.js';
import { isValidObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Resolves :workspaceId through the signed-in user's MEMBERSHIP and sets req.tenant. A workspace the user does not belong
 * to answers exactly like one that does not exist.
 */
export const resolveTenant = () =>
  asyncHandler(async (req, _res, next) => {
    if (!req.user) throw ApiError.unauthenticated();
    const { workspaceId } = req.params;
    if (!isValidObjectId(workspaceId)) throw ApiError.notFound('Workspace not found');
    const membership = await findMembership(workspaceId, req.user.id);
    const workspace = membership && (await Workspace.findById(workspaceId).lean());
    if (!workspace || workspace.status !== 'ACTIVE') throw ApiError.notFound('Workspace not found');
    req.tenant = createTenantContext({ workspaceId, userId: req.user.id, role: membership.role });
    next();
  });
