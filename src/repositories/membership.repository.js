import { TenantRepository } from './base.repository.js';
import { Membership } from '../models/Membership.js';
import { toObjectId } from '../utils/ids.js';

export class MembershipRepository extends TenantRepository {
  constructor(tenant, model = Membership) {
    super(model, tenant);
  }
}

// The two lookups below run BEFORE a tenant context exists (they are how one is established). Both are keyed by the
// authenticated user's id, never by anything the client chose on its own.
export const findMembership = (workspaceId, userId) =>
  Membership.findOne({
    workspaceId: toObjectId(workspaceId, 'workspaceId'),
    userId: toObjectId(userId, 'userId'),
    status: 'ACTIVE',
  }).lean();

export const listMembershipsOfUser = (userId) =>
  Membership.find({ userId: toObjectId(userId, 'userId'), status: 'ACTIVE' }).lean();
