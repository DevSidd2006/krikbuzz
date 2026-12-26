# Krikbuzz Live architecture

Krikbuzz has two data paths. The demo match is generated and stored by Krikbuzz, so fans can replay balls, predict, chat, and ask questions about it. Real fixtures come from SportScore through a separate read-only API path. They do not enter the demo store or its interactive features.

## Runtime and data flow

```mermaid
flowchart LR
  Fan[React and Vite client] -->|HTTP API| API[Express API]
  Fan <-->|WebSocket /ws| Hub[WebSocket hub]
  Simulator[Demo simulator] --> Ingest[Delivery ingestion]
  Admin[Admin scoring] --> Ingest
  Ingest --> Rules[Cricket rules and prediction settlement]
  Rules --> Store[(PostgreSQL or local memory)]
  Rules --> Bus[Redis Pub/Sub or local bus]
  Bus --> Hub
  Hub --> Fan
  Ingest --> AI[AI provider and deterministic fallback]
  AI --> Store
  AI --> Bus
  API --> Store
  API --> AI
  API --> SportScore[SportScore client and cache]
```

[`server.ts`](backend/api/src/server.ts) starts the store, event bus, rate limiter, Express API, WebSocket hub, and optional simulator in one Node process. [`app.ts`](backend/api/src/app.ts) mounts the HTTP routes. The frontend uses React Router for Match Centre, Matches, Real Matches, Predictions, Chat, and Account. [`App.tsx`](frontend/web/src/App.tsx) gates those pages behind authentication. PostgreSQL and Redis support the hosted stack. Local memory storage and the local event bus support one-process development, but they do not persist data or connect multiple API instances.

## A demo delivery's path

1. The [simulator](backend/api/src/simulator/demoSimulator.ts) produces a ball on its timer, or an admin submits one through the protected match route.
2. The [cricket rules](backend/api/src/domain/cricket.ts) calculate legal balls, runs, wickets, innings state, and the score snapshot. [Prediction rules](backend/api/src/domain/predictions.ts) lock and settle picks.
3. The store commits the ball and updated match state. PostgreSQL allocates the next sequence in the committed write.
4. The bus publishes the committed ball. The WebSocket hub forwards it to subscribers.
5. AI commentary runs after the commit and publishes a separate event. A completed innings also receives a saved three-highlight summary.

Both the demo loop and the admin route use this ingestion path. The API checks the admin role for manual scoring; hiding a browser control is not the security boundary.

## Delivery order and replay

The simulator and admin route use the same delivery ingestion path. Cricket rules validate a delivery and update the score. PostgreSQL assigns a strictly increasing `seq` per match within the committed write, with a unique `(match_id, seq)` constraint. The demo cycle increments when the match resets; `seq` does not reset.

The WebSocket hub subscribes to the match bus before it reads stored deliveries after the client's `since` sequence. It buffers live events during replay and sends missed balls in order before newer balls. The client can reconnect with its last received sequence. PostgreSQL is the source for replay; Redis carries live events between API instances when configured. A single-instance local run uses an in-memory bus. The frontend's [`MatchContext`](frontend/web/src/state/MatchContext.tsx) loads an HTTP snapshot before opening the stream and refreshes authoritative match state when needed.

Ball delivery does not wait for an AI provider. After commit, commentary is generated, saved on the ball, and published as a separate `commentary` event. A completed innings also triggers three highlights. Summaries retain their `cycle` and source so a demo reset does not hide the prior innings.

## Data model

| Record | Key fields | Relationship and purpose |
| --- | --- | --- |
| `users` | `id`, unique `email`, `password_hash`, `role` | Fan or admin identity. Signup creates a fan. |
| `matches` | `id`, `cycle`, `last_seq`, innings, teams, `target` | Current match state and sequence counter. |
| `balls` | `match_id`, `seq`, `cycle`, innings, over, delivery index, result, score snapshot | Durable feed. Unique match sequence and delivery position. |
| `predictions` | match, cycle, innings, over, user, bucket, status, points | One prediction per fan per over; lock and settle against actual runs. |
| `chat_messages` | match, user, text, timestamp | Stored fan chat after moderation and rate checks. |
| `innings_summaries` | match, cycle, innings, highlights, source, `as_of_seq` | One saved summary per innings and cycle. |
| `push_subscriptions` | match, endpoint, keys | Stored subscription records; notification delivery is not claimed. |

The schema lives in [`backend/api/migrations`](backend/api/migrations/). Store interfaces in [`store/types.ts`](backend/api/src/store/types.ts) keep domain rules separate from the PostgreSQL and memory implementations. The table describes each record's purpose, not every column.

## API and browser ownership

| Area | Server responsibility | Browser responsibility |
| --- | --- | --- |
| Auth | `routes/auth.ts` creates fans, checks credentials, and enforces roles. | `AuthContext` holds the session token and gates app pages. |
| Demo matches | `routes/matches.ts` reads matches and balls; admin scoring uses the ingestion path. | Match Centre and Matches render the score, scorecard, recent balls, and previews. |
| Predictions | `routes/predictions.ts` enforces one pick per fan and over, locks, and settlements. | Predictions and Account show picks and results. |
| Chat and Ask | `routes/chat.ts` moderates and limits messages; `routes/ask.ts` answers from stored facts. | Chat shows messages and answers. |
| Real matches | `routes/realMatches.ts` reads normalized SportScore data from `providers/sportscore.ts`. | Real Matches shows an attributed, read-only feed. |
| Health | `routes/health.ts` checks storage and reports SportScore status. | Operators check `/api/health` and `/api/ready`. |

The browser stores theme and pinned-match choices locally. Those preferences do not change server match data.

## External data boundary

[`providers/sportscore.ts`](backend/api/src/providers/sportscore.ts) fetches, normalizes, and caches external match data. Real-match routes apply per-IP rate limits. Timeouts, a daily request budget, and cooldowns protect upstream access. `/api/ready` reports SportScore status, but returns a failure only when storage fails. SportScore matches remain separate from the demo's ball replay, predictions, chat, and simulator writes.

## Boundaries and trade-offs

- **PostgreSQL owns durable state.** The ball feed supports ordered replay and score reconstruction after reconnect. Memory storage is useful for local trials only.
- **Redis carries live events.** Pub/Sub avoids tying a fan to the API instance that wrote a ball. Redis is not the replay store, so clients recover missed events from PostgreSQL.
- **One demo writer is required in a scaled deployment.** The simulator starts in each API process when enabled. A multi-instance deployment must enable it on one instance or add leader coordination before scaling writers.
- **AI runs after the ball commit.** Slow or rate-limited providers cannot delay the score update. Templates and deterministic answers keep the app usable, while the UI labels summary provenance.
- **Ask uses stored facts.** The API builds match facts from deliveries and checks numeric model answers against them. It refuses questions that the available facts cannot support.
- **The current hub has per-process limits.** It caps connections and buffered bytes. A 50-client local probe passed, but a public two-instance load and reconnect test remains a release gate. At much larger fan counts, WebSocket connection capacity and fan-out need measured scaling.
- **Readiness is narrower than realtime health.** `/api/ready` checks storage and reports SportScore status. It does not prove Redis subscription health, so deployment checks need a real WebSocket connection.
- **Browser tokens live in `localStorage`.** A future move to secure HTTP-only cookies would reduce token exposure to browser scripts.

## Release status

A Vercel frontend and Railway API with PostgreSQL and Redis exist. Current domains, provider settings, backup limits, and verification results change over time. Use [deployment status](docs/deployment.md) as the operational record and the [runbook](docs/runbook.md) for recovery procedures.
