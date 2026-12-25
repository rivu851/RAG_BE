import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ERROR_CODES } from '../constants/errorCodes.js';

const STATUS_MESSAGES = {
  400: 'Invalid request',
  401: 'Authentication required',
  403: 'Access denied',
  404: 'Resource not found',
  409: 'Resource conflict',
  422: 'Validation failed',
  429: 'Rate limit exceeded',
  499: 'Request cancelled',
  500: 'Internal server error',
  501: 'Functionality not implemented',
  502: 'Upstream AI service failure',
  503: 'Dependency unavailable',
  504: 'Upstream timeout',
};

/** Converts anything thrown into an ApiError. Unknown errors become opaque 500s (the original is only logged). */
export function normalizeError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof ZodError) {
    return ApiError.validation(
      'Validation failed',
      err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  if (err?.type === 'entity.too.large' || err?.status === 413)
    return new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Request body too large');
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))
    return ApiError.badRequest('Malformed JSON body');
  if (err?.type === 'charset.unsupported' || err?.type === 'encoding.unsupported')
    return ApiError.badRequest('Unsupported encoding');
  if (err?.name === 'MulterError') {
    return err.code === 'LIMIT_FILE_SIZE'
      ? new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'File too large')
      : ApiError.badRequest('Invalid upload');
  }
  if (err?.code === 11000) return ApiError.conflict('Resource already exists');
  if (err?.name === 'CastError' || err?.name === 'ValidationError')
    return ApiError.badRequest('Invalid request');
  return ApiError.internal('Internal server error', err);
}

export function errorHandler({ logger, isProduction }) {
  return (err, req, res, _next) => {
    const apiErr = normalizeError(err);
    const status = apiErr.statusCode;
    res.locals.errorCode = apiErr.code;
    const log = status >= 500 ? 'error' : 'warn';
    logger?.[log](
      {
        event: 'request_error',
        requestId: req.id,
        errorCode: apiErr.code,
        status,
        errorName: err?.name,
        ...(status >= 500 && !isProduction ? { stack: err?.stack } : {}),
      },
      'Request failed',
    );
    if (res.headersSent) return res.end();
    const message = apiErr.expose ? apiErr.message : (STATUS_MESSAGES[status] ?? 'Request failed');
    // details (validation paths, sanitized upstream codes) are safe by construction; never include stacks or upstream bodies
    const details = (apiErr.expose && status < 500) || apiErr.details?.upstream ? apiErr.details : undefined;
    return ApiResponse.error(res, status, apiErr.code, message, details);
  };
}
