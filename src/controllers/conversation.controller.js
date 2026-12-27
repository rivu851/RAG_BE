import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { parsePagination, paginationMeta } from '../utils/pagination.js';
import { pipeSseToResponse } from '../integrations/ai/ai.stream.js';

/** Aborts the AI request if the browser goes away. */
function abortOnClose(res) {
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  return controller;
}

export const createConversationController = (service) =>
  Object.freeze({
    send: asyncHandler(async (req, res) => {
      const { signal } = abortOnClose(res);
      const answer = await service.send(getTenant(req), req.params.assistantId, req.validated.body, {
        requestId: req.id,
        signal,
      });
      return ApiResponse.ok(res, answer);
    }),
    stream: asyncHandler(async (req, res) => {
      const abortController = abortOnClose(res);
      const events = await service.stream(getTenant(req), req.params.assistantId, req.validated.body, {
        requestId: req.id,
        signal: abortController.signal,
      });
      await pipeSseToResponse(res, events, { abortController, requestId: req.id });
    }),
    list: asyncHandler(async (req, res) => {
      const page = parsePagination(req.query);
      const { items, total } = await service.list(getTenant(req), req.params.assistantId, page);
      return ApiResponse.ok(res, { items, pagination: paginationMeta(page, total) });
    }),
    messages: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await service.messages(getTenant(req), req.params.assistantId, req.params.id)),
    ),
    rename: asyncHandler(async (req, res) =>
      ApiResponse.ok(
        res,
        await service.rename(getTenant(req), req.params.assistantId, req.params.id, req.validated.body),
      ),
    ),
    remove: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await service.remove(getTenant(req), req.params.assistantId, req.params.id)),
    ),
  });
