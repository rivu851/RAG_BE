// PHASE 1 SCAFFOLD — Agent deployments (backend owns publication).
// Intentionally empty: no handler is exposed and the matching router (routes/deployment.routes.js) is NOT mounted in routes/index.js.
// Phase 2 adds validated handlers that delegate to services/deployment.service.js and never touch models directly.
export const deploymentController = Object.freeze({});
