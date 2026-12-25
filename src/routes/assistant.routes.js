import { Router } from 'express';
import { assistantController } from '../controllers/assistant.controller.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { assistantSchemas } from '../validators/assistant.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';

/** Mounted under /workspaces/:workspaceId/assistants, behind authenticate() and resolveTenant(). */
export const assistantRouter = Router({ mergeParams: true });
const manage = requirePermission(PERMISSIONS.ASSISTANT_MANAGE);

assistantRouter.get('/', assistantController.list);
assistantRouter.get('/:id', assistantController.get);
assistantRouter.post('/', manage, validate({ body: assistantSchemas.create }), assistantController.create);
assistantRouter.patch(
  '/:id',
  manage,
  validate({ body: assistantSchemas.update }),
  assistantController.update,
);
export default assistantRouter;
