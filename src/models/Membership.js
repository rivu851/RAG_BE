import mongoose from 'mongoose';
import { WORKSPACE_ROLE_VALUES } from '../constants/roles.js';
// Tenant-owned: access it only through TenantRepository (or the sign-in lookups in membership.repository.js).
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, enum: WORKSPACE_ROLE_VALUES, required: true },
    status: { type: String, enum: ['ACTIVE'], default: 'ACTIVE' },
  },
  { timestamps: true, strict: true, collection: 'memberships' },
);
schema.index({ workspaceId: 1, userId: 1 }, { unique: true });

export const Membership = mongoose.models.Membership ?? mongoose.model('Membership', schema);
export const MEMBERSHIP_COLLECTION = 'memberships';
