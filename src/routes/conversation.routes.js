import { Router } from 'express';
import { createConversationController } from '../controllers/conversation.controller.js';
import { createChatService } from '../services/chat.service.js';
import { validate } from '../middleware/validation.middleware.js';
import { conversationSchemas } from '../validators/conversation.validator.js';

/**
 * Mounted under /workspaces/:workspaceId/assistants/:assistantId/conversations: signed-in members trying their
 * assistant. The public website widget is a later phase.
 */
export function createConversationRouter(deps) {
  const router = Router({ mergeParams: true });
  const controller = createConversationController(createChatService(deps));
  const body = validate({ body: conversationSchemas.send });
  router.get('/', controller.list);
  router.get('/:id/messages', controller.messages);
  router.post('/messages', body, controller.send);
  router.post('/messages/stream', body, controller.stream);
  router.patch('/:id', validate({ body: conversationSchemas.rename }), controller.rename);
  router.delete('/:id', controller.remove);
  return router;
}
