# Krikbuzz Live architecture

This document explains the current design and the choices behind it. The production topology remains a plan until a public host and managed services are provisioned.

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
```

The API, WebSocket hub, and simulator run in one Node process. The frontend uses React Router for the match, predictions, chat, and account pages. Production configuration calls for PostgreSQL and Redis. Local memory storage and the local event bus support development, but they do not persist data or connect multiple API instances.

## Delivery order and replay

The simulator and admin route use the same delivery ingestion path. Cricket rules validate a delivery and update the score. PostgreSQL assigns a strictly increasing `seq` per match within the committed write, with a unique `(match_id, seq)` constraint. The demo cycle increments when the match resets; `seq` does not reset.

The WebSocket hub subscribes to the match bus before it reads stored deliveries after the client's `since` sequence. It buffers live events during replay and sends missed balls in order before newer balls. The client can reconnect with its last received sequence. PostgreSQL is the source for replay; Redis carries live events between API instances when configured. A single-instance local run uses an in-memory bus.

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

The schema lives in [`backend/api/migrations/001_init.sql`](backend/api/migrations/001_init.sql). Store interfaces in `backend/api/src/store/types.ts` keep domain rules separate from PostgreSQL and memory implementations.

## Boundaries and trade-offs

- **PostgreSQL owns durable state.** The ball feed supports ordered replay and score reconstruction after reconnect. Memory storage is useful for local trials only.
- **Redis carries live events.** Pub/Sub avoids tying a fan to the API instance that wrote a ball. Redis is not the replay store, so clients recover missed events from PostgreSQL.
- **One demo writer is required in a scaled deployment.** The simulator starts in each API process when enabled. A multi-instance deployment must enable it on one instance or add leader coordination before scaling writers.
- **AI runs after the ball commit.** Slow or rate-limited providers cannot delay the score update. Templates and deterministic answers keep the app usable, while the UI labels summary provenance.
- **Ask uses stored facts.** The API builds match facts from deliveries and checks numeric model answers against them. It refuses questions that the available facts cannot support.
- **The current hub has per-process limits.** It caps connections and buffered bytes. A 50-client local probe passed, but a public two-instance load and reconnect test remains a release gate. At much larger fan counts, WebSocket connection capacity and fan-out need measured scaling.

## Release status

The local backend and frontend checks passed during release preparation. There is no public URL, managed PostgreSQL or Redis service, HTTPS/WSS verification, or public load result yet. The exact production gates are in [deployment readiness](docs/deployment.md).
