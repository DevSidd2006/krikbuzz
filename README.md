# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre. The `demo` match generates a delivery every 2.5 seconds by default and starts a new cycle after a match ends. Fans can follow the score, replay missed balls, predict over totals, chat, and ask questions about stored match data.

## Run locally

Use Node.js 22 or newer. PostgreSQL 15 or newer and Redis 7 or newer support the full local stack. For a short local trial without either service, use the memory settings below. Memory data disappears when the API stops.

1. Copy [`backend/api/.env.example`](backend/api/.env.example) to `backend/api/.env`. Set `STORAGE_DRIVER=memory`, leave `REDIS_URL` empty, and replace `ADMIN_PASSWORD` if you want to test admin scoring. Leave `AI_PROVIDER=none` for deterministic local text.
2. In one terminal, run:

   ```sh
   cd backend/api
   npm install
   npm run dev
   ```

3. In another terminal, run:

   ```sh
   cd frontend/web
   npm install
   npm run dev
   ```

4. Open `http://localhost:5173`. The API health check is `http://localhost:4000/api/health`. Vite proxies `/api` and `/ws` to the local API.

For persistent local storage, keep `STORAGE_DRIVER=postgres`, set `DATABASE_URL`, and run `npm run migrate` in `backend/api` before starting the API. Set `REDIS_URL` for Redis Pub/Sub and shared rate limits. The server also runs migrations at startup. The frontend can use [`frontend/web/.env.example`](frontend/web/.env.example) for separate API and WebSocket hosts.

## Test accounts

Sign up through the app to create a fan account. There is no shared fan password. An admin account is seeded when `ADMIN_EMAIL` and an `ADMIN_PASSWORD` of at least eight characters are set in `backend/api/.env`. The example email is `admin@krikbuzz.local`; the example password is a placeholder and must be replaced. Use the configured credentials on the Account page. The server checks the admin role on `POST /api/matches/:id/simulate`.

## Feature status

| Area | Current status |
| --- | --- |
| Auth and roles | Implemented. Fan signup and login; server enforced admin scoring. |
| Live match | Implemented. Sequenced deliveries, scorecard, and looping `demo` simulator. |
| Realtime | Implemented. WebSocket ball feed and ordered replay from `since`. Redis supports cross-instance fan-out when configured. |
| Predictions | Implemented. One pick per fan and over, locking, settlement, and leaderboard. |
| Chat | Implemented. Realtime messages, rate limit, and moderation. |
| AI | Implemented. Post-commit ball commentary, grounded Ask answers, chat moderation, and three-highlight innings summaries with source labels. Deterministic fallback works without provider keys. |
| Mobile and accessibility | Implemented locally. Responsive layout, loading and error states, semantic controls, and keyboard focus styling. |
| Public release | Pending. No public deployment or incognito validation yet. See [deployment readiness](docs/deployment.md). |

Push subscription endpoints exist, but this README does not claim delivered wicket notifications or offline PWA support.

## AI usage log

| Use | Input and guardrail | Fallback |
| --- | --- | --- |
| Ball commentary | Committed ball fields; generated after the live ball is published. | Template based on that ball. |
| Ask the match | Facts computed from stored deliveries; numeric model output is checked against those facts. | Deterministic answer or refusal. |
| Chat moderation | Message text; baseline abuse screening and provider check. | Baseline screening remains active. |
| Innings summary | Completed innings facts; saved with cycle, sequence, and `llm` or `fallback` source. | Three fact-based highlights. |

Set `AI_PROVIDER=groq` with a valid key to try Groq, then OpenRouter, then NVIDIA NIM where their keys are configured. Provider failures end in deterministic text. `gemini`, `openrouter`, `nvidia`, and `none` are also configuration choices. Keep keys in local environment files or a host secret manager; never commit them. The exact provider behavior is in [`backend/api/src/ai/provider.ts`](backend/api/src/ai/provider.ts).

## Verify

From each package directory, run its checks:

```sh
cd backend/api
npm run typecheck
npm test
npm run build
```

```sh
cd frontend/web
npm run typecheck
npm run verify
npm run build
```

PostgreSQL-specific tests need `PG_TEST_DATABASE_URL`. The local 50-client and reconnect check passed during release preparation; the same check has not run against a public deployment. See [deployment readiness](docs/deployment.md) for the public probe.

## Project documents

- [Architecture](ARCHITECTURE.md) describes the runtime, data model, and design choices.
- [API reference](docs/api.md) lists routes and message shapes. Some older introductory text in that file predates implementation; use the route code for current behavior.
- [Requirements](docs/info.md) records the exact evaluation contract.
- [Deployment readiness](docs/deployment.md) lists production blockers and release checks.
