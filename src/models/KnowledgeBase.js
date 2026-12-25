import mongoose from 'mongoose';

// Tenant-owned: access it only through TenantRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // Highest knowledge version the AI service may answer from (served to it as activeVersion).
    activeVersion: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, strict: true, collection: 'knowledge_bases' },
);

export const KnowledgeBase = mongoose.models.KnowledgeBase ?? mongoose.model('KnowledgeBase', schema);
export const KNOWLEDGEBASE_COLLECTION = 'knowledge_bases';
