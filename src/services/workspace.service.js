import { Workspace } from '../models/Workspace.js';
import { Membership } from '../models/Membership.js';
import { WorkspaceRepository } from '../repositories/workspace.repository.js';
import { MembershipRepository, listMembershipsOfUser } from '../repositories/membership.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { createTenantContext } from '../utils/tenantContext.js';
import { toObjectId } from '../utils/ids.js';
import { WORKSPACE_ROLES } from '../constants/roles.js';
import { ApiError } from '../utils/ApiError.js';

const users = new UserRepository();
const { OWNER } = WORKSPACE_ROLES;

const view = (w, role) => ({
  id: String(w._id),
  name: w.name,
  domains: w.domains,
  status: w.status,
  serviceMode: w.serviceMode,
  role,
});

/** Only an owner may create, change or remove an owner. */
function assertMayTouch(tenant, ...roles) {
  if (roles.includes(OWNER) && tenant.role !== OWNER)
    throw ApiError.forbidden('Only an owner can manage owners');
}

export const workspaceService = Object.freeze({
  async create(userId, { name, domains }) {
    const workspace = await Workspace.create({ name, domains, ownerId: toObjectId(userId) });
    const tenant = createTenantContext({ workspaceId: workspace._id, userId, role: OWNER });
    try {
      await new MembershipRepository(tenant).create({ userId: tenant.userId, role: OWNER });
    } catch (err) {
      await Workspace.deleteOne({ _id: workspace._id }); // never leave a workspace nobody can reach
      throw err;
    }
    return view(workspace, OWNER);
  },

  async listForUser(userId) {
    const memberships = await listMembershipsOfUser(userId);
    const roles = new Map(memberships.map((m) => [String(m.workspaceId), m.role]));
    const found = await Workspace.find({ _id: { $in: memberships.map((m) => m.workspaceId) } }).lean();
    return found.filter((w) => w.status === 'ACTIVE').map((w) => view(w, roles.get(String(w._id))));
  },

  async get(tenant) {
    return view(await new WorkspaceRepository(tenant).findOne(), tenant.role);
  },

  async update(tenant, changes) {
    return view(await new WorkspaceRepository(tenant).updateOne({}, changes), tenant.role);
  },

  async listMembers(tenant) {
    const memberships = await new MembershipRepository(tenant).find({}, { limit: 200 });
    const found = await users.find({ _id: { $in: memberships.map((m) => m.userId) } }, { limit: 200 });
    const byId = new Map(found.map((u) => [String(u._id), u]));
    return memberships.map((m) => ({
      userId: String(m.userId),
      name: byId.get(String(m.userId))?.name,
      email: byId.get(String(m.userId))?.email,
      role: m.role,
    }));
  },

  async addMember(tenant, { email, role }) {
    assertMayTouch(tenant, role);
    const user = await users.findByEmail(email);
    if (!user) throw ApiError.notFound('No account with that email');
    const repo = new MembershipRepository(tenant);
    if (await repo.findOne({ userId: user._id })) throw ApiError.conflict('Already a member');
    await repo.create({ userId: user._id, role });
    return { userId: String(user._id), name: user.name, email: user.email, role };
  },

  /** `role` null removes the member. A workspace always keeps at least one owner. */
  async setMemberRole(tenant, userId, role) {
    const repo = new MembershipRepository(tenant);
    const member = await repo.findOne({ userId: toObjectId(userId, 'userId') });
    if (!member) throw ApiError.notFound('Member not found');
    assertMayTouch(tenant, member.role, role);
    if (role) await repo.updateById(member._id, { role });
    else await repo.deleteById(member._id);
    if (member.role === OWNER && role !== OWNER && (await repo.count({ role: OWNER })) === 0) {
      await Membership.updateOne(
        { workspaceId: tenant.workspaceId, userId: member.userId },
        { $set: { role: OWNER, status: 'ACTIVE' } },
        { upsert: true },
      );
      throw ApiError.conflict('A workspace must keep at least one owner');
    }
    return { userId: String(member.userId), role };
  },
});
