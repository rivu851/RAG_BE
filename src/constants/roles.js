// Workspace roles (tenant scope). Platform-level administration is a SEPARATE concept and never a workspace role.
export const WORKSPACE_ROLES = Object.freeze({
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  EDITOR: 'EDITOR',
  VIEWER: 'VIEWER',
});
export const WORKSPACE_ROLE_VALUES = Object.freeze(Object.values(WORKSPACE_ROLES));

// Platform staff (cross-tenant operations). Scaffold only: no mapping to permissions until Phase 2.
export const PLATFORM_ROLES = Object.freeze({ PLATFORM_ADMIN: 'PLATFORM_ADMIN' });
