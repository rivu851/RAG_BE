import { rateLimit } from 'express-rate-limit';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ERROR_CODES } from '../constants/errorCodes.js';

/**
 * In-memory limiter (per process). With several API replicas the effective limit multiplies; a Redis-backed store is a
 * documented Phase 2 task. Keys use req.ip, which is only correct when TRUST_PROXY matches the real proxy topology.
 */
export function createRateLimiter({
  windowMs,
  max,
  skip,
  keyGenerator,
  message = 'Rate limit exceeded',
} = {}) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    ...(keyGenerator ? { keyGenerator } : {}),
    validate: { trustProxy: false, xForwardedForHeader: false }, // proxy handling is configured explicitly in app.js
    handler: (_req, res) => ApiResponse.error(res, 429, ERROR_CODES.RATE_LIMITED, message),
  });
}

export const globalRateLimiter = (config) =>
  createRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    skip: (req) => req.path === '/health' || req.path.startsWith('/health/'),
  });

/** Stricter limiter for future credential endpoints (login/register/refresh). Not mounted in Phase 1. */
export const authRateLimiter = (config) =>
  createRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: Math.max(5, Math.floor(config.rateLimit.max / 10)),
    message: 'Too many attempts',
  });
