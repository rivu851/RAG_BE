import { TenantRepository } from './base.repository.js';
import { KnowledgeBase } from '../models/KnowledgeBase.js';

/** Tenant-scoped access to KnowledgeBase. Business queries arrive in Phase 2. */
export class KnowledgeRepository extends TenantRepository {
  constructor(tenant, model = KnowledgeBase) {
    super(model, tenant);
  }
}
