# RAGBOT_BE — backend (Phase 2 in progress: identity, knowledge and test chat)

Express 5 · ES Modules · MongoDB (Mongoose) · Redis/BullMQ · AWS SDK v3 (S3) · Zod · Pino · Jest/Supertest. Node ≥ 24.

This is the **control plane / API gateway** for RAGBOT. AI work is delegated to [RAG_AI](https://github.com/rivu851/RAG_AI) (pinned contract: commit `f585ade`). Built: accounts, workspaces, members and roles, assistants, knowledge bases, knowledge sources (text, web pages, file uploads), chat for signed-in members, the list of unanswered questions, and five of the AI callbacks. **Not built yet:** the public website widget, human-approved answers, agents, approvals or billing.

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
| `db:indexes` | create the required indexes (**run once on every production deployment**) |
| `workspace:mode` | `-- <workspaceId> <RAG_ONLY\|AGENTIC_RAG>`: grant or remove the agent entitlement |

The account, tenancy and callback tests need a real MongoDB and are skipped without it: `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test` (a throwaway database is created and dropped).

Live tests (`tests/integration/live`) are skipped unless `RUN_LIVE_TESTS=1` and the service variables are set.

## Endpoints

* Health: `GET /health`, `/health/live`, `/health/ready`, `/api/v1/health`.
* Accounts: `POST /api/v1/auth/register|login|refresh|logout`, `GET /api/v1/auth/me`. The access token is returned in the body (`Authorization: Bearer`); the refresh token is an httpOnly, `SameSite=Strict` cookie that rotates on every use.
* Workspaces: `GET|POST /api/v1/workspaces`, `GET|PATCH /api/v1/workspaces/{workspaceId}`, and under it `members`, `assistants`, `knowledge-bases`. The workspace in the path is checked against the caller's membership; someone else's answers 404.
* Under `/api/v1/workspaces/{workspaceId}/assistants/{assistantId}`:
  * `sources`: add `raw_text`, `website_url`, `website_crawl`, `sitemap` or `file`. A file returns an `upload` link; `PUT` the bytes to it, then call `sources/{id}/sync`. `sync` also retries and re-indexes. Status: `PENDING_UPLOAD → QUEUED → PROCESSING → READY | FAILED`.
  * `conversations/messages` (JSON) and `conversations/messages/stream` (SSE: `meta`, `token`*, `final` or `error`), plus the conversation and message lists, and renaming or deleting your own conversation.
  * Website widget: `GET`/`PUT .../assistants/:assistantId/widget` for members; visitors use `GET /widget/:key` and `POST /widget/:key/messages` (SSE, no sign-in). Capped at 20 questions per visitor in 5 minutes and 500 per widget a day. Visitors all share one address unless `TRUST_PROXY` matches the proxies in front.
  * `unanswered`: questions the assistant could not answer (`?status=OPEN|RESOLVED|DISMISSED`); `PATCH unanswered/{id}` with `{"status"}` needs the content permission. Counts are as of the AI's last report (1st, 10th, 50th, 250th time).
* AI callbacks under `/internal/ai/*`: `entitlements`, `active-version`, `knowledge-published` and `jobs/{jobId}/status` work; the rest answer **501** after authentication.

Full list: Swagger UI at `/api/docs` and `/api/openapi.json` (development only by default), or `docs/openapi.json`.

## Environment

See `.env.example` (all variables documented). Production requires: `MONGODB_URI`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_SERVICE_TOKEN` (≥32 chars, distinct secrets), `AI_SERVICE_BASE_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `S3_*`. `TRUST_PROXY=true` is rejected.

**Browser uploads** go straight to the bucket, so its CORS rules must allow `PUT` with `Content-Type` from the frontend origin.

## Docker

`docker compose up --build` starts `api`, `worker` and `redis` (MongoDB = Atlas via `MONGODB_URI`). **Not verified** in the authoring environment (Docker not installed).

## Docs

`docs/ARCHITECTURE.md`, `docs/AI_INTEGRATION.md`, `docs/DATABASE_OWNERSHIP.md`, `docs/openapi.json`.

## Security notes

Constant-time internal-token check with no dev bypass; no secrets in logs/health/errors; tenant-scoped repositories; private tenant-prefixed storage keys; bcrypt password hashes; rotating refresh tokens with reuse detection; fail-closed scaffolds for what is not built. Authenticated AI callbacks are exempt from the global rate limit. Do not expose `/internal/*` publicly.
