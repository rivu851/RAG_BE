import { ApiError } from './ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';

const MAX_DEPTH = 12;

/**
 * Finds MongoDB operator / path-injection keys in untrusted input: keys starting with "$" or containing ".".
 * Returns the offending key path or null. Pure and read-only (Express 5 req.query is a getter).
 */
export function findInjectionKey(value, path = '', depth = 0) {
  if (depth > MAX_DEPTH) return path || '(too deep)';
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findInjectionKey(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key.includes('$') || key.includes('.') || key === '__proto__') return path ? `${path}.${key}` : key;
      const hit = findInjectionKey(value[key], path ? `${path}.${key}` : key, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export function assertNoInjection(value, label = 'input') {
  const hit = findInjectionKey(value);
  if (hit)
    throw new ApiError(400, ERROR_CODES.INJECTION_REJECTED, `Disallowed key in ${label}`, {
      details: { key: hit.slice(0, 80) },
    });
}

/** Strips control characters and trims; for display strings only (never a substitute for validation). */
export function sanitizeText(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .slice(0, maxLength)
  );
}

/** Escapes a user string for literal use inside a RegExp (prevents regex injection / ReDoS construction). */
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
