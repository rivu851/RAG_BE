import mongoose from 'mongoose';

// PHASE 1 SCAFFOLD: collection name, ownership and tenant key only. Business fields, validation and indexes are Phase 2.
// GLOBAL collection (not tenant-scoped): use GlobalRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema({}, { timestamps: true, strict: true, collection: 'users' });

export const User = mongoose.models.User ?? mongoose.model('User', schema);
export const USER_COLLECTION = 'users';
