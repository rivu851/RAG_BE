import { Router } from 'express';
import { createKnowledgeSourceController } from '../controllers/knowledgeSource.controller.js';
import { createKnowledgeSourceService } from '../services/knowledgeSource.service.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { knowledgeSourceSchemas } from '../validators/knowledgeSource.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';

/** Mounted under /workspaces/:workspaceId/assistants/:assistantId/sources. */
export function createKnowledgeSourceRouter(deps) {
  const router = Router({ mergeParams: true });
  const controller = createKnowledgeSourceController(createKnowledgeSourceService(deps));
  const manage = requirePermission(PERMISSIONS.KNOWLEDGE_MANAGE);
  router.get('/', controller.list);
  router.get('/:id', controller.get);
  router.post('/', manage, validate({ body: knowledgeSourceSchemas.create }), controller.create);
  router.post('/:id/sync', manage, controller.sync);
  router.delete('/:id', manage, controller.remove);
  return router;
}
