import mongoose from 'mongoose';
import { PRODUCT_MODES, PRODUCT_MODE_VALUES } from '../constants/modes.js';
// Tenant ROOT: the document _id IS the workspaceId.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    domains: { type: [String], default: [] },
    status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE' },
    // What the workspace is allowed to use. Never settable through the public API (see scripts/set-service-mode.js).
    serviceMode: { type: String, enum: PRODUCT_MODE_VALUES, default: PRODUCT_MODES.RAG_ONLY },
  },
  { timestamps: true, strict: true, collection: 'workspaces' },
);

export const Workspace = mongoose.models.Workspace ?? mongoose.model('Workspace', schema);
export const WORKSPACE_COLLECTION = 'workspaces';
