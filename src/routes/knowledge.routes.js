import { Router } from 'express';
import { knowledgeController } from '../controllers/knowledge.controller.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { knowledgeSchemas } from '../validators/knowledge.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';

/** Mounted under /workspaces/:workspaceId/knowledge-bases, behind authenticate() and resolveTenant(). */
export const knowledgeRouter = Router({ mergeParams: true });
const manage = requirePermission(PERMISSIONS.KNOWLEDGE_MANAGE);

knowledgeRouter.get('/', knowledgeController.list);
knowledgeRouter.get('/:id', knowledgeController.get);
knowledgeRouter.post('/', manage, validate({ body: knowledgeSchemas.create }), knowledgeController.create);
knowledgeRouter.patch(
  '/:id',
  manage,
  validate({ body: knowledgeSchemas.update }),
  knowledgeController.update,
);
export default knowledgeRouter;
