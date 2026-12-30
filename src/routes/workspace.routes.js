import { Router } from 'express';
import { workspaceController } from '../controllers/workspace.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requirePermission } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { workspaceSchemas } from '../validators/workspace.validator.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { assistantRouter } from './assistant.routes.js';
import { knowledgeRouter } from './knowledge.routes.js';
import { createKnowledgeSourceRouter } from './knowledgeSource.routes.js';
import { createConversationRouter } from './conversation.routes.js';
import { unansweredRouter } from './unanswered.routes.js';
import { createWidgetSettingsRouter } from './widget.routes.js';

export function createWorkspaceRouter(config, deps) {
  const router = Router();
  router.use(authenticate(config));
  router.post('/', validate({ body: workspaceSchemas.create }), workspaceController.create);
  router.get('/', workspaceController.list);

  // everything below belongs to one workspace the signed-in user is a member of
  const scoped = Router({ mergeParams: true });
  const manage = requirePermission(PERMISSIONS.WORKSPACE_MANAGE);
  scoped.get('/', workspaceController.get);
  scoped.patch('/', manage, validate({ body: workspaceSchemas.update }), workspaceController.update);
  scoped.get('/members', manage, workspaceController.listMembers);
  scoped.post(
    '/members',
    manage,
    validate({ body: workspaceSchemas.addMember }),
    workspaceController.addMember,
  );
  scoped.patch(
    '/members/:userId',
    manage,
    validate({ body: workspaceSchemas.updateMember }),
    workspaceController.updateMember,
  );
  scoped.delete('/members/:userId', manage, workspaceController.removeMember);
  scoped.use('/assistants/:assistantId/sources', createKnowledgeSourceRouter(deps));
  scoped.use('/assistants/:assistantId/conversations', createConversationRouter(deps));
  scoped.use('/assistants/:assistantId/unanswered', unansweredRouter);
  scoped.use('/assistants/:assistantId/widget', createWidgetSettingsRouter(deps));
  scoped.use('/assistants', assistantRouter);
  scoped.use('/knowledge-bases', knowledgeRouter);

  router.use('/:workspaceId', resolveTenant(), scoped);
  return router;
}
