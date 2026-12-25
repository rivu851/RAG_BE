// PHASE 1 SCAFFOLD — Tool / integration registry (backend-owned `tools`).
// Intentionally empty: no handler is exposed and the matching router (routes/tool.routes.js) is NOT mounted in routes/index.js.
// Phase 2 adds validated handlers that delegate to services/tool.service.js and never touch models directly.
export const toolController = Object.freeze({});
