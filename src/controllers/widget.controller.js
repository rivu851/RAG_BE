import { widgetService, openWidget } from '../services/widget.service.js';
import { getTenant } from '../utils/tenantContext.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { pipeSseToResponse } from '../integrations/ai/ai.stream.js';

export const createWidgetController = (chat) =>
  Object.freeze({
    get: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await widgetService.get(getTenant(req), req.params.assistantId)),
    ),
    save: asyncHandler(async (req, res) =>
      ApiResponse.ok(
        res,
        await widgetService.save(getTenant(req), req.params.assistantId, req.validated.body),
      ),
    ),
    publicConfig: asyncHandler(async (req, res) =>
      ApiResponse.ok(res, await widgetService.publicConfig(req.params.key)),
    ),
    ask: asyncHandler(async (req, res) => {
      const { tenant, assistantId } = await openWidget(req.params.key);
      const abortController = new AbortController();
      res.on('close', () => abortController.abort());
      const events = await chat.streamForVisitor(tenant, assistantId, req.validated.body, {
        requestId: req.id,
        signal: abortController.signal,
      });
      await pipeSseToResponse(res, events, { abortController, requestId: req.id });
    }),
  });
