import { workspaceService } from '../services/workspace.service.js';
import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';

export const workspaceController = Object.freeze({
  create: asyncHandler(async (req, res) =>
    ApiResponse.created(res, await workspaceService.create(req.user.id, req.validated.body)),
  ),
  list: asyncHandler(async (req, res) =>
    ApiResponse.ok(res, { items: await workspaceService.listForUser(req.user.id) }),
  ),
  get: asyncHandler(async (req, res) => ApiResponse.ok(res, await workspaceService.get(getTenant(req)))),
  update: asyncHandler(async (req, res) =>
    ApiResponse.ok(res, await workspaceService.update(getTenant(req), req.validated.body)),
  ),
  listMembers: asyncHandler(async (req, res) =>
    ApiResponse.ok(res, { items: await workspaceService.listMembers(getTenant(req)) }),
  ),
  addMember: asyncHandler(async (req, res) =>
    ApiResponse.created(res, await workspaceService.addMember(getTenant(req), req.validated.body)),
  ),
  updateMember: asyncHandler(async (req, res) =>
    ApiResponse.ok(
      res,
      await workspaceService.setMemberRole(getTenant(req), req.params.userId, req.validated.body.role),
    ),
  ),
  removeMember: asyncHandler(async (req, res) =>
    ApiResponse.ok(res, await workspaceService.setMemberRole(getTenant(req), req.params.userId, null)),
  ),
});
