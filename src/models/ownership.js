// Collection ownership, from RAG_AI@e7af2663 (docs/BACKEND_INTEGRATION.md §6 + app/repositories/*.py, app/agentic/memory/checkpoint_store.py).
// The backend must NEVER write AI-owned collections (and reads them only for support tooling, never in request paths).
export const BACKEND_COLLECTIONS = Object.freeze([
  'users',
  'workspaces',
  'memberships',
  'assistants',
  'knowledge_bases',
  'knowledge_sources',
  'agent_specs',
  'tools',
  'deployments',
  'widgets',
  'conversations',
  'messages',
  'unanswered_questions',
  'approved_qa',
  'action_approvals',
  'subscriptions',
  'usage_records',
  'audit_logs',
]);

export const AI_COLLECTIONS = Object.freeze([
  'sources',
  'documents',
  'chunks',
  'knowledge_state',
  'ingestion_jobs',
  'knowledge_gaps', // RAG / knowledge layer
  'agent_runs',
  'agent_checkpoints',
  'agent_checkpoint_writes',
  'tool_execution_records',
  'agent_concurrency_leases', // agent runtime
]);

export const isAiOwned = (name) => AI_COLLECTIONS.includes(name);
export function assertBackendOwned(name) {
  if (!BACKEND_COLLECTIONS.includes(name)) throw new Error(`Collection "${name}" is not backend-owned`);
  return name;
}
