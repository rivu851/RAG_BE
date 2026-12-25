import { TenantRepository } from './base.repository.js';
import { Conversation } from '../models/Conversation.js';

/** Tenant-scoped access to Conversation. Business queries arrive in Phase 2. */
export class ConversationRepository extends TenantRepository {
  constructor(tenant, model = Conversation) {
    super(model, tenant);
  }
}
