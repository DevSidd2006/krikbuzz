# Krikbuzz Live API reference

This document specifies every HTTP endpoint and WebSocket message for Krikbuzz Live. No backend server, database schema, or route code exists in the repository yet.

Entries fall into two groups:

- **Required contract:** Exact routes, query parameters, request fields, and response fields mandated by `docs/info.md` and `docs/requirements.md`. Automated grading tests call these directly.
- **Proposed contract:** Supporting endpoints, extended response fields, and error envelopes proposed to connect the UI mockups in `frontend/mockups/` and the architecture in `krikbuzz-architecture.excalidraw`. All example JSON payloads below are illustrative until implementation begins in Phase 0.

## Conventions

- **Base URLs:** HTTP routes live under `/api`. The realtime WebSocket hub listens at `/ws`.
- **Content type:** HTTP request and response bodies use `application/json` with UTF-8 encoding.
- **Authentication:** Protected endpoints expect `Authorization: Bearer <token>`. Server middleware resolves `userId` and `role` from the verified token and ignores any role supplied by a client.
- **Timestamps:** All timestamps use ISO 8601 UTC strings, such as `2026-12-24T04:06:54Z`.
- **Over numbering:** Predictions and scorecard displays use 1-based over numbers (`1` to `20` in T20). Ball notation `17.2` represents the second legal delivery of the 18th over (`over: 18`, `ballInOver: 2`, `overDisplay: "17.2"`). Over `19` locks when the first delivery of over `19` (`18.1`) is persisted.

### Standard error envelope (proposed)

Every `4xx` and `5xx` HTTP response returns a consistent error object:

```json
{
	"error": {
		"code": "VALIDATION_ERROR",
		"message": "Bucket must be one of 0-5, 6-10, or 11+."
	}
}
```

| Status | Code | Meaning |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Missing required fields, malformed JSON, invalid `bucket`, or negative `since`. |
| `401` | `UNAUTHORIZED` | Missing, expired, or invalid Bearer token, or wrong login credentials. |
| `403` | `FORBIDDEN` | Valid token lacks the required role, such as a `fan` calling `/simulate`. |
| `404` | `NOT_FOUND` | Match or requested resource does not exist. |
| `409` | `CONFLICT` | Duplicate email on signup, duplicate prediction, or prediction submitted after over start. |
| `422` | `MODERATION_BLOCKED` | Chat message rejected by AI abuse moderation (`M5`). |
| `429` | `RATE_LIMITED` | Exceeded `5` chat messages in `10` seconds (`M5`), or AI query rate limit. |
| `503` | `SERVICE_UNAVAILABLE` | Upstream AI provider unavailable on `/ask`. Live ball delivery is unaffected. |

## Endpoint index

| Group | Method & path | Auth | Status | Spec |
| :--- | :--- | :--- | :--- | :--- |
| Health | `GET /api/health` | Public | Required | `docs/info.md` |
| Auth | `POST /api/auth/signup` | Public | Required | `M1` |
| Auth | `POST /api/auth/login` | Public | Required | `M1` |
| Auth | `GET /api/auth/me` | Bearer (`fan`, `admin`) | Proposed | `M1`, `04-auth-and-states.html` |
| Matches | `GET /api/matches` | Public | Required | `M2` |
| Matches | `GET /api/matches/:id` | Public | Proposed | `M2`, `01-match-centre.html` |
| Matches | `GET /api/matches/:id/balls?since=<seq>` | Public | Required | `M2`, `M3` |
| Realtime | `WS /ws?matchId=<id>&since=<seq>` | Public | Required | `M3`, `G1` |
| Predictions | `POST /api/matches/:id/predictions` | Bearer (`fan`, `admin`) | Required | `M4` |
| Predictions | `GET /api/matches/:id/predictions` | Optional Bearer | Proposed | `M4`, `02-predictions-leaderboard.html` |
| Leaderboard | `GET /api/matches/:id/leaderboard` | Public (optional Bearer) | Required | `M4` |
| Chat | `POST /api/matches/:id/chat` | Bearer (`fan`, `admin`) | Required | `M5` |
| Chat | `GET /api/matches/:id/chat` | Public | Proposed | `M5`, `03-chat-and-ask.html` |
| AI | `POST /api/matches/:id/ask` | Public or Bearer (rate-limited) | Required | `M6b` |
| AI | `GET /api/matches/:id/summary` | Public | Implemented | `G2` |
| Admin | `POST /api/matches/:id/simulate` | Bearer (`admin` only) | Required | `M1`, `M2` |
| Push | `POST /api/push/subscribe` | Optional Bearer | Proposed | Bonus |
| Push | `DELETE /api/push/subscribe` | Optional Bearer | Proposed | Bonus |

## Shared data models

### User (`M1`)

| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `string` | Unique user identifier (UUID). |
| `email` | `string` | Lowercased, unique email address. |
| `name` | `string` | Display name shown in chat and leaderboard. |
| `role` | `"fan" \| "admin"` | Server-enforced role. Signup always creates `"fan"`. |

### Ball (`M2`, `M3`, `M6a`)

Every delivery enters through one normalized write pipeline (`MatchFeedAdapter`) inside a database transaction that assigns a unique, strictly increasing `(match_id, seq)` integer.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `seq` | `integer` | Strictly increasing per-match sequence number (`>= 1`). |
| `matchId` | `string` | Match identifier, such as `"demo"`. |
| `cycle` | `integer` | Proposed loop counter for `"demo"` resets so `seq` never resets. |
| `innings` | `1 \| 2` | Current innings number. |
| `over` | `integer` | 1-based over number (`1` to `20` in T20). |
| `ballInOver` | `integer` | Legal balls completed in the over after this delivery (`0` to `6`. Stays `0` if an extra occurs before the first legal ball). |
| `overDisplay` | `string` | Delivery label, such as `"17.2"` or `"17.6"` (`over - 1` + `.` + `ballInOver`). Cumulative completed overs use `"18.0"` in `scoreSnapshot.overs`. |
| `runsBatter` | `integer` | Runs scored off the bat (`>= 0`). |
| `runsExtras` | `integer` | Extra runs from wides, no-balls, byes, or leg-byes (`>= 0`). |
| `runsTotal` | `integer` | `runsBatter + runsExtras`. |
| `extrasType` | `"none" \| "wide" \| "no_ball" \| "bye" \| "leg_bye"` | `bye` and `leg_bye` advance legal balls. `wide` and `no_ball` do not. |
| `isLegal` | `boolean` | `false` for `"wide"` and `"no_ball"`, `true` otherwise. |
| `isWicket` | `boolean` | `true` when a batter is dismissed on this delivery. |
| `dismissalType` | `"none" \| "bowled" \| "caught" \| "lbw" \| "run_out" \| "stumped" \| "hit_wicket"` | Set to `"none"` when `isWicket` is `false`. |
| `batter` | `string` | Striker name. |
| `nonStriker` | `string` | Non-striker name. |
| `bowler` | `string` | Bowler name. |
| `outBatter` | `string \| null` | Dismissed batter name when `isWicket` is `true`, else `null`. |
| `commentary` | `string \| null` | Async one-line AI commentary (`M6a`). Starts `null` on live push if AI is pending. |
| `scoreSnapshot` | `ScoreSummary` | Proposed embedded snapshot (`runs`, `wickets`, `overs`, `runRate`) for instant UI update. |
| `createdAt` | `string` | ISO 8601 UTC timestamp. |

## Health

### `GET /api/health`

**Required (`docs/info.md`).** Returns service liveness status for startup checks, load balancers, and contract tests.

- **Auth:** Public.
- **Response `200 OK`:** Exact payload required by `docs/info.md`.

```json
{
	"status": "ok"
}
```

## Authentication and user endpoints

### `POST /api/auth/signup`

**Required (`M1`).** Registers a new fan account and returns a Bearer token. Server logic hashes the password with Argon2 or bcrypt and forces `role` to `"fan"`.

- **Auth:** Public.
- **Request body:**

```json
{
	"email": "priya@example.com",
	"password": "correct-horse-battery-staple",
	"name": "Priya M."
}
```

- **Response `201 Created` (example):**

```json
{
	"token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
	"user": {
		"id": "usr_01JFW8X9A1B2C3D4E5F6",
		"email": "priya@example.com",
		"name": "Priya M.",
		"role": "fan"
	}
}
```

- **Errors:** `400` invalid email, missing name, or weak password, or `409` email already registered.

### `POST /api/auth/login`

**Required (`M1`).** Authenticates an existing fan or admin and issues a Bearer token.

- **Auth:** Public.
- **Request body:**

```json
{
	"email": "priya@example.com",
	"password": "correct-horse-battery-staple"
}
```

- **Response `200 OK` (example):**

```json
{
	"token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
	"user": {
		"id": "usr_01JFW8X9A1B2C3D4E5F6",
		"email": "priya@example.com",
		"name": "Priya M.",
		"role": "fan"
	}
}
```

- **Errors:** `400` missing credentials, or `401` invalid email or password.

### `GET /api/auth/me`

**Proposed (`M1`, `04-auth-and-states.html`).** Restores the current user profile and role after page reload.

- **Auth:** Bearer (`fan` or `admin`).
- **Response `200 OK` (example):**

```json
{
	"user": {
		"id": "usr_01JFW8X9A1B2C3D4E5F6",
		"email": "priya@example.com",
		"name": "Priya M.",
		"role": "fan"
	}
}
```

- **Errors:** `401` missing or invalid token.

## Matches, scorecard, and ball feed

### `GET /api/matches`

**Required (`M2`).** Lists available matches with current scores and latest sequence numbers. Always includes the continuous simulated match with `id: "demo"`.

- **Auth:** Public.
- **Query parameters (proposed optional):** `status` (`"live" | "upcoming" | "completed"`).
- **Response `200 OK` (example):**

```json
{
	"matches": [
		{
			"id": "demo",
			"title": "Bengaluru XI vs Mumbai XI",
			"format": "T20",
			"status": "live",
			"currentInnings": 2,
			"target": 191,
			"lastSeq": 142,
			"battingTeam": {
				"code": "MUM",
				"name": "Mumbai XI",
				"runs": 164,
				"wickets": 4,
				"overs": "17.2",
				"runRate": 9.46
			},
			"bowlingTeam": {
				"code": "BLR",
				"name": "Bengaluru XI",
				"runs": 190,
				"wickets": 6,
				"overs": "20.0",
				"runRate": 9.5
			}
		}
	]
}
```

### `GET /api/matches/:id`

**Proposed (`M2`, `01-match-centre.html`).** Returns the full match centre snapshot: both innings totals, current crease batters, active bowler, recent balls, open prediction over, and `lastSeq`. Clients fetch this once before connecting to `/ws`.

- **Auth:** Public.
- **Response `200 OK` (example):**

```json
{
	"match": {
		"id": "demo",
		"title": "Bengaluru XI vs Mumbai XI",
		"format": "T20",
		"status": "live",
		"cycle": 1,
		"currentInnings": 2,
		"target": 191,
		"lastSeq": 142,
		"score": {
			"runs": 164,
			"wickets": 4,
			"legalBalls": 104,
			"overs": "17.2",
			"runRate": 9.46,
			"requiredRunRate": 10.13,
			"runsNeeded": 27,
			"ballsRemaining": 16
		},
		"batters": [
			{
				"name": "A. Sharma",
				"onStrike": true,
				"runs": 62,
				"balls": 37,
				"fours": 6,
				"sixes": 3,
				"strikeRate": 167.57
			},
			{
				"name": "R. Nair",
				"onStrike": false,
				"runs": 19,
				"balls": 14,
				"fours": 2,
				"sixes": 0,
				"strikeRate": 135.71
			}
		],
		"bowler": {
			"name": "K. Patel",
			"overs": "3.2",
			"maidens": 0,
			"runs": 31,
			"wickets": 2,
			"economy": 9.3
		},
		"openPredictionOver": {
			"innings": 2,
			"over": 19,
			"locksOnBall": "18.1"
		},
		"recentBalls": []
	}
}
```

- **Errors:** `404` unknown match ID.

### `GET /api/matches/:id/balls?since=<seq>`

**Required (`M2`, `M3`).** Returns every stored delivery with `seq > since` in strictly ascending `seq` order.

- **Auth:** Public.
- **Query parameters:**
  - `since` (optional integer, defaults to `0`, must be `>= 0`).
  - `limit` (proposed optional integer, default and max `500` per request to prevent unbounded replay reads).
- **Response `200 OK` (example):** Required wrapper key `"balls"`.

```json
{
	"balls": [
		{
			"seq": 141,
			"matchId": "demo",
			"cycle": 1,
			"innings": 2,
			"over": 18,
			"ballInOver": 1,
			"overDisplay": "17.1",
			"runsBatter": 0,
			"runsExtras": 1,
			"runsTotal": 1,
			"extrasType": "wide",
			"isLegal": false,
			"isWicket": false,
			"dismissalType": "none",
			"batter": "R. Nair",
			"nonStriker": "A. Sharma",
			"bowler": "K. Patel",
			"outBatter": null,
			"commentary": "Patel strays down leg side; wide called and the ball will be rebowled.",
			"scoreSnapshot": {
				"runs": 163,
				"wickets": 4,
				"overs": "17.1",
				"runRate": 9.5
			},
			"createdAt": "2026-12-24T04:06:51Z"
		},
		{
			"seq": 142,
			"matchId": "demo",
			"cycle": 1,
			"innings": 2,
			"over": 18,
			"ballInOver": 2,
			"overDisplay": "17.2",
			"runsBatter": 1,
			"runsExtras": 0,
			"runsTotal": 1,
			"extrasType": "none",
			"isLegal": true,
			"isWicket": false,
			"dismissalType": "none",
			"batter": "R. Nair",
			"nonStriker": "A. Sharma",
			"bowler": "K. Patel",
			"outBatter": null,
			"commentary": "Worked smoothly to long-on for a single; Sharma retains strike.",
			"scoreSnapshot": {
				"runs": 164,
				"wickets": 4,
				"overs": "17.2",
				"runRate": 9.46
			},
			"createdAt": "2026-12-24T04:06:54Z"
		}
	]
}
```

- **Errors:** `400` invalid or negative `since`, or `404` unknown match ID.

## Realtime WebSocket hub

### `WS /ws?matchId=<id>&since=<seq>`

**Required (`M3`, `G1`).** Standard WebSocket endpoint using native WebSocket frames (not Socket.IO). Delivers missed balls in strict `seq` order before live balls, keeping live fan-out under `1` second across connected clients.

- **Auth:** Public connection so unauthenticated match viewers and multi-client evaluation suites connect directly. Optional `?token=<jwt>` may be added later only for user-scoped flags. Never require auth to receive match balls.
- **Query parameters:**
  - `matchId` (required string, such as `demo`). Server closes with `1008` if missing or unknown.
  - `since` (optional non-negative integer). When provided, the server replays all stored deliveries with `seq > since` in ascending `seq` order before delivering new live deliveries. When omitted, the server streams new live events from the current head sequence.

#### Subscribe-before-replay ordering contract

1. Server validates `matchId` and `since`.
2. Server subscribes the connection to the Redis Pub/Sub match channel and buffers incoming live events in memory.
3. Server queries PostgreSQL for `seq > since ORDER BY seq ASC` and sends each missed ball frame in order.
4. Server flushes buffered live events whose `seq` is strictly greater than the highest replayed `seq`, then switches to direct live forwarding.

#### Server-to-client message types

**1. `ball` (Required, `docs/info.md`)**

Sent for both replayed deliveries (`seq > since`) and newly bowled live deliveries. Must include `"type": "ball"` and integer `"seq"`, and must be emitted immediately after database commit without waiting for LLM commentary.

```json
{
	"type": "ball",
	"seq": 143,
	"matchId": "demo",
	"cycle": 1,
	"innings": 2,
	"over": 18,
	"ballInOver": 3,
	"overDisplay": "17.3",
	"runsBatter": 4,
	"runsExtras": 0,
	"runsTotal": 4,
	"extrasType": "none",
	"isLegal": true,
	"isWicket": false,
	"dismissalType": "none",
	"batter": "A. Sharma",
	"nonStriker": "R. Nair",
	"bowler": "K. Patel",
	"outBatter": null,
	"commentary": null,
	"scoreSnapshot": {
		"runs": 168,
		"wickets": 4,
		"overs": "17.3",
		"runRate": 9.6
	},
	"createdAt": "2026-12-24T04:06:57Z"
}
```

**2. `replay_complete` (Proposed)**

Marks the boundary between PostgreSQL catch-up frames and live stream frames.

```json
{
	"type": "replay_complete",
	"matchId": "demo",
	"replayedCount": 4,
	"lastSeq": 142
}
```

**3. `commentary` (Proposed, `M6a`)**

Sent asynchronously when the AI worker finishes generating the one-line commentary for an already committed `seq`.

```json
{
	"type": "commentary",
	"matchId": "demo",
	"seq": 143,
	"commentary": "Sharma punches past extra cover for four, bringing the target down to 23 off 15."
}
```

**4. `chat` (Proposed, `M5`)**

Broadcasts an accepted, moderation-cleared fan chat message to viewers of `matchId`.

```json
{
	"type": "chat",
	"matchId": "demo",
	"message": {
		"id": "msg_01JFW92A99",
		"userId": "usr_01JFW8X9A1B2C3D4E5F6",
		"userName": "Priya M.",
		"text": "Clean shot through the covers!",
		"overDisplay": "17.3",
		"createdAt": "2026-12-24T04:06:59Z"
	}
}
```

**5. `prediction_update` (Proposed, `M4`)**

Notifies connected clients when an over locks or settles so the prediction panel and leaderboard refresh without polling.

```json
{
	"type": "prediction_update",
	"matchId": "demo",
	"innings": 2,
	"over": 18,
	"status": "settled",
	"actualRuns": 11,
	"actualBucket": "11+"
}
```

**6. `innings_summary` (Proposed, `G2`)**

Broadcasts three grounded highlights when the async AI worker finishes summarizing a completed innings.

```json
{
	"type": "innings_summary",
	"matchId": "demo",
	"innings": 1,
	"highlights": [
		"Bengaluru XI posted 190/6 in 20.0 overs.",
		"Top partnership added 64 runs between overs 11 and 16.",
		"Mumbai XI bowlers conceded 14 extras including 8 wides."
	],
	"asOfSeq": 124
}
```

**7. `error` (Proposed)**

Sent before closing when a connection parameter is invalid.

```json
{
	"type": "error",
	"code": "INVALID_QUERY",
	"message": "Query parameter matchId is required."
}
```

## Predictions and leaderboard

### `POST /api/matches/:id/predictions`

**Required (`M4`).** Submits one runs-bucket prediction for a future over of an innings.

- **Auth:** Bearer (`fan` or `admin`).
- **Request body:** Exact fields required by `docs/info.md`.

```json
{
	"innings": 2,
	"over": 19,
	"bucket": "6-10"
}
```

- **Rules:**
  - `bucket` must be `"0-5"`, `"6-10"`, or `"11+"`.
  - `over` must be a future over that has not started yet (no delivery recorded for `(matchId, innings, over)` and innings still active).
  - Enforced inside a PostgreSQL transaction with a unique constraint on `(match_id, innings, over_number, user_id)` so concurrent clicks cannot create duplicate picks or bypass the lock.
  - Settled after the over completes (`6` legal balls): `10` points for exact bucket, `3` points for adjacent bucket (`0-5` and `6-10`, or `6-10` and `11+`), `0` points otherwise.
- **Response `201 Created` (example):**

```json
{
	"prediction": {
		"id": "pred_01JFW95B22",
		"matchId": "demo",
		"userId": "usr_01JFW8X9A1B2C3D4E5F6",
		"innings": 2,
		"over": 19,
		"bucket": "6-10",
		"status": "open",
		"points": null,
		"createdAt": "2026-12-24T04:07:05Z"
	}
}
```

- **Errors:** `400` invalid `innings`, `over`, or `bucket`, `401` unauthenticated, `404` unknown match, or `409` duplicate prediction or over already started or locked.

### `GET /api/matches/:id/predictions`

**Proposed (`M4`, `02-predictions-leaderboard.html`).** Returns the currently open prediction over, crowd pick distribution percentages, and (when authenticated) the caller's picks and settled points for the match.

- **Auth:** Optional Bearer. Without a token, `myPredictions` is `[]`.
- **Response `200 OK` (example):**

```json
{
	"matchId": "demo",
	"openOver": {
		"innings": 2,
		"over": 19,
		"locksOnBall": "18.1",
		"totalPicks": 1248,
		"distribution": {
			"0-5": 24,
			"6-10": 48,
			"11+": 28
		}
	},
	"myPredictions": [
		{
			"id": "pred_01JFW95B22",
			"innings": 2,
			"over": 19,
			"bucket": "6-10",
			"status": "open",
			"actualRuns": null,
			"actualBucket": null,
			"points": null
		},
		{
			"id": "pred_01JFW91C10",
			"innings": 2,
			"over": 17,
			"bucket": "6-10",
			"status": "settled",
			"actualRuns": 14,
			"actualBucket": "11+",
			"points": 3
		}
	]
}
```

### `GET /api/matches/:id/leaderboard`

**Required (`M4`).** Returns ranked prediction standings ordered by total points descending, then exact-hit count descending.

- **Auth:** Public (optional Bearer to resolve `currentUser` rank).
- **Query parameters (proposed optional):**
  - `scope`: `"match"` (default) | `"innings"` | `"all"`.
  - `innings`: `"1"` | `"2"` (used when `scope=innings`).
  - `limit`: integer (default `50`, max `100`).
- **Response `200 OK` (example):**

```json
{
	"matchId": "demo",
	"scope": "match",
	"entries": [
		{
			"rank": 1,
			"userId": "usr_01JFW8X9A1B2C3D4E5F6",
			"name": "Priya M.",
			"points": 94,
			"exactCount": 7,
			"predictionsCount": 14
		},
		{
			"rank": 2,
			"userId": "usr_01JFW8Y2B8C9D0E1F2G3",
			"name": "Rohan K.",
			"points": 88,
			"exactCount": 6,
			"predictionsCount": 14
		}
	],
	"currentUser": {
		"rank": 14,
		"userId": "usr_01JFW8Z5K4L5M6N7P8Q9",
		"name": "You",
		"points": 56,
		"exactCount": 4,
		"predictionsCount": 12
	}
}
```

- **Errors:** `404` unknown match ID.

## Fan chat

### `POST /api/matches/:id/chat`

**Required (`M5`).** Posts a chat message to a match room after enforcing the rate limit and AI abuse moderation. Accepted messages are stored in PostgreSQL and broadcast to connected `/ws` clients.

- **Auth:** Bearer (`fan` or `admin`).
- **Request body:** Exact field required by `docs/info.md`.

```json
{
	"text": "Keep Sharma on strike for the final over."
}
```

- **Rules:**
  - Server enforces a maximum of `5` messages per `10` seconds via Redis before broadcasting (`429` on the 6th rapid request, with `Retry-After` seconds header).
  - Server screens text with AI abuse moderation (`M5`). Abusive or harassing messages return `422 Unprocessable Entity`, are never persisted, and are never broadcast.
  - Accepted text is stored raw and escaped before rendering on clients to prevent XSS.
- **Response `201 Created` (example):**

```json
{
	"message": {
		"id": "msg_01JFW98Z11",
		"matchId": "demo",
		"userId": "usr_01JFW8X9A1B2C3D4E5F6",
		"userName": "Priya M.",
		"text": "Keep Sharma on strike for the final over.",
		"overDisplay": "17.2",
		"createdAt": "2026-12-24T04:07:12Z"
	}
}
```

- **Errors:** `400` empty or oversized text (`> 500` chars), `401` unauthenticated, `404` unknown match, `422` blocked by AI moderation, or `429` rate limit exceeded (`5` messages in `10` seconds).

### `GET /api/matches/:id/chat`

**Proposed (`M5`, `03-chat-and-ask.html`).** Returns recent accepted chat messages so a fan joining mid-match sees room context.

- **Auth:** Public.
- **Query parameters (proposed optional):** `limit` (default `50`, max `100`), `before` (ISO timestamp cursor).
- **Response `200 OK` (example):**

```json
{
	"matchId": "demo",
	"messages": [
		{
			"id": "msg_01JFW98Z11",
			"matchId": "demo",
			"userId": "usr_01JFW8X9A1B2C3D4E5F6",
			"userName": "Priya M.",
			"text": "Keep Sharma on strike for the final over.",
			"overDisplay": "17.2",
			"createdAt": "2026-12-24T04:07:12Z"
		}
	]
}
```

- **Errors:** `404` unknown match ID.

## Grounded AI ("Ask the match" and innings summary)

### `POST /api/matches/:id/ask`

**Required (`M6b`).** Answers a natural-language question using only persisted database facts for `:id`. Refuses questions that stored match data cannot verify and never invents statistics.

- **Auth:** Public or Bearer (rate-limited per open decisions). Do not hard-block automated evaluation tests that omit a token unless the spec is explicitly tightened.
- **Request body:** Exact field required by `docs/info.md`.

```json
{
	"question": "Who is the top scorer for Mumbai XI?"
}
```

- **Response `200 OK` (example grounded answer):** Required key `"answer"`.

```json
{
	"answer": "A. Sharma leads Mumbai XI with 62 runs off 37 balls (6 fours, 3 sixes, strike rate 167.57) through 17.2 overs.",
	"grounded": true,
	"asOfSeq": 142
}
```

- **Response `200 OK` (example refusal when data is unavailable):**

```json
{
	"answer": "That information is not available in the recorded match data. You can ask about recorded scores, batters, bowlers, overs, extras, or wickets.",
	"grounded": false,
	"asOfSeq": 142
}
```

- **Errors:** `400` empty or oversized question, `404` unknown match, `429` rate limit exceeded, or `503` AI provider unavailable (when no deterministic DB fallback answers the query).

### `GET /api/matches/:id/summary`

**Implemented (`G2`).** Returns AI-generated three-highlight summaries for completed innings, grounded in stored match deliveries. Summaries are stored per match, cycle, and innings, so completed summaries stay retrievable after the `demo` simulator auto-resets to a new cycle.

- **Auth:** Public.
- **Query parameters:**
  - `cycle` (optional positive integer): Return summaries stored for this cycle only. When omitted, the highest cycle that has stored summaries for the match is selected; if no summaries exist yet, the match's current cycle is used and `summaries` is empty.
  - `innings` (optional `"1"` | `"2"`): Filter within the selected cycle only.
- **Cycle labelling:** Top-level `cycle` is the cycle the returned summaries belong to, `currentCycle` is the match's current cycle, and `isCurrentCycle` is `true` only when the two match. Each summary also carries its own `cycle`. A summary is never relabelled when the demo advances cycles: after a reset, the default request still returns the latest completed cycle with `isCurrentCycle: false`; use `?cycle=<n>` to read an older cycle, or `?cycle=<currentCycle>` to see only the new cycle (empty until its first innings completes).
- **Response `200 OK` (example after the demo auto-reset: cycle 1 summary, match now in cycle 2):**

```json
{
	"matchId": "demo",
	"cycle": 1,
	"currentCycle": 2,
	"isCurrentCycle": false,
	"availableCycles": [1],
	"summaries": [
		{
			"cycle": 1,
			"innings": 1,
			"highlights": [
				"Bengaluru XI finished on 190/6 from 20.0 overs.",
				"Powerplay closed at 54/1 after 6.0 overs.",
				"K. Patel and R. Nair conceded 14 extras across the innings."
			],
			"asOfSeq": 124,
			"generatedAt": "2026-12-24T04:01:10.000Z",
			"source": "llm"
		}
	]
}
```

- **Response fields:** `matchId`; `cycle` (selected cycle); `currentCycle` (match's live cycle); `isCurrentCycle`; `availableCycles` (ascending cycles with at least one stored summary); `summaries` (items: `cycle`, `innings`, `highlights`, `asOfSeq`, `generatedAt`, `source`). `source` is `"llm"` only when all three highlights came from the model and `"fallback"` when any line is deterministic.
- **WebSocket:** The `innings_summary` event also carries `cycle`, so clients can distinguish a late-arriving summary for a previous cycle from the current one.
- **Errors:** `400` invalid `cycle` or `innings`, `404` unknown match ID.

## Admin simulator control

### `POST /api/matches/:id/simulate`

**Required (`M1`, `M2`).** Admin-only endpoint that injects a simulated delivery (or triggers the next simulated delivery) through the same `MatchFeedAdapter` write path as the background `demo` worker.

- **Auth:** Bearer token with `role === "admin"`. Returns `401` if unauthenticated and `403` if authenticated as `"fan"`.
- **Request body (proposed optional fields):** All fields optional so an empty `{}` body still advances the simulation by one valid delivery.

```json
{
	"runsBatter": 4,
	"extrasType": "none",
	"runsExtras": 0,
	"isWicket": false,
	"dismissalType": "none"
}
```

- **Rules:**
  - Validates delivery legality against cricket rules (`docs/cricket-rules.md`). `wide` and `no_ball` do not advance legal ball count. `lbw` cannot occur on `no_ball`. A chase ends immediately when the target is reached. An innings ends at `10` wickets or `20.0` legal overs.
  - Persists `(match_id, seq)` before publishing `"type": "ball"` to Redis Pub/Sub.
- **Response `201 Created` (example):**

```json
{
	"ball": {
		"seq": 143,
		"matchId": "demo",
		"cycle": 1,
		"innings": 2,
		"over": 18,
		"ballInOver": 3,
		"overDisplay": "17.3",
		"runsBatter": 4,
		"runsExtras": 0,
		"runsTotal": 4,
		"extrasType": "none",
		"isLegal": true,
		"isWicket": false,
		"dismissalType": "none",
		"batter": "A. Sharma",
		"nonStriker": "R. Nair",
		"bowler": "K. Patel",
		"outBatter": null,
		"commentary": null,
		"scoreSnapshot": {
			"runs": 168,
			"wickets": 4,
			"overs": "17.3",
			"runRate": 9.6
		},
		"createdAt": "2026-12-24T04:06:57Z"
	}
}
```

- **Errors:** `400` invalid cricket delivery combination, `401` missing or invalid token, `403` caller role is not `"admin"`, or `404` unknown match ID.

## Bonus endpoints (post-release, Phase 7)

Only start these after Phase 6 passes.

### `POST /api/push/subscribe`

**Proposed (Bonus).** Registers a browser Web Push subscription for wicket alerts (`matchId`, `endpoint`, and `keys`).

- **Auth:** Optional Bearer.
- **Request body (example):**

```json
{
	"matchId": "demo",
	"subscription": {
		"endpoint": "https://fcm.googleapis.com/fcm/send/...",
		"keys": {
			"p256dh": "...",
			"auth": "..."
		}
	}
}
```

- **Response `201 Created`:** `{ "subscribed": true }`

### `DELETE /api/push/subscribe`

**Proposed (Bonus).** Unregisters a browser push endpoint.

- **Auth:** Optional Bearer.
- **Request body (example):** `{ "endpoint": "https://fcm.googleapis.com/fcm/send/..." }`
- **Response `200 OK`:** `{ "subscribed": false }`

## Open contract decisions (settle before coding Phase 1 to Phase 5)

1. **Mid-over prediction settlement (`M4`, `docs/cricket-rules.md`):** Decide whether predictions for an over interrupted by match completion (10th wicket or winning chase mid-over) are voided or settled from runs scored up to that ball.
2. **Demo loop cycle reset (`M2`, `M3`, `docs/phases.md`):** Confirm whether `seq` increments monotonically across demo restarts (`cycle` increments while `seq` keeps increasing) and how past user predictions behave across restarts (recommended: archive by `cycle` so `seq` replay never collides).
3. **Chat rate-limit scope and `422` counting (`M5`, `dashboard.html`):** Decide whether the `5` messages per `10` seconds window applies per `userId` globally or per `(userId, matchId)`, and whether messages rejected with `HTTP 422` count against the rate-limit quota.
4. **Authentication requirement on `/ask` (`M6b`):** Decide whether `POST /api/matches/:id/ask` requires a Bearer token or allows anonymous rate-limited access so standalone evaluation checks succeed either way.
5. **Initial admin seeding (`M1`, `docs/phases.md`):** Define the environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`) used by database seed scripts so test logins exist on fresh deployments without storing secrets in Git.
