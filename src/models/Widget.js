import mongoose from 'mongoose';

// Tenant-owned: access it only through TenantRepository, except the public lookup by publicKey.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const { ObjectId } = mongoose.Schema.Types;
export const WIDGET_COLORS = Object.freeze(['green', 'cobalt', 'violet', 'coral', 'ink']);

const schema = new mongoose.Schema(
  {
    workspaceId: { type: ObjectId, required: true },
    assistantId: { type: ObjectId, required: true },
    // goes into the business's web page, so it identifies and does not authorize
    publicKey: { type: String, required: true },
    enabled: { type: Boolean, default: false },
    domains: { type: [String], default: [] },
    title: { type: String, required: true },
    greeting: { type: String, required: true },
    color: { type: String, enum: WIDGET_COLORS, default: 'green' },
    contact: { type: String, default: '' },
  },
  { timestamps: true, strict: true, collection: 'widgets' },
);
schema.index({ workspaceId: 1, assistantId: 1 }, { unique: true });
schema.index({ publicKey: 1 }, { unique: true });

export const Widget = mongoose.models.Widget ?? mongoose.model('Widget', schema);
export const WIDGET_COLLECTION = 'widgets';
