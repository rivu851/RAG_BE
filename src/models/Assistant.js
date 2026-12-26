import mongoose from 'mongoose';
import { PRODUCT_MODE_VALUES } from '../constants/modes.js';
// Tenant-owned: access it only through TenantRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    mode: { type: String, enum: PRODUCT_MODE_VALUES, required: true },
    knowledgeBaseId: { type: mongoose.Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE' },
  },
  { timestamps: true, strict: true, collection: 'assistants' },
);

export const Assistant = mongoose.models.Assistant ?? mongoose.model('Assistant', schema);
export const ASSISTANT_COLLECTION = 'assistants';
