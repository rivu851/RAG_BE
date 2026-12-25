import crypto from 'node:crypto';
import bcrypt from 'bcrypt';

export const generateToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const generateRequestId = () => crypto.randomUUID();
export const sha256Hex = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

/** Constant-time string comparison that does not leak length (both sides are hashed first). */
export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export const BCRYPT_COST = 12;
export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_COST);
export const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);
