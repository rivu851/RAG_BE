import mongoose from 'mongoose';

// PHASE 1 SCAFFOLD: collection name, ownership and tenant key only. Business fields, validation and indexes are Phase 2.
// Tenant-owned: every document carries workspaceId; access it only through TenantRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  },
  { timestamps: true, strict: true, collection: 'audit_logs' },
);

export const AuditLog = mongoose.models.AuditLog ?? mongoose.model('AuditLog', schema);
export const AUDITLOG_COLLECTION = 'audit_logs';
