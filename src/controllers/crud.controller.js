import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { parsePagination, paginationMeta } from '../utils/pagination.js';

/** list/get/create/update handlers over a tenant-scoped service. */
export const createCrudController = (service) =>
  Object.freeze({
    list: asyncHandler(async (req, res) => {
      const page = parsePagination(req.query);
      const { items, total } = await service.list(getTenant(req), page);
      return ApiResponse.ok(res, { items, pagination: paginationMeta(page, total) });
    }),
    get: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await service.get(getTenant(req), req.params.id)),
    ),
    create: asyncHandler(async (req, res) =>
      ApiResponse.created(res, await service.create(getTenant(req), req.validated.body)),
    ),
    update: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await service.update(getTenant(req), req.params.id, req.validated.body)),
    ),
  });
