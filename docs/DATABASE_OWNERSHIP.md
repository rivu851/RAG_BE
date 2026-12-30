# Database ownership

Source of truth: **RAG_AI @ `e7af2663bf389d4ea8b91a0ba53e353d63aa8dd3`** (`docs/BACKEND_INTEGRATION.md` §6; collection names confirmed in `app/repositories/*.py` and `app/agentic/memory/checkpoint_store.py`). Both services may use the same MongoDB cluster; **each collection has exactly one writer**.

## Backend-owned (this repository writes these)

| Collection | Tenant key | Notes |
|---|---|---|
| `users` | – (global) | Platform identities; accessed via `GlobalRepository`. |
| `workspaces` | `_id` is the workspaceId | Tenant root. |
| `memberships` | `workspaceId` | User ↔ workspace + role (`OWNER/ADMIN/EDITOR/VIEWER`). |
| `assistants` | `workspaceId` | Carries the product mode (`RAG_ONLY` / `AGENTIC_RAG`). |
| `knowledge_bases` | `workspaceId` | |
| `knowledge_sources` | `workspaceId` | Backend's registry of sources. **Not** the AI's `sources`. |
| `agent_specs` | `workspaceId` | Backend owns `PUBLISHED`; stores the TESTED spec JSON with unchanged `specHash`. |
| `tools` | `workspaceId` | Tool registry; secrets only as `credentialRef`. |
| `deployments` | `workspaceId` | One `ACTIVE` per assistant; previous becomes `SUPERSEDED`. |
| `widgets` | `workspaceId` | One per assistant. Public visitors find theirs by `publicKey`. |
| `conversations`, `messages` | `workspaceId` | |
| `unanswered_questions` | `workspaceId` | Backend review list fed by AI `knowledge-gaps` callbacks, one document per `gapId`. **Not** the AI's `knowledge_gaps`. |
| `approved_qa` | `workspaceId` | Human-approved answers, indexed through the AI. |
| `action_approvals` | `workspaceId` | Authoritative approval records the AI re-fetches before executing a side effect. |
| `subscriptions`, `usage_records` | `workspaceId` | Entitlements (`GET /internal/ai/workspaces/{ws}/entitlements`). |
| `audit_logs` | `workspaceId` | |

## AI-owned (the backend must never write these)

`sources`, `documents`, `chunks`, `knowledge_state`, `ingestion_jobs`, `knowledge_gaps`, `agent_runs`, `agent_checkpoints`, `agent_checkpoint_writes`, `tool_execution_records`, `agent_concurrency_leases`.

The backend reads AI state **only through the AI HTTP API** (e.g. `GET /internal/ingestion/jobs/{jobId}`, `GET /internal/agents/runs/{runId}`), never by querying these collections. `src/models/ownership.js` encodes both lists and `assertBackendOwned()` guards against accidental use.

## Tenant-scoping rules

* Tenant-owned collections are accessed only through `TenantRepository`, built from a branded `TenantContext` created by server-side code (Phase 2: from the authenticated membership).
* Filters can never override `workspaceId`; supplied `workspaceId` keys are rejected; updates cannot change `workspaceId`/`_id`; aggregations get the tenant `$match` as stage 0 and may not use `$lookup`/`$unionWith`/`$out`/`$merge`/`$function`.
* **Status:** `users`, `workspaces`, `memberships`, `assistants`, `knowledge_bases`, `knowledge_sources`, `conversations`, `messages`, `unanswered_questions` and `widgets` have full schemas and indexes (`npm run db:indexes` in production); the other models are still scaffolds (collection name + `workspaceId`).
