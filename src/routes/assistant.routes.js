import { Router } from 'express';

// PHASE 1 SCAFFOLD — Assistant management.
// This router is intentionally empty and NOT mounted by routes/index.js, so no unfinished endpoint is reachable.
// Phase 2 will add: authenticate() -> resolveTenant() -> requireRole()/requirePermission() -> validate() -> controller.
export const assistantRouter = Router();
export default assistantRouter;
