import { Router } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { createWidgetController } from '../controllers/widget.controller.js';
import { createChatService } from '../services/chat.service.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { widgetSchemas } from '../validators/widget.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';

/** Every answer costs money, so both one visitor and one widget as a whole are capped. */
export const WIDGET_LIMITS = Object.freeze({
  visitor: { windowMs: 5 * 60_000, max: 20 },
  widget: { windowMs: 24 * 60 * 60_000, max: 500 },
});

/** Mounted under /workspaces/:workspaceId/assistants/:assistantId/widget, for signed-in members. */
export function createWidgetSettingsRouter(deps) {
  const router = Router({ mergeParams: true });
  const controller = createWidgetController(createChatService(deps));
  router.get('/', controller.get);
  router.put(
    '/',
    requirePermission(PERMISSIONS.ASSISTANT_MANAGE),
    validate({ body: widgetSchemas.save }),
    controller.save,
  );
  return router;
}

/** Mounted under /widget: visitors of a business's website, no sign-in. */
export function createPublicWidgetRouter(deps, limits = WIDGET_LIMITS) {
  const router = Router();
  const controller = createWidgetController(createChatService(deps));
  const perVisitor = createRateLimiter({
    ...limits.visitor,
    keyGenerator: (req) => `${req.params.key}:${ipKeyGenerator(req.ip)}`,
    message: 'Too many questions. Try again in a few minutes.',
  });
  const perWidget = createRateLimiter({
    ...limits.widget,
    keyGenerator: (req) => req.params.key,
    message: 'This chat is very busy. Try again later.',
  });
  router.get('/:key', controller.publicConfig);
  router.post('/:key/messages', perVisitor, perWidget, validate({ body: widgetSchemas.ask }), controller.ask);
  return router;
}
