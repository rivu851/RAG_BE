# AI service integration

Pinned contract: **RAG_AI @ `e7af2663bf389d4ea8b91a0ba53e353d63aa8dd3`** — `docs/BACKEND_INTEGRATION.md`, `docs/openapi-internal.json`, `docs/PRODUCTION_READINESS.md`. Re-verify these when the AI repo changes; the backend must not invent endpoints, payloads or headers.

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

| Method | Path | Phase 1 |
|---|---|---|
| GET | `/internal/ai/workspaces/{workspaceId}/entitlements` | 501 |
| GET | `/internal/ai/knowledge-bases/{kbId}/active-version` | 501 |
| POST | `/internal/ai/approvals` | 501 |
| GET | `/internal/ai/approvals/{approvalId}` | 501 |
| POST | `/internal/ai/approvals/{approvalId}/revoke` | 501 |
| POST | `/internal/ai/escalations` | 501 |
| POST | `/internal/ai/agent-runs/{runId}/status` | 501 |
| POST | `/internal/ai/knowledge-gaps` | 501 |
| POST | `/internal/ai/knowledge-published` | 501 |
| POST | `/internal/ai/jobs/{jobId}/status` (token only) | 501 |

Returning **501 (not a fake success)** is deliberate: the AI treats entitlements and approvals as authoritative and fails closed, so a placeholder "enabled" would be a security hole. Token authentication proves only that the caller is the AI service; Phase 2 handlers must still verify that the workspace/assistant/KB exist and belong together. Callbacks are at-most-once and best-effort on the AI side, so handlers must be idempotent.

Block `/internal/*` at the ingress so browsers can never reach it.

## Contract facts the backend relies on

* Lifecycle enums (SourceStatus, JobStatus, AgentStatus, ApprovalStatus, RunStatus, …) live in `src/constants/statuses.js`, copied from the AI contracts. The backend owns `PUBLISHED` and creates `deployments`.
* Approval: the AI re-fetches the approval and executes only if `APPROVED`, unexpired, ids/`actionHash` match, `reviewedBy` is present and (default) ≠ `requestedBy`, and not already consumed.
* Publication: store the TESTED spec with unchanged `specHash` → `agent_specs.status=PUBLISHED` → new ACTIVE `deployments` doc, previous → `SUPERSEDED`.

## Verification status

Everything above is verified against **mocked** transports only. No live AI service was contacted from this repository; `npm run check:ai` and `tests/integration/live/` exist for that and are **UNVERIFIED** until run against a real deployment.
