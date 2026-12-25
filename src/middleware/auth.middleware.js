import { ApiError } from '../utils/ApiError.js';

/**
 * Phase 1 SCAFFOLD. User authentication (JWT access tokens, refresh rotation) arrives in Phase 2.
 * Until then these middlewares FAIL CLOSED: they never populate req.user and never call next() successfully.
 */
const notImplemented = (what) => (_req, _res, next) =>
  next(ApiError.notImplemented(`${what} is not implemented yet`));

export const authenticate = () => notImplemented('Authentication');
export const optionalAuthenticate = () => notImplemented('Optional authentication');
