import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { UserRepository } from '../repositories/user.repository.js';
import { hashPassword, verifyPassword, sha256Hex } from '../utils/crypto.js';
import { isValidObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';

const users = new UserRepository();
const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
export const durationMs = (text) => Number(text.slice(0, -1)) * UNIT_MS[text.slice(-1)];
export const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email });

// Compared against when the email is unknown, so both failures take the same time.
let dummyHash;
const getDummyHash = () => (dummyHash ??= hashPassword(crypto.randomUUID()));

function secrets(config) {
  const { accessSecret, refreshSecret } = config.jwt;
  if (!accessSecret || !refreshSecret) throw ApiError.unavailable('Authentication is not configured');
  return config.jwt;
}

const sign = (userId, secret, expiresIn) =>
  jwt.sign({}, secret, { algorithm: 'HS256', expiresIn, subject: userId, jwtid: crypto.randomUUID() });

function verify(token, secret) {
  try {
    const { sub } = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (isValidObjectId(sub)) return sub;
  } catch {
    // expired, forged or malformed: all answer the same way below
  }
  throw ApiError.unauthenticated('Invalid or expired token');
}

async function issue(config, user) {
  const { accessSecret, refreshSecret, accessExpiresIn, refreshExpiresIn } = secrets(config);
  const id = String(user._id);
  const refreshToken = sign(id, refreshSecret, refreshExpiresIn);
  await users.addRefreshToken(id, {
    hash: sha256Hex(refreshToken),
    expiresAt: new Date(Date.now() + durationMs(refreshExpiresIn)),
  });
  return { user: publicUser(user), accessToken: sign(id, accessSecret, accessExpiresIn), refreshToken };
}

export const authService = Object.freeze({
  async register(config, { name, email, password }) {
    secrets(config);
    if (await users.findByEmail(email)) throw ApiError.conflict('Email already registered');
    const user = await users.create({ name, email, passwordHash: await hashPassword(password) });
    return issue(config, user);
  },

  async login(config, { email, password }) {
    const user = await users.findByEmail(email);
    const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok || user.status !== 'ACTIVE') throw ApiError.unauthenticated('Invalid email or password');
    return issue(config, user);
  },

  async refresh(config, token) {
    if (!token) throw ApiError.unauthenticated();
    const id = verify(token, secrets(config).refreshSecret);
    const user = await users.consumeRefreshToken(id, sha256Hex(token));
    if (!user) {
      // A genuine token that is no longer listed was already used: treat it as stolen and sign out every device.
      await users.revokeAllRefreshTokens(id);
      throw ApiError.unauthenticated('Invalid or expired token');
    }
    return issue(config, user);
  },

  async logout(config, token) {
    if (!token) return;
    let id;
    try {
      id = verify(token, secrets(config).refreshSecret);
    } catch {
      return;
    }
    await users.consumeRefreshToken(id, sha256Hex(token));
  },

  async userFromAccessToken(config, token) {
    const user = await users.findById(verify(token, secrets(config).accessSecret));
    if (!user || user.status !== 'ACTIVE') throw ApiError.unauthenticated('Invalid or expired token');
    return publicUser(user);
  },
});
