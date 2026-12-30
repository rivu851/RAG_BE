import mongoose from 'mongoose';

// Tenant-owned: access it only through TenantRepository. Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema(
  {
    workspaceId: { type: ObjectId, required: true },
    assistantId: { type: ObjectId, required: true },
    // a member's test chat has userId; a website visitor's has visitorId
    userId: ObjectId,
    visitorId: String,
    channel: { type: String, enum: ['test', 'widget'], default: 'test' },
    title: { type: String, required: true },
  },
  { timestamps: true, strict: true, collection: 'conversations' },
);
schema.index({ workspaceId: 1, assistantId: 1, updatedAt: -1 });

export const Conversation = mongoose.models.Conversation ?? mongoose.model('Conversation', schema);
export const CONVERSATION_COLLECTION = 'conversations';
