# Krikbuzz Live API

TypeScript HTTP API, WebSocket hub, demo match simulator, and PostgreSQL migrations for Krikbuzz Live. Full route and message contracts live in [docs/api.md](../../docs/api.md).

## Requirements

- Node.js 22 or newer
- PostgreSQL 15 or newer (required when `STORAGE_DRIVER=postgres`)
- Redis 7 or newer (optional locally, required for multi-instance fan-out and shared chat rate limits)

## Local setup

1. Copy `.env.example` to `.env` and fill in your secrets and database URL.
2. Install packages:

```sh
npm install
```

3. Apply PostgreSQL migrations:

```sh
npm run migrate
```

4. Start the development server:

```sh
npm run dev
```

To run locally without PostgreSQL or Redis while testing API integration, set `STORAGE_DRIVER=memory` and leave `REDIS_URL` empty in `.env`. Production deployments (`NODE_ENV=production`) require `STORAGE_DRIVER=postgres`, `DATABASE_URL`, and a `JWT_SECRET` of at least 32 characters.

## Verification commands

```sh
npm run typecheck
npm run build
npm test
```

## Module layout

- `migrations/001_init.sql`: PostgreSQL tables, unique `(match_id, seq)` constraint, and unique prediction index.
- `src/config.ts`: Environment validation and production safety checks.
- `src/domain/`: Pure cricket scoring rules, prediction locking and settlement, grounded Q&A, and baseline chat moderation.
- `src/store/`: Shared store interfaces, `PgStore` transactional queries, migration runner, and `MemoryStore`.
- `src/realtime/`: Redis Pub/Sub bus, Redis rate limiter, and `/ws` subscribe-before-replay hub.
- `src/simulator/`: Shared single-writer delivery ingestion path and continuous `demo` match loop.
- `src/routes/`: Express route handlers matching `docs/api.md`.
