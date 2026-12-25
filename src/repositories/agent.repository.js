import { TenantRepository } from './base.repository.js';
import { AgentSpec } from '../models/AgentSpec.js';

/** Tenant-scoped access to AgentSpec. Business queries arrive in Phase 2. */
export class AgentRepository extends TenantRepository {
  constructor(tenant, model = AgentSpec) {
    super(model, tenant);
  }
}
