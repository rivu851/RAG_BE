import { unansweredService } from '../services/unanswered.service.js';
import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { parsePagination, paginationMeta } from '../utils/pagination.js';

export const unansweredController = Object.freeze({
  list: asyncHandler(async (req, res) => {
    const page = parsePagination(req.validated.query);
    const { items, total } = await unansweredService.list(getTenant(req), req.params.assistantId, {
      ...page,
      status: req.validated.query.status,
    });
    return ApiResponse.ok(res, { items, pagination: paginationMeta(page, total) });
  }),
  update: asyncHandler(async (req, res) =>
    ApiResponse.ok(
      res,
      await unansweredService.setStatus(
        getTenant(req),
        req.params.assistantId,
        req.params.id,
        req.validated.body.status,
      ),
    ),
  ),
});
