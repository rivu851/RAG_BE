import { TenantRepository } from './base.repository.js';
import { Assistant } from '../models/Assistant.js';

/** Tenant-scoped access to Assistant. Business queries arrive in Phase 2. */
export class AssistantRepository extends TenantRepository {
  constructor(tenant, model = Assistant) {
    super(model, tenant);
  }
}
