import { TenantRepository } from './base.repository.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';

export class ConversationRepository extends TenantRepository {
  constructor(tenant, model = Conversation) {
    super(model, tenant);
  }
}

export class MessageRepository extends TenantRepository {
  constructor(tenant, model = Message) {
    super(model, tenant);
  }
}
