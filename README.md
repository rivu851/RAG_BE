# RAGBOT_BE — backend (Phase 1: foundation)

Express 5 · ES Modules · MongoDB (Mongoose) · Redis/BullMQ · AWS SDK v3 (S3) · Zod · Pino · Jest/Supertest. Node ≥ 24.

This is the **control plane / API gateway** for RAGBOT. AI work is delegated to [RAG_AI](https://github.com/rivu851/RAG_AI) (pinned contract: commit `e7af266`). Phase 1 contains infrastructure only — **no** registration/login, CRUD, ingestion, chat, agents, approvals, widgets or billing yet.

## Quick start

```powershell
npm ci
copy .env.example .env      # then edit; never commit .env
npm run check:config        # validates env, prints a redacted summary
npm run dev                 # nodemon (API)       http://localhost:5000
npm run worker              # BullMQ workers (separate process, needs REDIS_URL)
```

Development runs without MongoDB/Redis/AI; `/health/ready` then returns **503** and says which dependency is `down` or `not_configured`.

## Scripts

| Script | Purpose |
|---|---|
| `dev` / `start` | nodemon / node `server.js` |
| `worker` | worker process |
| `test`, `test:unit`, `test:integration`, `test:security`, `test:coverage` | Jest (mocked infra) |
| `lint`, `format` | ESLint / Prettier |
| `check:config` | validate env |
| `check:ai` | probe the AI service (read-only) |
| `openapi:export` | write `docs/openapi.json` |

Live tests (`tests/integration/live`) are skipped unless `RUN_LIVE_TESTS=1` and the service variables are set.

## Endpoints (Phase 1)

`GET /health`, `/health/live`, `/health/ready`, `/api/v1/health`; Swagger UI at `/api/docs` and `/api/openapi.json` (development only by default). AI callbacks under `/internal/ai/*` exist but answer **501** after authentication.

## Environment

See `.env.example` (all variables documented). Production requires: `MONGODB_URI`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_SERVICE_TOKEN` (≥32 chars, distinct secrets), `AI_SERVICE_BASE_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `S3_*`. `TRUST_PROXY=true` is rejected.

## Docker

`docker compose up --build` starts `api`, `worker` and `redis` (MongoDB = Atlas via `MONGODB_URI`). **Not verified** in the authoring environment (Docker not installed).

## Docs

`docs/ARCHITECTURE.md`, `docs/AI_INTEGRATION.md`, `docs/DATABASE_OWNERSHIP.md`, `docs/openapi.json`.

## Security notes

Constant-time internal-token check with no dev bypass; no secrets in logs/health/errors; tenant-scoped repositories; private tenant-prefixed storage keys; fail-closed auth scaffolds. Do not expose `/internal/*` publicly.
