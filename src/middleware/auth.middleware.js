import { asyncHandler } from '../utils/asyncHandler.js';
import { authService } from '../services/auth.service.js';
import { ApiError } from '../utils/ApiError.js';

/** Requires `Authorization: Bearer <access token>` of an active user and sets req.user. */
export const authenticate = (config) =>
  asyncHandler(async (req, _res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw ApiError.unauthenticated();
    req.user = await authService.userFromAccessToken(config, token);
    next();
  });
