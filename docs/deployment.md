# Deployment readiness and release plan

## Verified inventory

Checked on 24 December 2026 without creating, changing, or publishing resources.

- The GitHub account has administrator access to the public `DevSidd2006/krikbuzz` repository. The default branch is `master`.
- The connected Vercel Hobby team has projects and verified domains, but no Krikbuzz project or deployment.
- The connected Cloudflare account has no zones, Workers, D1 databases, or KV namespaces.
- No connected managed PostgreSQL or Redis resource was found.
- Local PostgreSQL 16 and Redis 8 containers are healthy and use Docker volumes. They are development resources, have no restart policy, and are not public release infrastructure.
- The API and frontend have no current public URL. HTTPS and WSS are therefore not yet testable.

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

## Release blockers

1. No API hosting target or public hostname has been authorized.
2. No managed PostgreSQL or Redis service exists. Local Docker volumes are not a production substitute.
3. There is no HTTPS/WSS endpoint, DNS record, certificate, backup policy, uptime monitor, or rollback target.
4. The API now supports an exact configured trusted-proxy hop count via `TRUST_PROXY_HOPS` (default 0 = no trust). The exact value must be set once the reverse-proxy topology is chosen so HTTP and WebSocket rate limits use the real client IP without trusting arbitrary forwarded headers.
5. The health endpoint verifies PostgreSQL but not Redis subscription readiness. Public smoke checks must include a real WebSocket connection and cross-instance Redis fan-out.
6. The current WebSocket per-IP limit is 100. The required 50-client probe fits, but proxy topology must be verified before larger shared-egress tests.
7. Provider credentials exposed in chat require rotation.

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
