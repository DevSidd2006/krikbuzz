# Deployment readiness and release plan

## Latest live check

On 27 December 2026 (IST), `https://krikbuzz.devsidd.tech` returned HTTP 200. The Railway API `/api/ready` returned HTTP 200 with `database: "ok"` and `sportscore.enabled: true`. An admin-triggered 50-client WebSocket check passed with 144 ms maximum delivery time against the 1,000 ms target; reconnect replay and the next live ball also passed. The repository head at this check was `8339b73`. These checks do not prove which commit Vercel or Railway currently serves.

## Historical infrastructure snapshot

The inventory below was verified on 26 December 2026 (IST). Image tags, deployment IDs, credits, service settings, and blockers in this snapshot may have changed since then; confirm them in the hosting dashboards before a release or rollback.

- **Source control**: Public `DevSidd2006/krikbuzz` repository on GitHub (default branch `master`), current deployed commit `f1cf8018d031a03e1d10c3f7854bfc8f0b579efb`.
- **Frontend (Vercel)**: Project `krikbuzz` (`prj_tbmAN5HrMRYUIjpFqK7J17jpDUX6`), latest production deployment `dpl_4AzQwDfB3CDtUteCqVv4Qceto4ww` (`READY`, auto-synced to `master` at `f1cf8018d031a03e1d10c3f7854bfc8f0b579efb`). Verified production domains: `https://krikbuzz.devsidd.tech` and `https://krikbuzz-gamma-eight.vercel.app`.
- **Backend & data (Railway)**: Project `welcoming-stillness` (`d79cb7ef-abcf-4199-be02-e4f0be31bcfa`), environment `production` (`8f849a3e-68b0-4b04-94ad-45c3feb3d951`), workspace on **trial plan** (`$5.00` credits available, `$0.06` used, `$0.00` invoiced, projected `$0.07`). **No staged changes** are pending.
  - `krikbuzz-api-staging` (`aefcb0fb-1b17-401a-8cec-75b17cf7529e`): `SUCCESS`, pinned to immutable image `sidd1969/krikbuzz-api:f1cf801` (digest `sha256:a29cb9efa289ed896ff58ed496af4c16450e8ec1fa428893cc2ed0f958890feb`), 1 replica in `asia-southeast1-eqsg3a`. Healthcheck `/api/ready`, CDN and tracing enabled, `STORAGE_DRIVER=postgres`, `DEMO_SIMULATOR_ENABLED=true`, `SPORTSCORE_ENABLED=false`.
    - Live domain: `https://krikbuzz-api-staging-production.up.railway.app` (`/api/health` HTTP 200, `/api/ready` HTTP 200 with `database: "ok"`).
    - Custom domain `krikbuzz-api.devsidd.tech`: `CNAME` propagated to `juc77pd5.up.railway.app`, **pending** `_railway-verify.krikbuzz-api.devsidd.tech` TXT ownership check (`CERTIFICATE_STATUS_TYPE_VALIDATING_OWNERSHIP`).
  - `Postgres` (`02d837ca-336f-4494-976b-8958ce8aa235`): `SUCCESS`, `ghcr.io/railwayapp-templates/postgres-ssl:18`, 1 replica in `asia-southeast1-eqsg3a`, 500 MB volume (`postgres-volume`, 106.6 MB / 21% used), **no public TCP proxy**, **0 backups / no schedule**, **PITR disabled**.
  - `Redis` (`d06878ff-0090-460c-9adb-f8c4519545b9`): `SUCCESS`, `redis:8.2`, 1 replica in `asia-southeast1-eqsg3a`, 500 MB volume (`redis-volume`).
- **Backups & plan limit**: Railway manual volume backups, automatic backup schedules, and PITR are unavailable on the current trial plan. An off-platform OpenBot routine now exports PostgreSQL through Railway private SSH daily at 03:00 IST. Archives are encrypted with Windows DPAPI for the current Windows user and saved in `C:\Users\Sid\OpenBot\Shared\Krikbuzz\backups`; the first live archive was restored successfully into an isolated PostgreSQL 18 container on 26 December 2026 (134 balls, 2 predictions, 3 users). The routine needs this Windows host running and its Railway CLI signed in; it does not replace Railway managed backups or PITR.
- **Local development**: Local Docker PostgreSQL 16 (`127.0.0.1:55432`) and Redis 8.2 (`127.0.0.1:56379`) are healthy development resources (not public release infrastructure). Note the **PostgreSQL 16 (local/CI) vs 18 (Railway)** major-version gap.
- **Other connected accounts**: Cloudflare currently has no zones, Workers, D1 databases, or KV namespaces used by Krikbuzz.
- Older pre-deployment notes remain in [infra/railway/README.md](../infra/railway/README.md) for historical context.

## Local container release check

Verified on 24 December 2026 without changing the running development servers:

- `docker build --tag krikbuzz-api:local-release backend/api` completed successfully from a clean build context.
- The image started as the non-root `node` user (UID 1000) with a read-only root filesystem, all Linux capabilities dropped, and `no-new-privileges` enabled.
- A disposable PostgreSQL 16 container became healthy, startup migrations created eight public tables, and `GET /api/health` returned exactly `{"status":"ok"}` with HTTP 200.
- A disposable Redis 8.2 container became healthy and returned `PONG`; the API startup log confirmed `storage=postgres, redis=true`.
- The disposable API, PostgreSQL, Redis, and network were removed after the check. Existing services on ports 4000, 5173, 55432, and 56379 were not restarted or modified.

CI now runs the PostgreSQL-only tests, the two-instance PostgreSQL/Redis integration probe, `docker compose config --quiet`, a report-only `npm audit --omit=dev --audit-level=high` check, the backend and web image builds, and a hardened container health/readiness smoke test (`/api/health` and `/api/ready`, with `SPORTSCORE_ENABLED=false`). The CI dependencies are disposable GitHub Actions service containers, not production infrastructure.

For local production-like full-stack runs, use root [compose.yaml](../compose.yaml) with [.env.example](../.env.example), [infra/docker/web.Dockerfile](../infra/docker/web.Dockerfile), and [infra/nginx/default.conf](../infra/nginx/default.conf). Operational procedures live in [runbook.md](runbook.md).

## Supported deployment shape

Use a platform that supports a continuously running Node process and raw WebSocket upgrades for the API. Vercel can host the static Vite frontend, but its serverless runtime is not the target for this WebSocket API.

```mermaid
flowchart LR
  Browser -->|HTTPS| Frontend[Static frontend]
  Browser -->|HTTPS API and WSS| API[Node API container]
  API -->|TLS connection| Postgres[(Managed PostgreSQL)]
  API -->|TLS connection| Redis[(Managed Redis)]
  API --> Providers[AI providers]
```

Choose and authorize the API host before creating resources. Railway, Render, Fly.io, or a container VM fit the runtime shape. Confirm pricing before provisioning paid PostgreSQL, Redis, domains, or always-on compute.

## Required production configuration

Set these in the hosting platform's secret manager. Do not store them in `.env`, GitHub, build arguments, images, or frontend variables.

- `NODE_ENV=production`
- `STORAGE_DRIVER=postgres`
- `DATABASE_URL` for persistent PostgreSQL with TLS and backups
- `REDIS_URL` for Redis Pub/Sub and shared rate limits with TLS
- `JWT_SECRET`, generated randomly and at least 32 characters
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME`
- `AI_PROVIDER=groq` plus the selected provider keys and models
- `CORS_ORIGIN`, set to the exact public frontend origin, never `*`
- `TRUST_PROXY_HOPS`, the exact number of trusted proxy hops (0 = direct, ignore forwarded headers). Set it only after the hosting proxy topology is known; it applies to HTTP `req.ip` rate limits and the WebSocket per-IP connection cap.
- `DEMO_SIMULATOR_ENABLED=true` and `DEMO_TICK_MS<=3000`
- `SPORTSCORE_ENABLED=true`, `SPORTSCORE_TIMEOUT_MS=5000`, `SPORTSCORE_CACHE_TTL_MS=60000`, `SPORTSCORE_MAX_DETAIL_CACHE=100`, `SPORTSCORE_MAX_REQUESTS_PER_DAY=8000` (free tier requires visible dofollow `Powered by SportScore` attribution)
- `VITE_API_BASE=https://<api-host>/api`
- `VITE_WS_BASE=wss://<api-host>/ws`

The previously exposed Groq and NVIDIA credentials must be revoked and replaced before deployment. OpenRouter should also be rotated if it was shared outside the secret manager.

## Blockers recorded in the 26 December snapshot

1. **No Railway managed backups or PITR**: Daily encrypted off-platform `pg_dump` is active and a live archive passed an isolated restore drill. Railway's managed backup schedules and PITR remain unavailable on the trial plan; upgrade to Pro if platform-managed recovery is required.
2. **Custom API domain TLS pending**: `krikbuzz-api.devsidd.tech` is waiting on the `_railway-verify.krikbuzz-api.devsidd.tech` TXT ownership record before Railway issues its TLS certificate. Use `https://krikbuzz-api-staging-production.up.railway.app` until verified.
3. **Single API replica**: Railway runs 1 replica of `krikbuzz-api-staging`. Production cross-instance Redis Pub/Sub fan-out has not yet been tested across 2 replicas.
4. **SportScore status has changed**: The 27 December readiness check returned `sportscore.enabled: true`. Confirm feed coverage and licensing before relying on real-match data.
5. **Health check scope**: `/api/ready` verifies PostgreSQL (and SportScore budget status) but not Redis subscription readiness. Keep real WebSocket checks in smoke verification.
6. **PostgreSQL major-version gap**: Local/CI use PostgreSQL 16 while Railway runs PostgreSQL 18.
7. **Key rotation**: Previously exposed provider credentials (`GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`) should be rotated if not already replaced.
8. **Release pinning rule**: Keep `krikbuzz-api-staging` pinned to an immutable commit-SHA tag (currently `sidd1969/krikbuzz-api:f1cf801`, digest `sha256:a29cb9efa289ed896ff58ed496af4c16450e8ec1fa428893cc2ed0f958890feb`). Do not deploy mutable `:latest` tags in production.

## Safe release sequence

1. Rotate exposed provider keys.
2. Approve an exact API host, frontend project, public hostname, region, and cost ceiling.
3. Provision managed PostgreSQL and Redis in the same region as the API. Enable TLS, PostgreSQL backups, and provider-level availability alerts.
4. Configure production secrets and deploy `backend/api/Dockerfile` as one API instance.
5. Confirm `GET /api/health`, `GET /api/ready`, migrations `001`, `002`, and `003`, admin login, and one simulated ball.
6. Configure the Vercel frontend project from `frontend/web`, setting `VITE_API_BASE` and `VITE_WS_BASE` before the build.
7. Verify HTTPS certificate, WSS upgrade, exact CORS allow-list, Helmet headers, and no mixed-content requests.
8. Run the public realtime probe below. Save its JSON output with the deployment SHA and UTC timestamp.
9. Add a second API instance and rerun while forcing connections across both instances to prove Redis Pub/Sub fan-out and PostgreSQL replay.
10. Configure uptime monitoring for `/api/health`, runtime logs, database/Redis alerts, and a rollback to the previous immutable image.

## Public 50-client and reconnect probe

Run only against the approved deployment with a dedicated test admin account.

```powershell
$env:HTTP_BASE_URL='https://api.example.com'
$env:WS_BASE_URL='wss://api.example.com/ws'
$env:ADMIN_EMAIL='release-test@example.com'
$env:ADMIN_PASSWORD='<read from secret store>'
npm --prefix backend/api run check:public-realtime
```

The check fails unless all 50 clients receive the fan-out ball within 1 second, missed sequence numbers replay exactly once in order, and the next live ball arrives after replay. It never prints credentials.

## Rollback

- Keep the previous backend image digest and frontend deployment available.
- Migrations `001`, `002`, and `003` are additive and backward-compatible. Roll back application code without dropping columns.
- Promote the previous frontend deployment and backend image if health, WSS, auth, or replay checks fail.
- Do not delete the database or Redis during application rollback.
