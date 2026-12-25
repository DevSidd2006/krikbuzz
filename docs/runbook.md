# Krikbuzz Operational Runbook

Practical day-to-day procedures for running, verifying, troubleshooting, and rolling back Krikbuzz. For hosting architecture and release gates, see [deployment.md](deployment.md).

## 1. Local environments

### Full stack in Docker Compose (production-like)
Requires Docker Desktop running locally.

```powershell
Copy-Item .env.example .env
# Edit .env to set POSTGRES_PASSWORD and a >=32-char JWT_SECRET
docker compose up --build -d
docker compose ps
node infra/scripts/smoke-check.mjs http://127.0.0.1:4000
```

- Web UI (nginx reverse proxy): `http://127.0.0.1:8080`
- API direct: `http://127.0.0.1:4000` (proxies through nginx at `http://127.0.0.1:8080/api/`)
- WebSocket through nginx: `ws://127.0.0.1:8080/ws`
- Postgres/Redis are bound to `127.0.0.1` only (`55432` / `56379`) and isolated on the `internal` Docker network.

### Backing stores in Compose + Node dev servers (fast iteration)
```powershell
docker compose up -d postgres redis
# In backend/api: npm run dev (uses PORT=4000)
# In frontend/web: npm run dev (Vite proxies /api and /ws to localhost:4000)
```

## 2. Database migrations

Current migrations in `backend/api/migrations/`:
- `001_init.sql` (base schema)
- `002_innings_summary_source.sql` (additive summary source column)
- `003_match_details.sql` (additive toss columns + check constraint; **currently pending locally until PostgreSQL is started**)

Rules:
1. Take a PostgreSQL backup/snapshot before running migrations in staging or production.
2. Run migrations from `backend/api`: `npm run migrate` (additive and idempotent).
3. Never drop columns or tables during an application rollback.
4. After running `003_match_details.sql` on a disposable or staging DB, verify the opt-in PostgreSQL tests:
   ```powershell
   $env:PG_TEST_DATABASE_URL = "<disposable-postgres-url>"
   npm --prefix backend/api exec vitest run tests/pgStore.leaderboard.test.ts tests/pgStore.summaries.test.ts --no-file-parallelism
   ```

## 3. Health vs readiness probes

| Endpoint | Purpose | Healthy response | Failure behavior |
| --- | --- | --- | --- |
| `GET /api/health` | Liveness probe | `200 {"status":"ok"}` | `503` if database check fails |
| `GET /api/ready` | Readiness probe (`Cache-Control: no-store`) | `200 {"status":"ready","checks":{"database":"ok","sportscore":{...}}}` | `503` only if database fails; stays `200` if SportScore is in cooldown/rate-limited |
| `GET /healthz` (nginx) | Web container liveness | `200 ok` | Non-200 restarts web container |

Check SportScore status fields in `/api/ready`:
- `requestsUsed24h` / `requestBudget24h` (default `8000`, headroom under ~10,000/24h/IP free tier)
- `cooldownActive` / `retryAfterSeconds` (upstream `429` or 3 consecutive `5xx`/network failures)

## 4. Incident playbooks

### SportScore 429 or outage
- Impact: `/real-matches` serves stale cached scores with a warning, or `503` on cold cache. Demo simulator, auth, chat, predictions, and `/api/ready` stay up.
- Action: Do not restart in a loop (restarting clears in-memory cache and budget tracking). Inspect `checks.sportscore` on `/api/ready`. If sustained, set `SPORTSCORE_ENABLED=false` temporarily or escalate the licensed-provider decision.

### Database unavailable (`503` on `/api/health` and `/api/ready`)
- Impact: API cannot serve persistent reads/writes.
- Action: Verify managed PostgreSQL status, TLS cert expiry, connection limit, and network rules. Do not switch production to `STORAGE_DRIVER=memory`.

### Redis unavailable
- Impact: Rate limiter fails open with warning logs; cross-instance WebSocket fan-out degrades to single-instance. SportScore 24h budget/cooldown remains enforced in-process.
- Action: Check managed Redis status, memory pressure, and TLS URL. After recovery, re-run `npm --prefix backend/api run check:public-realtime` to confirm fan-out.

### Local API running stale build
- Symptom: `node infra/scripts/smoke-check.mjs http://127.0.0.1:4000` reports `GET /api/ready` HTTP `404`.
- Action: Rebuild (`npm --prefix backend/api run build`) and restart the process serving port `4000`, then rerun the smoke check.

## 5. Rollback procedure

1. Re-deploy the previous immutable `krikbuzz-api` image digest (do not rebuild from mutable tags).
2. Promote the previous frontend deployment (Vercel rollback or previous `krikbuzz-web` image digest).
3. Run `node infra/scripts/smoke-check.mjs https://<api-host>` and confirm `200` on `/api/health` and `/api/ready`.
4. Do not revert additive migrations (`001`–`003`) or wipe PostgreSQL/Redis volumes.

## 6. Offline validation & smoke checks

Run anytime without Docker daemon running:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra/scripts/validate-infra.ps1
```

Run against a live API (local or production):
```powershell
node infra/scripts/smoke-check.mjs http://127.0.0.1:4000
# Include real-matches check:
$env:CHECK_REAL_MATCHES='true'; node infra/scripts/smoke-check.mjs http://127.0.0.1:4000
```

## 7. Exact external decisions required before production launch

1. **Hosting target & region**: Approve always-on Node/container host for `backend/api` (Railway, Render, Fly.io, or container VM) and frontend target (Vercel Hobby/Pro or self-hosted `infra/docker/web.Dockerfile`).
2. **Domain & TLS**: Provide public domain(s) (e.g. `app.<domain>`, `api.<domain>`) and DNS access for HTTPS/WSS certificates.
3. **Managed data services**: Approve and provision managed PostgreSQL 16 and Redis 8 with TLS, automated backups, and region co-location with the API.
4. **Budget ceiling**: Confirm monthly spend ceiling for API compute, managed PostgreSQL/Redis, domain, and whether to stay on SportScore's free attributed feed or budget a licensed cricket API.
5. **Secrets & rotation**: Rotate previously exposed Groq/NVIDIA/OpenRouter keys, replace committed test-admin password, generate production `JWT_SECRET` (≥32 chars), and set exact `TRUST_PROXY_HOPS` for the chosen host topology.
6. **Follow-up code sync outside DevOps scope**: Sync `backend/api/.env.example` with the `SPORTSCORE_*` keys already documented in root `.env.example`, and resolve high-severity `npm audit` findings before switching CI audit from report-only to blocking.
