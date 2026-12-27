# AI service integration

Pinned contract: **RAG_AI @ `f585ade8b18be551755cd429b3a2bab2a4885c4e`** — `docs/BACKEND_INTEGRATION.md`, `docs/openapi-internal.json`, `docs/PRODUCTION_READINESS.md`. Re-verify these when the AI repo changes; the backend must not invent endpoints, payloads or headers.

## Backend → AI (`src/integrations/ai/`)

* Base URL `AI_SERVICE_BASE_URL`; every `/internal/**` call carries `X-Internal-Service-Token` plus **all three** tenant headers `X-Workspace-Id`, `X-Assistant-Id`, `X-Knowledge-Base-Id`, taken from a trusted `TenantContext` (never from request input). A body that names a different tenant is rejected locally (the AI would answer `400 tenant_scope_violation`).
* `X-Request-Id` is propagated. Public AI health (`/health`, `/health/live`, `/health/ready`) is called without credentials.
* `ai.contracts.js` lists every endpoint with an `idempotent` flag; `ai.client.js` is the only code that talks to the AI.
* **Retries:** only endpoints flagged idempotent (GETs, `rag/retrieve`, `agents/validate|build|prepare-deployment`, `tools/validate`, health) are retried — max 2 retries, exponential backoff, only for 429/502/503/504 and network errors, never after caller abort. **`/agents/run`, resume, cancel, ingestion creation, indexing, reindex, delete and all streams are never retried** (no idempotency key; a retry could repeat side effects).
* **Errors** are normalized (`ai.errors.js`): 401→502 `AI_AUTH_FAILED` (a misconfigured token is *our* fault, not the user's), 403 `entitlement_required`→403, 404/409/422/429 preserved, 5xx→502, 503→503, timeout→504, connection failure→503, abort→499. Upstream bodies/messages are never forwarded; only a sanitized upstream code and status are kept.
* **Streaming:** `client.stream()` returns an async iterator of parsed SSE events (`event: <type>\ndata: <json>`); `pipeSseToResponse` relays frames in the AI's format (not the JSON envelope) and aborts upstream when the browser disconnects.
* Responses are validated with permissive Zod schemas (`passthrough`) → `AI_CONTRACT_VIOLATION` (502) on shape mismatch.

## AI → Backend callbacks (`src/routes/internal.routes.js`)

Mounted at the **exact AI paths (no `/api/v1`)**, behind `X-Internal-Service-Token` (constant-time compare, no dev bypass; unconfigured ⇒ 503):

| Method | Path | Status |
|---|---|---|
| GET | `/internal/ai/workspaces/{workspaceId}/entitlements` | implemented |
| GET | `/internal/ai/knowledge-bases/{kbId}/active-version` | implemented |
| POST | `/internal/ai/approvals` | 501 |
| GET | `/internal/ai/approvals/{approvalId}` | 501 |
| POST | `/internal/ai/approvals/{approvalId}/revoke` | 501 |
| POST | `/internal/ai/escalations` | 501 |
| POST | `/internal/ai/agent-runs/{runId}/status` | 501 |
| POST | `/internal/ai/knowledge-gaps` | implemented |
| POST | `/internal/ai/knowledge-published` | implemented |
| POST | `/internal/ai/jobs/{jobId}/status` (token only) | implemented |

Returning **501 (not a fake success)** is deliberate: the AI treats entitlements and approvals as authoritative and fails closed, so a placeholder "enabled" would be a security hole. Token authentication proves only that the caller is the AI service; every handler must also verify that the workspace/assistant/KB exist and belong together (`services/aiCallback.service.js`). Callbacks are at-most-once and best-effort on the AI side, so handlers must be idempotent.

### Implemented callbacks

They answer with plain JSON, not the public API envelope, because the AI reads the fields at the top level.

* `entitlements` → `{serviceMode, enabled}`. `AGENTIC_RAG` only when the workspace is granted it **and** the assistant is in that mode; `enabled` is false for a disabled assistant or suspended workspace.
* `active-version` → `{activeVersion}` from `knowledge_bases.activeVersion`.
* `knowledge-published` → raises `activeVersion` to the published version (never lowers it). Publication is therefore automatic. The AI sends this once without retrying, so a lost event leaves the previous version live until the next publish.

* `jobs/{jobId}/status` → finishes the knowledge source that was given this job id. The AI calls it once, best-effort, so unfinished sources are also polled when they are read.

Assistants of one workspace may share a knowledge base: the AI scopes knowledge by workspace and knowledge base, so publishing is visible to all of them.

Block `/internal/*` at the ingress so browsers can never reach it.

## Contract facts the backend relies on

* Lifecycle enums (SourceStatus, JobStatus, AgentStatus, ApprovalStatus, RunStatus, …) live in `src/constants/statuses.js`, copied from the AI contracts. The backend owns `PUBLISHED` and creates `deployments`.
* Approval: the AI re-fetches the approval and executes only if `APPROVED`, unexpired, ids/`actionHash` match, `reviewedBy` is present and (default) ≠ `requestedBy`, and not already consumed.
* Publication: store the TESTED spec with unchanged `specHash` → `agent_specs.status=PUBLISHED` → new ACTIVE `deployments` doc, previous → `SUPERSEDED`.

## Verification status

The backend → AI client is verified against **mocked** transports only; `npm run check:ai` and `tests/integration/live/` exist for that and are **UNVERIFIED** until run against a real deployment.
