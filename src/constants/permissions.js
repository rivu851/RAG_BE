// Phase 1: permission names are reserved, but NO role->permission mapping exists yet (Phase 2).
// Authorization middleware that needs a mapping fails closed until it is implemented.
export const PERMISSIONS = Object.freeze({
  WORKSPACE_MANAGE: 'workspace:manage',
  ASSISTANT_MANAGE: 'assistant:manage',
  KNOWLEDGE_MANAGE: 'knowledge:manage',
  AGENT_MANAGE: 'agent:manage',
  AGENT_PUBLISH: 'agent:publish',
  APPROVAL_DECIDE: 'approval:decide',
  CONVERSATION_READ: 'conversation:read',
  ANALYTICS_READ: 'analytics:read',
  BILLING_MANAGE: 'billing:manage',
});
export const ROLE_PERMISSIONS = null; // intentionally unimplemented
