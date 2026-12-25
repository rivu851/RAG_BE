import { WORKSPACE_ROLES } from './roles.js';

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

const P = PERMISSIONS;
const read = [P.CONVERSATION_READ, P.ANALYTICS_READ];
/** Any member may read workspace resources; these permissions cover changes and the sensitive reads. */
export const ROLE_PERMISSIONS = Object.freeze({
  [WORKSPACE_ROLES.OWNER]: Object.freeze(Object.values(P)),
  [WORKSPACE_ROLES.ADMIN]: Object.freeze(Object.values(P).filter((p) => p !== P.BILLING_MANAGE)),
  [WORKSPACE_ROLES.EDITOR]: Object.freeze([P.ASSISTANT_MANAGE, P.KNOWLEDGE_MANAGE, P.AGENT_MANAGE, ...read]),
  [WORKSPACE_ROLES.VIEWER]: Object.freeze(read),
});
