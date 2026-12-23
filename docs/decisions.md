# Krikbuzz Decisions

## 2026-12-23: Core backend stack

- Language: TypeScript
- Runtime: Node.js
- Persistent database: PostgreSQL
- Live cross-instance fan-out and short-lived state: Redis
- Client live transport: standard WebSocket

This confirms the core backend stack. The frontend framework, HTTP framework, database access library, and AI provider remain open implementation choices.

## Kafka assessment (proposed, not selected)

Kafka can carry the ordered stream of ball events and let independent consumers build scorecards, commentary, analytics, and alerts. It does not replace PostgreSQL as the durable query/replay store or WebSockets as the client connection. For the first build, PostgreSQL transactions can assign per-match sequence numbers and Redis can fan out committed events; introduce Kafka if measured throughput, durable multi-consumer replay, or independent processing requires it. If added, partition by match ID to preserve per-match order and publish only after the database commit.
