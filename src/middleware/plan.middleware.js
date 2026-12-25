import { ApiError } from '../utils/ApiError.js';

/** Phase 1 SCAFFOLD: subscription/plan/product-mode enforcement (RAG_ONLY vs AGENTIC_RAG). Fails closed. */
export const requirePlanFeature = (_feature) => (_req, _res, next) =>
  next(ApiError.notImplemented('Plan enforcement is not implemented yet'));
export const requireProductMode = (_mode) => (_req, _res, next) =>
  next(ApiError.notImplemented('Product-mode enforcement is not implemented yet'));
