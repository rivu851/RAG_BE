import { TenantRepository } from './base.repository.js';
import { ActionApproval } from '../models/ActionApproval.js';

/** Tenant-scoped access to ActionApproval. Business queries arrive in Phase 2. */
export class ApprovalRepository extends TenantRepository {
  constructor(tenant, model = ActionApproval) {
    super(model, tenant);
  }
}
