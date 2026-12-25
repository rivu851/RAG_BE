import { z } from 'zod';

/**
 * AI service contract table, transcribed from RAG_AI@e7af2663 docs/openapi-internal.json and docs/BACKEND_INTEGRATION.md §2.
 * Nothing here is invented: every path/method exists in that OpenAPI document.
 *
 *  idempotent : safe to resend automatically (read-only or pure computation). Everything else is NEVER retried:
 *               - POST /internal/agents/run has no idempotency key (a retry creates a second run);
 *               - side-effecting endpoints (ingestion, indexing, deletes, resume, cancel) are not retried automatically
 *                 even where the AI documents them as safe, because the backend must decide (Phase 2+).
 *  tenant     : requires X-Workspace-Id / X-Assistant-Id / X-Knowledge-Base-Id (all three, trusted values only).
 *  stream     : text/event-stream response.
 */
const E = (method, path, o = {}) =>
  Object.freeze({ method, path, tenant: true, idempotent: false, stream: false, ...o });

const RunStatus = z.enum(['RUNNING', 'APPROVAL_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELLED']);
export const schemas = Object.freeze({
  runResult: z.object({ runId: z.string(), status: RunStatus }).passthrough(),
  ragQueryResponse: z
    .object({ answer: z.string(), status: z.string(), knowledgeVersion: z.number() })
    .passthrough(),
  ingestionJob: z.object({ jobId: z.string(), status: z.string() }).passthrough(),
  health: z.object({}).passthrough(),
});

export const ENDPOINTS = Object.freeze({
  // public (no token / tenant)
  health: E('GET', '/health', { tenant: false, auth: false, idempotent: true, response: schemas.health }),
  healthLive: E('GET', '/health/live', {
    tenant: false,
    auth: false,
    idempotent: true,
    response: schemas.health,
  }),
  healthReady: E('GET', '/health/ready', {
    tenant: false,
    auth: false,
    idempotent: true,
    response: schemas.health,
  }),
  // RAG
  ragQuery: E('POST', '/internal/rag/query', { response: schemas.ragQueryResponse }),
  ragQueryStream: E('POST', '/internal/rag/query/stream', { stream: true }),
  ragRetrieve: E('POST', '/internal/rag/retrieve', { idempotent: true }),
  // ingestion / knowledge
  ingestionJobCreate: E('POST', '/internal/ingestion/jobs', { response: schemas.ingestionJob }), // accepts an AI-side idempotencyKey in the body
  ingestionJobGet: E('GET', '/internal/ingestion/jobs/{jobId}', {
    idempotent: true,
    response: schemas.ingestionJob,
  }),
  knowledgeIndexApproved: E('POST', '/internal/knowledge/index-approved'),
  knowledgeReindex: E('POST', '/internal/knowledge/reindex'),
  knowledgeSourceDelete: E('DELETE', '/internal/knowledge/sources/{sourceId}'),
  // agent factory
  agentsAnalyze: E('POST', '/internal/agents/analyze'),
  agentsClarify: E('POST', '/internal/agents/clarify'),
  agentsGenerate: E('POST', '/internal/agents/generate'),
  agentsValidate: E('POST', '/internal/agents/validate', { idempotent: true }),
  agentsBuild: E('POST', '/internal/agents/build', { idempotent: true }),
  agentsTest: E('POST', '/internal/agents/test'),
  agentsPrepareDeployment: E('POST', '/internal/agents/prepare-deployment', { idempotent: true }),
  // agent runtime
  agentsRun: E('POST', '/internal/agents/run', { response: schemas.runResult }), // NEVER retried: no idempotency key
  agentsRunStream: E('POST', '/internal/agents/run/stream', { stream: true }), // NEVER retried
  agentsRunGet: E('GET', '/internal/agents/runs/{runId}', { idempotent: true, response: schemas.runResult }),
  agentsRunResume: E('POST', '/internal/agents/runs/{runId}/resume'), // streams when body.stream === true
  agentsRunCancel: E('POST', '/internal/agents/runs/{runId}/cancel'),
  // tools
  toolsList: E('GET', '/internal/tools', { idempotent: true }),
  toolsValidate: E('POST', '/internal/tools/validate', { idempotent: true }),
});

export const TENANT_HEADERS = Object.freeze({
  workspaceId: 'X-Workspace-Id',
  assistantId: 'X-Assistant-Id',
  knowledgeBaseId: 'X-Knowledge-Base-Id',
});
export const TOKEN_HEADER = 'X-Internal-Service-Token';
export const REQUEST_ID_HEADER = 'X-Request-Id';
/** Body keys the AI accepts for tenant echo; the backend never lets a caller set them to anything but the trusted value. */
export const BODY_TENANT_KEYS = Object.freeze(['workspaceId', 'assistantId', 'knowledgeBaseId']);

/** The callbacks the AI makes to THIS backend (BACKEND_INTEGRATION.md §4). Paths are exact and have no /api/v1 prefix. */
export const CALLBACKS = Object.freeze([
  {
    key: 'entitlements',
    method: 'GET',
    path: '/internal/ai/workspaces/:workspaceId/entitlements',
    tenantHeaders: true,
  },
  {
    key: 'activeVersion',
    method: 'GET',
    path: '/internal/ai/knowledge-bases/:kbId/active-version',
    tenantHeaders: true,
  },
  { key: 'approvalCreate', method: 'POST', path: '/internal/ai/approvals', tenantHeaders: true },
  { key: 'approvalGet', method: 'GET', path: '/internal/ai/approvals/:approvalId', tenantHeaders: true },
  {
    key: 'approvalRevoke',
    method: 'POST',
    path: '/internal/ai/approvals/:approvalId/revoke',
    tenantHeaders: true,
  },
  { key: 'escalation', method: 'POST', path: '/internal/ai/escalations', tenantHeaders: true },
  { key: 'runStatus', method: 'POST', path: '/internal/ai/agent-runs/:runId/status', tenantHeaders: true },
  { key: 'knowledgeGap', method: 'POST', path: '/internal/ai/knowledge-gaps', tenantHeaders: true },
  {
    key: 'knowledgePublished',
    method: 'POST',
    path: '/internal/ai/knowledge-published',
    tenantHeaders: true,
  },
  { key: 'jobStatus', method: 'POST', path: '/internal/ai/jobs/:jobId/status', tenantHeaders: false }, // token only
]);
