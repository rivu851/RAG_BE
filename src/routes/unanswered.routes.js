import { Router } from 'express';
import { unansweredController } from '../controllers/unanswered.controller.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { unansweredSchemas } from '../validators/unanswered.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';

/** Mounted under /workspaces/:workspaceId/assistants/:assistantId/unanswered. */
export const unansweredRouter = Router({ mergeParams: true });
unansweredRouter.get('/', validate({ query: unansweredSchemas.list }), unansweredController.list);
unansweredRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.KNOWLEDGE_MANAGE),
  validate({ body: unansweredSchemas.update }),
  unansweredController.update,
);
export default unansweredRouter;
