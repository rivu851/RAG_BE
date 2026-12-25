import { ApiError } from '../../utils/ApiError.js';
import { ERROR_CODES } from '../../constants/errorCodes.js';

/**
 * Normalized AI-service failures. They extend ApiError so the central error middleware renders them, but they NEVER carry the
 * upstream body or message to clients: only a sanitized upstream error code (lowercase snake_case) and status are kept in `details`.
 */
export class AiError extends ApiError {
  constructor(statusCode, code, message, { upstreamStatus, upstreamCode, retryable = false, cause } = {}) {
    super(statusCode, code, message, {
      cause,
      details:
        upstreamCode || upstreamStatus
          ? { upstream: { status: upstreamStatus, code: upstreamCode } }
          : undefined,
    });
    this.name = 'AiError';
    this.upstreamStatus = upstreamStatus;
    this.upstreamCode = upstreamCode;
    this.retryable = retryable;
  }
}
export class AiUnavailableError extends AiError {
  constructor(opts) {
    super(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'The AI service is unavailable', {
      retryable: true,
      ...opts,
    });
    this.name = 'AiUnavailableError';
  }
}
export class AiTimeoutError extends AiError {
  constructor(opts) {
    super(504, ERROR_CODES.UPSTREAM_TIMEOUT, 'The AI service did not respond in time', {
      retryable: true,
      ...opts,
    });
    this.name = 'AiTimeoutError';
  }
}
export class AiCancelledError extends AiError {
  constructor(opts) {
    super(499, 'CLIENT_CANCELLED', 'The request was cancelled', opts);
    this.name = 'AiCancelledError';
  }
}
export class AiContractError extends AiError {
  constructor(opts) {
    super(502, ERROR_CODES.AI_CONTRACT_VIOLATION, 'The AI service returned an unexpected response', opts);
    this.name = 'AiContractError';
  }
}

const SAFE_CODE = /^[a-z][a-z0-9_]{0,59}$/;
export const sanitizeUpstreamCode = (c) => (typeof c === 'string' && SAFE_CODE.test(c) ? c : undefined);

/** Maps an AI HTTP error status (+ optional AI error envelope {error:{code}}) to a backend error. */
export function fromUpstreamResponse(status, body) {
  const upstreamCode = sanitizeUpstreamCode(body?.error?.code);
  const base = { upstreamStatus: status, upstreamCode };
  if (status === 401) {
    // our shared token is wrong/unset on one side: an operator problem, not something the end user can fix
    return new AiError(
      502,
      ERROR_CODES.AI_AUTH_FAILED,
      'The AI service rejected backend authentication',
      base,
    );
  }
  if (status === 403) {
    return upstreamCode === 'entitlement_required'
      ? new AiError(
          403,
          ERROR_CODES.AI_ENTITLEMENT_REQUIRED,
          'This workspace is not entitled to the requested AI mode',
          base,
        )
      : new AiError(403, ERROR_CODES.FORBIDDEN, 'The AI service denied the request', base);
  }
  if (status === 404)
    return new AiError(404, ERROR_CODES.NOT_FOUND, 'Resource not found in the AI service', base);
  if (status === 409)
    return new AiError(409, ERROR_CODES.CONFLICT, 'The AI service reports a state conflict', base);
  if (status === 429)
    return new AiError(
      429,
      upstreamCode === 'limit_exceeded' ? ERROR_CODES.AI_LIMIT_EXCEEDED : ERROR_CODES.RATE_LIMITED,
      'The AI service is at capacity; retry later',
      { ...base, retryable: true },
    );
  if (status === 400 || status === 422) {
    // Our own request was malformed relative to the AI contract (a backend bug) unless the AI says the user's content is invalid.
    return new AiError(
      status === 400 ? 400 : 422,
      status === 400 ? ERROR_CODES.BAD_REQUEST : ERROR_CODES.VALIDATION_FAILED,
      'The AI service rejected the request',
      base,
    );
  }
  if (status === 503)
    return new AiError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'The AI service is unavailable', {
      ...base,
      retryable: true,
    });
  if (status === 504)
    return new AiError(504, ERROR_CODES.UPSTREAM_TIMEOUT, 'The AI service timed out', {
      ...base,
      retryable: true,
    });
  return new AiError(502, ERROR_CODES.UPSTREAM_ERROR, 'The AI service failed', {
    ...base,
    retryable: status >= 500,
  });
}

const NETWORK_DOWN = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ECONNRESET',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ERR_NETWORK',
]);
const TIMEOUT = new Set(['ECONNABORTED', 'ETIMEDOUT', 'ERR_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT']);

/** Maps an Axios/network failure (no HTTP response) to a backend error. */
export function fromNetworkError(err) {
  const code = err?.code;
  if (code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError')
    return new AiCancelledError();
  if (TIMEOUT.has(code) || /timeout/i.test(err?.message ?? ''))
    return new AiTimeoutError({ cause: undefined });
  if (NETWORK_DOWN.has(code)) return new AiUnavailableError({});
  return new AiUnavailableError({});
}
