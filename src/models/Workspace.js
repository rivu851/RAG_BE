import mongoose from 'mongoose';

// PHASE 1 SCAFFOLD: collection name, ownership and tenant key only. Business fields, validation and indexes are Phase 2.
// Tenant ROOT: the document _id IS the workspaceId.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema({}, { timestamps: true, strict: true, collection: 'workspaces' });

export const Workspace = mongoose.models.Workspace ?? mongoose.model('Workspace', schema);
export const WORKSPACE_COLLECTION = 'workspaces';
