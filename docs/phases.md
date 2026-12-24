# Krikbuzz Live delivery phases

## Goal and current position

Build the required live cricket match centre, prove it on a public link, and prepare the 20-minute code walkthrough. The competition deadline in `info.md` is 27 December 2026 at 23:59 IST. This plan covers the full product; the mandatory path comes before optional scale and bonus work.

As of 24 December 2026, `backend/api` contains an API server, WebSocket hub, demo simulator, PostgreSQL migrations, and automated tests. The local release check passed the PostgreSQL-only tests, a two-instance PostgreSQL/Redis persistence and fan-out probe, the 50-client/reconnect suite, the frontend production build, and a hardened production-image smoke test. Public HTTPS/WSS, managed data services, and the deployed multi-instance path remain unverified. The phase checkboxes stay open until their stated checks pass in the required environment.

**Next gate:** Rotate exposed provider credentials, authorize the hosting target and cost ceiling, then repeat the release checks against managed PostgreSQL/Redis and the public HTTPS/WSS endpoints. The exact sequence is in [deployment.md](deployment.md).

## Order and dependencies

Each phase ends with a working check. Do not start the next phase while its required predecessor is broken. Use one reviewable change for each numbered delivery unit.

```mermaid
flowchart LR
  P0[0. Contract and setup] --> P1[1. Match data and simulator]
  P1 --> P2[2. Live delivery and replay]
  P2 --> P3[3. Fan match centre]
  P1 --> P4[4. Auth and predictions]
  P3 --> P5[5. Chat and AI]
  P4 --> P5
  P5 --> P6[6. Public release and evaluation]
  P6 --> P7[7. Optional scale and bonus]
```

The fan UI and auth work can proceed in parallel after the API shapes are agreed, but they must join against the same match and sequence contracts. The numbers below are phase IDs, not estimates of days.

## Phase 0. Contract and runnable base

- [ ] **P0.1** Choose the frontend framework, HTTP framework, database library, and AI provider. Record the choices in `docs/decisions.md`. Keep the locked TypeScript, Node.js, PostgreSQL, Redis, WebSocket stack and the locked UI colors.
- [ ] **P0.2** Create the application packages, configuration validation, PostgreSQL migration path, local startup command, and `.env.example`. Add `GET /api/health` with the exact `{ "status": "ok" }` response.
- [ ] **Check** A new checkout starts with documented commands, migrations apply to an empty database, and the health endpoint passes an HTTP request. Record a clean baseline for startup time and health response time before later performance claims.
- [ ] **Files owned** Root app configuration, API and web package setup, migration directory, `.env.example`, and `README.md`.

## Phase 1. Cricket data and always-live demo

- [ ] **P1.1** Model users, matches, innings, structured deliveries, and per-match event sequence numbers in PostgreSQL. Make scorecard totals reproducible from stored deliveries. Confirm unusual dismissal cases against the MCC Laws before implementation.
- [ ] **P1.2** Implement `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>`, and the `demo` simulator. Persist each delivery before publishing it. Generate at least one ball every three seconds and define how a completed demo match starts a new cycle without reusing an old sequence number.
- [ ] **Check** Replay after a sequence returns every later ball in order. Automated cases cover wides, no-balls, byes, wickets, chase completion, and over counts from legal balls. A live demo runs through an innings and restarts. Measure actual interval between stored demo balls; any interval over three seconds fails the competition requirement.
- [ ] **Files owned** API match model and routes, migrations, simulator worker, cricket tests.

## Phase 2. Live delivery and reconnect replay

- [ ] **P2.1** Add `/ws?matchId=<id>&since=<seq>`. Send persisted missed balls before live balls, with strictly increasing integer `seq`. Handle the subscribe/replay boundary without dropping or duplicating a delivery.
- [ ] **P2.2** Add connection bounds and graceful shutdown. Keep LLM calls outside the delivery path.
- [ ] **Check** Connect 50 clients to the deployed or equivalent live environment. Every client receives every simulated ball within one second. Disconnect a client for several balls, reconnect with its last sequence, and verify exact ordered catch-up before new live balls. Record the first working fan-out latency baseline before tuning. A missing, duplicate, reordered, or late ball fails.
- [ ] **Files owned** WebSocket hub, replay query, client connection code, live test scripts.

## Phase 3. Fan match centre

- [ ] **P3.1** Turn the approved `frontend/mockups/` screens into a mobile-first app. Use the locked Neutral Charcoal & Daylight White tokens. Show score, legal overs, run rate, ball feed, and clear connection state.
- [ ] **P3.2** Add loading, empty, error, and reconnect states. Keep keyboard navigation and screen-reader labels usable.
- [ ] **Check** On mobile and desktop widths, a fresh visitor sees the demo score advance, can disconnect and reconnect without a missing feed item, and can read each state. Test with keyboard and a screen reader. Obtain user visual review before merging UI interaction changes. Record the initial page-load baseline and investigate regressions rather than claiming an unmeasured speed target.
- [ ] **Files owned** Web app, shared UI components and styles, browser checks.

## Phase 4. Accounts, predictions, and leaderboard

- [ ] **P4.1** Implement `POST /api/auth/signup` and `POST /api/auth/login` with bearer tokens. Enforce fan and admin roles on the server. Make `POST /api/matches/:id/simulate` admin only.
- [ ] **P4.2** Implement `POST /api/matches/:id/predictions` and `GET /api/matches/:id/leaderboard`. Accept one prediction per fan for an innings and over, with buckets `0-5`, `6-10`, and `11+`. Lock when the over starts. Settle 10 points for an exact bucket and 3 for an adjacent one, then update the leaderboard. Decide and document what happens when an innings ends mid-over before coding settlement.
- [ ] **Check** Contract requests prove valid login, invalid credentials, fan refusal from admin routes, duplicate prediction refusal, lock timing, scoring, and leaderboard ordering. Two simultaneous submissions cannot create two picks. The UI shows the same state as the API.
- [ ] **Files owned** Auth and prediction routes, schema changes, leaderboard query, fan account and prediction UI, tests.

## Phase 5. Fan chat and grounded AI

- [ ] **P5.1** Add `POST /api/matches/:id/chat`, per-match real-time chat, a server-enforced limit of five messages per ten seconds, and moderation that rejects abuse with HTTP 422. Store accepted messages.
- [ ] **P5.2** Generate one-line commentary for each ball from its stored data in an asynchronous job. Add `POST /api/matches/:id/ask` with answers built from stored match facts. Refuse questions that the data cannot answer. Handle provider failure without holding up live balls.
- [ ] **Check** Two clients see accepted chat. The sixth rapid message is limited. Abuse returns 422 and never appears in chat. With the AI provider unavailable, balls still arrive on time. Q&A gives correct stored numbers and declines unknown facts. Every stored ball eventually has a commentary result or a visible retry/failure state.
- [ ] **Files owned** Chat and ask routes, moderation and commentary jobs, chat and Ask UI, provider adapter, tests.

## Phase 6. Public release and evaluation

- [ ] **P6.1** Deploy the web app, API, worker, PostgreSQL, and required Redis services. Apply migrations safely. Verify the public link in a private browser window.
- [ ] **P6.2** Add `README.md` setup, `.env.example`, test logins, feature status, and AI usage log. Add `ARCHITECTURE.md` with the diagram, data model, and trade-offs. Keep secrets out of the repository and its history. Ensure the repository is public with commits across the competition period.
- [ ] **Check** Run every mandatory HTTP and WebSocket contract against the public URL. Repeat the 50-client latency and reconnect probes there. Walk through a fresh user's signup, live score, prediction, chat, and Ask flow. Prepare a 20-minute explanation of replay, grounded AI, and the likely bottleneck at 100,000 fans. Record measured results and failures in the docs.
- [ ] **Files owned** Deployment config, operations docs, contract and load checks.

## Phase 7. Optional scale and bonus

Start only after Phase 6 passes. These are separate delivery units so one failure cannot hold the required release.

- [ ] **P7.1** If two API instances are needed, fan out committed events through Redis Pub/Sub. Run the 50-client probe across both instances and verify the same ordered replay. Redis is not the replay store; PostgreSQL remains the source of truth.
- [ ] **P7.2** Add an AI innings summary with three highlights grounded in stored deliveries. Verify each claim against the match record.
- [ ] **P7.3** Consider wicket push notifications, offline scorecard PWA, or voice Ask only if time remains and the required release is stable. Ship each as its own checked change.
- [ ] **Check** Compare each optional change with the Phase 6 public baseline. Re-run the relevant live flow and record its latency and failure rate. Reject a change that breaks a mandatory contract or the one-second ball delivery requirement.

## Decisions that block implementation details

The Phase 0 choices can be made from small working prototypes. The mid-over prediction rule is a product decision because the competition text says scoring happens after an over. A real-feed provider is outside the required demo scope. Kafka is not selected for the first build. Do not let these optional choices delay the demo path.
