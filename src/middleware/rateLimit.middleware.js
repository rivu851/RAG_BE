import { rateLimit } from 'express-rate-limit';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { timingSafeEqualStrings } from '../utils/crypto.js';
import { TOKEN_HEADER } from '../integrations/ai/ai.contracts.js';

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

/** The AI service calls back on every query from one address. Only calls carrying the right token are exempt. */
const isAiCallback = (config, req) =>
  req.path.startsWith('/internal/') &&
  Boolean(config.ai.internalToken) &&
  timingSafeEqualStrings(req.get(TOKEN_HEADER) ?? '', config.ai.internalToken);

export const globalRateLimiter = (config) =>
  createRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    skip: (req) => req.path === '/health' || req.path.startsWith('/health/') || isAiCallback(config, req),
  });

/** Stricter limiter for credential endpoints (login/register/refresh). */
export const authRateLimiter = (config) =>
  createRateLimiter({
    windowMs: config.rateLimit.windowMs,
    max: Math.max(5, Math.floor(config.rateLimit.max / 10)),
    message: 'Too many attempts',
  });
