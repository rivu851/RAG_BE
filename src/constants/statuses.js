// Lifecycle constants copied from the pinned AI contracts (RAG_AI e7af266: app/schemas/knowledge.py, app/schemas/agent.py,
// docs/BACKEND_INTEGRATION.md). Keep in sync with docs/AI_INTEGRATION.md.
const freeze = (o) => Object.freeze({ ...o });
const same = (...v) => freeze(Object.fromEntries(v.map((x) => [x, x])));

export const SOURCE_STATUS = same('REGISTERED', 'PROCESSING', 'READY', 'FAILED'); // AI SourceStatus
export const SOURCE_TYPE = freeze({
  WEBSITE_URL: 'website_url',
  WEBSITE_CRAWL: 'website_crawl',
  SITEMAP: 'sitemap',
  FILE: 'file',
  RAW_TEXT: 'raw_text',
  APPROVED_QA: 'approved_qa',
});
export const INGESTION_JOB_STATUS = same('QUEUED', 'RUNNING', 'RETRYING', 'SUCCEEDED', 'FAILED'); // AI JobStatus
export const INGESTION_JOB_TYPE = same('INGEST', 'REINDEX', 'DELETE');
// Backend-side knowledge indexing view (derived from the above; Phase 2 may refine).
export const KNOWLEDGE_INDEXING_STATUS = same('NOT_INDEXED', 'QUEUED', 'INDEXING', 'READY', 'FAILED');

export const AGENT_SPEC_STATUS = same('DRAFT', 'VALIDATED', 'BUILT', 'TESTED', 'PUBLISHED'); // AI AgentStatus; backend owns PUBLISHED
export const DEPLOYMENT_STATUS = same('ACTIVE', 'SUPERSEDED', 'DISABLED'); // deployments contract (BACKEND_INTEGRATION §5.2)
export const APPROVAL_STATUS = same('PENDING', 'APPROVED', 'DENIED', 'EXPIRED', 'REVOKED'); // AI ApprovalStatus
export const AGENT_RUN_STATUS = same('RUNNING', 'APPROVAL_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELLED'); // AI RunStatus
export const TOOL_ADAPTER_TYPE = freeze({ RAG: 'rag', CRM: 'crm', EMAIL: 'email', REST_API: 'rest_api' });
// Backend review state of a question the assistant could not answer
export const QUESTION_STATUS = same('OPEN', 'RESOLVED', 'DISMISSED');
export const SUBSCRIPTION_STATUS = same('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED'); // backend-defined scaffold

// Backend view of a knowledge source (KnowledgeSource.status).
export const SOURCE_STATE = same('PENDING_UPLOAD', 'QUEUED', 'PROCESSING', 'READY', 'FAILED', 'DELETING');
export const SOURCE_STATE_VALUES = Object.freeze(Object.values(SOURCE_STATE));
