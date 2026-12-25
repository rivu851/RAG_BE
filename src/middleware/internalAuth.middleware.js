import { ApiError } from '../utils/ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { timingSafeEqualStrings } from '../utils/crypto.js';
import { TENANT_HEADERS, TOKEN_HEADER } from '../integrations/ai/ai.contracts.js';
import { isValidObjectId } from '../utils/ids.js';

/**
 * Authenticates AI -> backend callbacks (BACKEND_INTEGRATION.md §1/§4): header `X-Internal-Service-Token`.
 *  - not configured            -> 503 (there is NO bypass in any environment, including test/development)
 *  - missing / wrong / query   -> 401 (identical responses; constant-time comparison)
 * Passing this check proves only that the caller is the AI service. It does NOT authorize access to any tenant resource.
 */
export function internalAuth(config) {
  return (req, _res, next) => {
    const expected = config.ai.internalToken;
    if (!expected)
      return next(
        new ApiError(
          503,
          ERROR_CODES.INTERNAL_AUTH_NOT_CONFIGURED,
          'Internal authentication is not configured',
        ),
      );
    const supplied = req.get(TOKEN_HEADER);
    if (!supplied || !timingSafeEqualStrings(supplied, expected))
      return next(ApiError.unauthenticated('Invalid internal credentials'));
    req.internalCaller = Object.freeze({ service: 'ai' });
    return next();
  };
}

/**
 * Parses (does not trust) the tenant headers sent by the AI service into req.internalTenantClaim.
 * Resource handlers (Phase 2) must still verify that the workspace/assistant/KB exist and belong together before acting.
 */
export function internalTenantClaim({ required = true } = {}) {
  return (req, _res, next) => {
    const claim = {};
    for (const [key, header] of Object.entries(TENANT_HEADERS)) {
      const v = req.get(header);
      if (v !== undefined && !isValidObjectId(v))
        return next(ApiError.badRequest(`Invalid ${header}`, ERROR_CODES.INVALID_ID));
      if (v === undefined && required)
        return next(new ApiError(422, ERROR_CODES.VALIDATION_FAILED, `${header} is required`));
      if (v !== undefined) claim[key] = v;
    }
    req.internalTenantClaim = Object.freeze({ ...claim, verified: false });
    return next();
  };
}
