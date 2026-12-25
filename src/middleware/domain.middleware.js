import { ApiError } from '../utils/ApiError.js';

/** Phase 1 SCAFFOLD: widget embedding-domain authorization (Origin must match the widget's allowed domains). Fails closed. */
export const requireWidgetDomain = () => (_req, _res, next) =>
  next(ApiError.notImplemented('Widget domain authorization is not implemented yet'));
