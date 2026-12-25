import { Router } from 'express';

// PHASE 1 SCAFFOLD — Usage analytics.
// This router is intentionally empty and NOT mounted by routes/index.js, so no unfinished endpoint is reachable.
// Phase 2 will add: authenticate() -> resolveTenant() -> requireRole()/requirePermission() -> validate() -> controller.
export const analyticsRouter = Router();
export default analyticsRouter;
