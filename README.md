

https://github.com/user-attachments/assets/853deef7-abfe-4194-be27-f70dea343a94

# Krikbuzz Live

Krikbuzz Live is a cricket match centre with a continuously simulated demo match and a separate read-only feed of real fixtures. The `demo` match generates a delivery every 2.5 seconds by default and starts a new cycle after a match ends. Signed-in fans can follow the score, replay missed balls, predict over totals, chat, and ask questions about stored match data.

The app has a React and Vite frontend in `frontend/web` and a Node.js, Express, and WebSocket API in `backend/api`. PostgreSQL stores persistent match data. Redis distributes live events and rate limits across API instances. [Architecture](ARCHITECTURE.md) explains the data flow.

## Pages and features

| Page | What you can do |
| --- | --- |
| Match Centre `/` | Follow the demo score, scorecard, commentary, key moments, and runs-per-over chart. |
| Matches `/matches` | Browse grouped demo fixtures, filter and pin them, and open a match preview. |
| Real Matches `/real-matches` | Browse external SportScore fixtures when the feed is enabled. This page is read-only. |
| Predictions `/predictions` | Pick a run bucket before an over locks, then view results and the leaderboard. |
| Chat `/chat` | Read and post match chat, or ask about recorded match facts. |
| Account `/account` | Review account and prediction history. Admins can use the ball simulator. |

Visitors sign up or log in before viewing these pages. Fan signup never grants admin access.

## Run locally

Use Node.js 22 or newer. PostgreSQL 15 or newer and Redis 7 or newer support the full local stack. For a local trial without either service, use the memory settings below. Memory data disappears when the API stops.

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

4. Open `http://localhost:5173`, sign up, and open **Match Centre**. The score should advance as the simulator runs. The API health check is `http://localhost:4000/api/health`. Vite proxies `/api` and `/ws` to the local API.

For an offline run, set `SPORTSCORE_ENABLED=false`. The demo still works. For persistent local storage, keep `STORAGE_DRIVER=postgres`, set `DATABASE_URL`, and run `npm run migrate` in `backend/api` before starting the API. Set `REDIS_URL` for Redis Pub/Sub and shared rate limits. The server also runs migrations at startup. The frontend can use [`frontend/web/.env.example`](frontend/web/.env.example) for separate API and WebSocket hosts.

### Container-based local stack

The root [Compose file](compose.yaml) starts PostgreSQL, Redis, the API, and a web server. Copy the root [.env.example](.env.example) to `.env`, set its required passwords and secrets, then run `docker compose up --build`. Open `http://127.0.0.1:8080`. Services bind to loopback ports by default. See the [runbook](docs/runbook.md) for operations.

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
| Hosted deployment | The public frontend runs on Vercel and the API runs on Railway. Live checks and known limits are in [deployment status](docs/deployment.md). |

The real-match feed uses SportScore through `GET /api/real-matches` and `GET /api/real-matches/:id`. It does not create demo balls, predictions, or chat records. SportScore availability depends on its configuration and upstream service.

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

PostgreSQL-specific tests need `PG_TEST_DATABASE_URL`. The frontend `verify` script checks contrast and P1 interface rules. CI also runs database and two-instance realtime checks; see [.github/workflows/ci.yml](.github/workflows/ci.yml). See [deployment status](docs/deployment.md) for public verification and remaining gaps.

## Project documents

- [Architecture](ARCHITECTURE.md) describes the runtime, data model, and design choices.
- [API reference](docs/api.md) lists routes and message shapes. Some older introductory text in that file predates implementation; use the route code for current behavior.
- [Requirements](docs/info.md) records the exact evaluation contract.
- [Deployment status](docs/deployment.md) lists hosted resources, release gaps, and checks.
- [Runbook](docs/runbook.md) covers operations and recovery.
- [Cricket rules](docs/cricket-rules.md) explains delivery, over, and score calculations.
