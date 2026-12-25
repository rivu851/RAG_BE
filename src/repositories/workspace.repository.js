import { TenantRepository } from './base.repository.js';
import { Workspace } from '../models/Workspace.js';

/** Workspace documents are the tenant root: the tenant key is _id, not workspaceId. */
export class WorkspaceRepository extends TenantRepository {
  constructor(tenant, model = Workspace) {
    super(model, tenant);
  }
  scope(filter = {}) {
    return { $and: [filter, { _id: this.workspaceId }] };
  }
  async create() {
    throw new Error(
      'Workspaces are created by the (Phase 2) workspace service, not through a tenant repository',
    );
  }
}
