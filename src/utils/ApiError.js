import { ERROR_CODES } from '../constants/errorCodes.js';

export class ApiError extends Error {
  constructor(statusCode, code, message, { details, cause, expose = true } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.expose = expose; // false => message is replaced with a generic one in responses
  }
  static badRequest(message = 'Invalid request', code = ERROR_CODES.BAD_REQUEST, details) {
    return new ApiError(400, code, message, { details });
  }
  static unauthenticated(message = 'Authentication required', code = ERROR_CODES.UNAUTHENTICATED) {
    return new ApiError(401, code, message);
  }
  static forbidden(message = 'Access denied', code = ERROR_CODES.FORBIDDEN) {
    return new ApiError(403, code, message);
  }
  static notFound(message = 'Resource not found', code = ERROR_CODES.NOT_FOUND) {
    return new ApiError(404, code, message);
  }
  static conflict(message = 'Resource conflict', code = ERROR_CODES.CONFLICT) {
    return new ApiError(409, code, message);
  }
  static validation(message = 'Validation failed', details) {
    return new ApiError(422, ERROR_CODES.VALIDATION_FAILED, message, { details });
  }
  static tooManyRequests(message = 'Rate limit exceeded') {
    return new ApiError(429, ERROR_CODES.RATE_LIMITED, message);
  }
  static internal(message = 'Internal server error', cause) {
    return new ApiError(500, ERROR_CODES.INTERNAL_ERROR, message, { cause, expose: false });
  }
  static notImplemented(message = 'Functionality not implemented') {
    return new ApiError(501, ERROR_CODES.NOT_IMPLEMENTED, message);
  }
  static upstream(message = 'Upstream service failure', code = ERROR_CODES.UPSTREAM_ERROR, details) {
    return new ApiError(502, code, message, { details });
  }
  static unavailable(message = 'Dependency unavailable', code = ERROR_CODES.DEPENDENCY_UNAVAILABLE) {
    return new ApiError(503, code, message);
  }
  static timeout(message = 'Upstream timeout') {
    return new ApiError(504, ERROR_CODES.UPSTREAM_TIMEOUT, message);
  }
}
