import mongoose from 'mongoose';

// Tenant-owned: access it only through TenantRepository. Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema(
  {
    workspaceId: { type: ObjectId, required: true },
    conversationId: { type: ObjectId, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    // assistant messages only
    status: String,
    citations: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    knowledgeVersion: Number,
  },
  { timestamps: true, strict: true, collection: 'messages' },
);
schema.index({ workspaceId: 1, conversationId: 1, _id: 1 });

export const Message = mongoose.models.Message ?? mongoose.model('Message', schema);
export const MESSAGE_COLLECTION = 'messages';
