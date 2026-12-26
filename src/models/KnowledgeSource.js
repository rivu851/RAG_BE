import mongoose from 'mongoose';
import { SOURCE_STATE_VALUES, SOURCE_TYPE } from '../constants/statuses.js';

// Tenant-owned: access it only through TenantRepository. Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema(
  {
    workspaceId: { type: ObjectId, required: true },
    knowledgeBaseId: { type: ObjectId, required: true },
    // the assistant it was added through: the AI service keeps the ingestion job under that assistant
    assistantId: { type: ObjectId, required: true },
    type: { type: String, enum: Object.values(SOURCE_TYPE), required: true },
    name: { type: String, required: true },
    url: String,
    allowedDomains: { type: [String], default: undefined },
    maxPages: Number,
    maxDepth: Number,
    text: String,
    filename: String,
    contentType: String,
    storageKey: String,
    status: { type: String, enum: SOURCE_STATE_VALUES, required: true },
    error: String,
    aiSourceId: String,
    aiJobId: String,
    attempts: { type: Number, default: 0 },
  },
  { timestamps: true, strict: true, collection: 'knowledge_sources' },
);
schema.index({ workspaceId: 1, knowledgeBaseId: 1, createdAt: -1 });
schema.index({ aiJobId: 1 });

export const KnowledgeSource = mongoose.models.KnowledgeSource ?? mongoose.model('KnowledgeSource', schema);
export const KNOWLEDGESOURCE_COLLECTION = 'knowledge_sources';
