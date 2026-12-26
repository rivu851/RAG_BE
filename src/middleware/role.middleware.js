import { ApiError } from '../utils/ApiError.js';
import { getTenant } from '../utils/tenantContext.js';
import { ROLE_PERMISSIONS } from '../constants/permissions.js';

/** Both checks run after resolveTenant(); without a tenant context they fail closed. */
const guard = (allowed) => (req, _res, next) => {
  try {
    return allowed(getTenant(req).role) ? next() : next(ApiError.forbidden());
  } catch (err) {
    return next(err);
  }
};
export const requireRole = (...roles) => guard((role) => roles.includes(role));
export const requirePermission = (permission) =>
  guard((role) => Boolean(ROLE_PERMISSIONS[role]?.includes(permission)));
export const requirePlatformAdmin = () => (_req, _res, next) =>
  next(ApiError.notImplemented('Platform administration is not implemented yet'));
