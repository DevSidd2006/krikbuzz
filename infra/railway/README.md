# Railway Cloud Transition Prep (`welcoming-stillness`)

Verified read-only on `2026-12-25` (IST) without modifying cloud resources, rotating secrets, or publishing any deployment.

## 1. Confirmed Railway Resources

- **Account**: Siddhartha Kushwaha (`forthirdpartyapps2006@gmail.com`)
- **Workspace**: Siddhartha Kushwaha's Projects (`8b542e25-540f-4f52-b6fa-07f4cc71ac2d`) — **trial plan**, `$5.00` credits available, `$0.04` usage so far (`$0.00` invoiced, no usage limit set).
- **Project**: `welcoming-stillness` (`d79cb7ef-abcf-4199-be02-e4f0be31bcfa`)
- **Environment**: `production` (`8f849a3e-68b0-4b04-94ad-45c3feb3d951`)

| Service | ID | Image | Status | Live Region | Volume | Public Proxy | Backups |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `Postgres` | `02d837ca-336f-4494-976b-8958ce8aa235` | `ghcr.io/railwayapp-templates/postgres-ssl:18` | `SUCCESS` (1/100 conn, 8.5 MB data, empty app schema) | `iad` (US East) | 500 MB (`103.5 MB` used, 21%) | None live | 0 / none |
| `Redis` | `d06878ff-0090-460c-9adb-f8c4519545b9` | `redis:8.2` (`8.2.13`) | `SUCCESS` (1/10000 clients, 0 keys, RDB active, AOF off) | `iad` (US East) | 500 MB (`32.2 MB` used, 6%) | None live | 0 / none |

## 2. Pending Staged Changes Requiring Review (NOT Committed)

Patch `de87f4f9-e289-48ae-9724-dc51840d61b8` has **6 staged changes** in `production`:

1. **Postgres** (4 changes): Removes `iad`, sets `asia-southeast1-eqsg3a` (Singapore, 1 replica), adds **TCP proxy on port `5432`**, and adds `DATABASE_PUBLIC_URL`.
2. **Redis** (2 changes): Removes `iad`, sets `asia-southeast1-eqsg3a` (Singapore, 1 replica).

### DevOps Recommendation
- **Region (`iad` → `asia-southeast1-eqsg3a`)**: Keeping the databases and API together in Singapore (`asia-southeast1-eqsg3a`) is better for India latency. Confirm this region move before committing the patch (both volumes are currently empty/fresh, `8.5 MB` / `0` keys, so moving now is low-risk).
- **Postgres TCP proxy (`5432`)**: **Do NOT leave Postgres publicly exposed** unless temporarily needed for a one-off local migration/test. If the API runs inside `welcoming-stillness`, remove the TCP proxy and connect privately via `${{Postgres.DATABASE_URL}}` and `${{Redis.REDIS_URL}}`.

## 3. Compatibility Findings

- **PostgreSQL major version**: Railway runs **PostgreSQL 18** (`postgres-ssl:18`), whereas local `compose.yaml` and CI currently run `postgres:16-alpine`. Verify migrations `001`–`003` and the 2 PostgreSQL opt-in tests against Postgres 18 before relying on it for production.
- **Startup migrations**: `backend/api/src/server.ts` runs `runMigrations(pool)` automatically on boot using `backend/api/migrations/` (already copied into `backend/api/Dockerfile`).
- **Docker root directory**: Deploy the Railway API service with root directory `backend/api` and builder `DOCKERFILE` (`backend/api/Dockerfile`).
- **Healthcheck path**: Configure Railway's healthcheck to `GET /api/ready` (readiness, returns `200` when DB is ok even if SportScore is in cooldown) or `GET /api/health` (liveness).
- **Proxy hops**: Railway's edge proxy adds 1 hop, so set `TRUST_PROXY_HOPS=1` and verify `X-Forwarded-For` on the first staging deploy.
- **Backups**: Neither database has scheduled backups yet. Enable scheduled Postgres backups before storing real user or prediction data.

## 4. Safest Next Deployment Sequence (Requires Explicit Approval)

1. Decide on staged patch `de87f4f9-e289-48ae-9724-dc51840d61b8` (approve region move to Singapore; recommend dropping the public Postgres TCP proxy `5432`).
2. Confirm trial credit vs paid Hobby/Pro plan and set a Railway usage limit in the workspace before deploying always-on API compute.
3. Rotate previously exposed AI keys (`GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`) and replace the test-admin password before adding them to Railway.
4. Create an **API service** inside `welcoming-stillness` (`production`) in the same region as Postgres/Redis, pointing to `backend/api/Dockerfile`.
5. Set service variables using [api.env.example](api.env.example) (`${{Postgres.DATABASE_URL}}`, `${{Redis.REDIS_URL}}`, fresh `JWT_SECRET` ≥32 chars, exact `CORS_ORIGIN`, `TRUST_PROXY_HOPS=1`, `AI_PROVIDER=none` initially).
6. Verify first boot via `node infra/scripts/smoke-check.mjs https://<api-host>` (checks `/api/health`, `/api/ready`, and migrations `001`–`003`).
7. Enable scheduled backups on `Postgres`, then run `npm --prefix backend/api run check:public-realtime` against the staging URL.
8. Connect the frontend (e.g., Vercel pointing to `frontend/web` with `VITE_API_BASE` and `VITE_WS_BASE`).
