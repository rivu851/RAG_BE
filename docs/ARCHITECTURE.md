# Architecture

The Node.js backend is the **control plane and API gateway** of RAGBOT: it owns identity, tenancy, billing/entitlements, configuration, conversations and approvals, and delegates all AI work (RAG, ingestion, Agent Factory, LangGraph runtime) to the separate **RAG_AI** service over authenticated HTTP. It does **not** re-implement RAG or LangGraph.

```
Browser (Next.js) ──HTTPS /api/v1──▶ Backend (Express) ──/internal/* + service token + tenant headers──▶ RAG_AI (FastAPI)
                                       │  ▲                                                               │
                                       │  └────────── /internal/ai/* callbacks (token) ◀──────────────────┘
                                       ├── MongoDB Atlas (backend-owned collections)
                                       ├── Redis (BullMQ: ingestion, agent, callback, analytics — own prefix, never Celery's)
                                       └── S3-compatible storage (tenant-prefixed, private)
```

## Layers

`routes → middleware → controllers → services → repositories → models`, plus `integrations/` (AI, storage, billing, secrets), `queues/`+`workers/`, `events/`, `config/`, `constants/`, `utils/`.

* `app.js` builds the Express app from injected dependencies (no port, no connections) so it is testable with Supertest; `server.js` wires real infrastructure, handles signals and shuts down in order (HTTP → workers → queues → Redis → MongoDB).
* Request pipeline: request-id → pino-http → Helmet → CORS allowlist → health → rate limit → body limits → Mongo-injection guard → routes → 404 → central error handler.
* Responses: `{success, message, data, requestId}` / `{success:false, message, error:{code}, requestId}`; SSE relays the AI's native event format.
* Tenancy: `TenantContext` (branded, frozen, server-created) → `TenantRepository`. Global collections use `GlobalRepository`.
* Fail-closed scaffolds: plan/domain/platform-admin middleware return 501 until built; unfinished routers are not mounted.
* Config: Zod-validated env; production refuses to start on missing/weak config; dev tolerates missing services and readiness reports them (`up|down|not_configured`, required ones → 503).

## Known limitations

In-memory rate-limit store (per replica); no email verification or password reset; no billing (the agent entitlement is granted by an operator); models other than users, workspaces, memberships, assistants, knowledge bases, knowledge sources, conversations, messages, unanswered questions and widgets are scaffolds; website chat limits are in memory, per replica, and set in `widget.routes.js`; chat on an `AGENTIC_RAG` assistant answers from knowledge only (no agent runs yet); five internal callbacks still answer 501; secrets provider and billing are placeholders; Docker artifacts unverified; no live-service verification.
