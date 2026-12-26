import { authService, durationMs } from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';

export const REFRESH_COOKIE = 'ragbot_rt';

/** The refresh token only ever travels in an httpOnly cookie; the access token is returned in the body. */
export function createAuthController(config) {
  const cookie = {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    path: '/api/v1/auth',
  };
  const signedIn = (res, { refreshToken, ...data }, status, message) => {
    res.cookie(REFRESH_COOKIE, refreshToken, {
      ...cookie,
      maxAge: durationMs(config.jwt.refreshExpiresIn),
    });
    return ApiResponse.ok(res, data, message, status);
  };
  return {
    register: asyncHandler(async (req, res) =>
      signedIn(res, await authService.register(config, req.validated.body), 201, 'Account created'),
    ),
    login: asyncHandler(async (req, res) =>
      signedIn(res, await authService.login(config, req.validated.body), 200, 'Signed in'),
    ),
    refresh: asyncHandler(async (req, res) =>
      signedIn(res, await authService.refresh(config, req.cookies?.[REFRESH_COOKIE]), 200, 'Refreshed'),
    ),
    logout: asyncHandler(async (req, res) => {
      await authService.logout(config, req.cookies?.[REFRESH_COOKIE]);
      res.clearCookie(REFRESH_COOKIE, cookie);
      return ApiResponse.ok(res, {}, 'Signed out');
    }),
    me: (req, res) => ApiResponse.ok(res, { user: req.user }),
  };
}
