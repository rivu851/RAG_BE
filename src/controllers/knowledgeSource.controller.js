import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { parsePagination, paginationMeta } from '../utils/pagination.js';

export const createKnowledgeSourceController = (service) =>
  Object.freeze({
    list: asyncHandler(async (req, res) => {
      const page = parsePagination(req.query);
      const { items, total } = await service.list(getTenant(req), req.params.assistantId, page, req.id);
      return ApiResponse.ok(res, { items, pagination: paginationMeta(page, total) });
    }),
    get: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await service.get(getTenant(req), req.params.assistantId, req.params.id, req.id)),
    ),
    create: asyncHandler(async (req, res) =>
      ApiResponse.created(
        res,
        await service.create(getTenant(req), req.params.assistantId, req.validated.body, req.id),
      ),
    ),
    sync: asyncHandler(async (req, res) =>
      ApiResponse.ok(
        res,
        await service.sync(getTenant(req), req.params.assistantId, req.params.id, req.id),
        'Processing started',
        202,
      ),
    ),
    remove: asyncHandler(async (req, res) =>
      ApiResponse.ok(
        res,
        await service.remove(getTenant(req), req.params.assistantId, req.params.id, req.id),
      ),
    ),
  });
