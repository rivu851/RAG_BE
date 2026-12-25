import mongoose from 'mongoose';

// PHASE 1 SCAFFOLD: collection name, ownership and tenant key only. Business fields, validation and indexes are Phase 2.
// Tenant-owned: every document carries workspaceId; access it only through TenantRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  },
  { timestamps: true, strict: true, collection: 'unanswered_questions' },
);

export const UnansweredQuestion =
  mongoose.models.UnansweredQuestion ?? mongoose.model('UnansweredQuestion', schema);
export const UNANSWEREDQUESTION_COLLECTION = 'unanswered_questions';
