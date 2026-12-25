import { ApiError } from '../utils/ApiError.js';

/** Phase 1 SCAFFOLD: role/permission checks (no mapping exists until Phase 2). Fails closed. */
export const requireRole =
  (..._roles) =>
  (_req, _res, next) =>
    next(ApiError.notImplemented('Role authorization is not implemented yet'));
export const requirePermission = (_permission) => (_req, _res, next) =>
  next(ApiError.notImplemented('Permission authorization is not implemented yet'));
export const requirePlatformAdmin = () => (_req, _res, next) =>
  next(ApiError.notImplemented('Platform administration is not implemented yet'));
