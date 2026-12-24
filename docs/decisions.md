# Krikbuzz Decisions

## 2026-12-23: Core backend stack

- Language: TypeScript
- Runtime: Node.js
- Persistent database: PostgreSQL
- Live cross-instance fan-out and short-lived state: Redis
- Client live transport: standard WebSocket

This confirms the core backend stack. The frontend framework remains an open implementation choice.

## 2026-12-24: Backend API implementation choices (Phase 0)

- **HTTP and WebSocket server:** Express (`express` v4 with a typed `asyncHandler` boundary) + native `ws` sharing one Node `http.Server`. Chosen over Socket.IO so `/ws?matchId=<id>&since=<seq>` handles standard WebSocket JSON frames directly.
- **Database access:** Raw parameterized SQL with `pg` and versioned SQL migrations (`backend/api/migrations/`). Chosen over ORM codegen for explicit `BEGIN ... COMMIT` + `FOR UPDATE` locking on `(match_id, seq)` and prediction uniqueness, plus simple walkthrough inspection.
- **Boundary validation:** `zod` schemas parse external HTTP bodies, query strings, WebSocket queries, and environment variables into typed domain models.
- **AI provider adapter:** Unified REST adapter supporting Gemini (`gemini-2.5-flash`) or Groq (`llama-3.3-70b-versatile`) with strict abort timeouts, deterministic SQL-fact answers for `/ask`, and baseline chat abuse moderation so live ball delivery never stalls when no key is configured or the AI provider is down.
- **Mid-over prediction policy (`M4`):** When an innings ends mid-over (10th wicket or winning chase), predictions for that incomplete over settle as `void` (`0` points) because `docs/info.md` scores overs after completion.
- **Offline / test storage mode:** Production runs require PostgreSQL and Redis; local test suites and `STORAGE_DRIVER=memory` provide an in-memory implementation of the same store and Pub/Sub contracts when Docker or PostgreSQL is offline.

## 2026-12-24: Locked UI color theme (Neutral Charcoal & Daylight White)

Krikbuzz Live uses one permanent, high-density sports match-centre color theme matching `frontend/mockups/styles.css`. Do not swap back to neon/zinc dashboard palettes, navy/pastel themes, or decorative tinted alert boxes.

- **Default mode:** Light (mobile daylight readability), with a neutral Dark mode toggle.
- **Light surfaces & ink:** Ground `#eef0f3`, Surface `#ffffff`, Alt surface `#f6f7f9`, Borders `#e2e5e9` / `#c9cfd6`, Text `#121519` / `#4c545f` / `#6b7380`.
- **Dark surfaces & ink:** Ground `#0c0e11`, Surface `#14171b`, Alt surface `#1b1f25`, Borders `#262b33` / `#373f4a`, Text `#f0f2f5` / `#a6aeb9` / `#7d8694`.
- **Scoreboard header:** Flat charcoal `#14171c` (dark `#090b0d`), raised `#1e232a` (`#14171b`), divider `#2a3039` (`#22272f`), white score ink `#f5f7f9`.
- **Functional cricket colors (meaning-only, solid fills or crisp outlines):**
  - Live / Wicket (`W`) / Error: `#d92d20` (dark `#ef4444`)
  - Six (`6`) / Exact pick / Success: `#067647` (dark `#16a34a`)
  - Four (`4`) / Adjacent / Links: `#175cd3` (dark `#3b82f6`)
  - Extras (`WD`, `NB`) / Lock countdown / Reconnecting: `#b54708` (dark `#d97706`)

## Kafka assessment (proposed, not selected)

Kafka can carry the ordered stream of ball events and let independent consumers build scorecards, commentary, analytics, and alerts. It does not replace PostgreSQL as the durable query/replay store or WebSockets as the client connection. For the first build, PostgreSQL transactions can assign per-match sequence numbers and Redis can fan out committed events; introduce Kafka if measured throughput, durable multi-consumer replay, or independent processing requires it. If added, partition by match ID to preserve per-match order and publish only after the database commit.
