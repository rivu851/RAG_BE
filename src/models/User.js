import mongoose from 'mongoose';

// GLOBAL collection (not tenant-scoped): use GlobalRepository.
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE' },
    // sha256 of each live refresh token (one per signed-in device); rotated on every refresh
    refreshTokens: [{ _id: false, hash: String, expiresAt: Date }],
  },
  { timestamps: true, strict: true, collection: 'users' },
);
schema.index({ email: 1 }, { unique: true });

export const User = mongoose.models.User ?? mongoose.model('User', schema);
export const USER_COLLECTION = 'users';
