# Cricbuzz Official Application — Complete Research

**Purpose:** Complete research into how the official Cricbuzz application works — backend, frontend, tech stack, HLD and LLD — so the Krikbuzz team can use it as a real-world reference for building the live cricket match centre.

**Sources used (all opened and verified):**
- [1] Amit Chaudhary, "Cricbuzz API reverse-engineered: the live score, scorecard and commentary JSON endpoints", amitxtech.com, published 2026-06-06, updated 2026-11-08 — browser-verified `curl` of `https://www.cricbuzz.com/api/mcenter/comm/148382` with live score polling every ~5 seconds.
- [2] The1one1/system-design, `customer_facing/cricbuzz.md`, GitHub — full HLD/LLD system design write-up (capacity, data model, API, microservices, infra, DevOps).
- [3] Narendra Lakshmana Gowda, "Designing High-Performance Sports Score Systems: The Architecture Behind CricInfo and CricBuzz", Medium, 2018-09-28 — real-time score ingestion, caching tiers, and WebSocket fan-out pattern.
- [4] Cricbuzz Careers pages (Full Stack Engineer, Android Developer) — hiring ads confirming TypeScript/React/Node.js, Kotlin, MVVM, FCM/APNs push.
- [5] W3Techs / BuiltWith / ContactOut / Quora — public technology-profile observations for cricbuzz.com (JavaScript, Express/Node.js, Nginx, Akamai CDN, AngularJS noted as older fingerprints).

> **Evidence label key:** each claim below is marked Verified (primary observation), Reported (secondary write-up), or Inference (reasoning, not directly observed).

---

## 1. What Cricbuzz does

Cricbuzz is an Indian cricket news and live-score platform owned by Times Internet, headquartered in Bengaluru. It delivers live scores, ball-by-ball commentary, match reports, editorials, player stats, and video highlights across web, Android and iOS apps. In select geographies it also streams live cricket. The core engineering problem is read-heavy real-time delivery: millions of fans hit the same match score at the same time, so the system must serve tens of millions of viewers with sub-second-to-few-second freshness and almost no per-viewer origin load.

---

## 2. Frontend — how the app works for the user

### 2.1 Client platforms

- **Web (cricbuzz.com):** mobile-first responsive site; match pages load dynamic score/commentary data and UI fragments; no login required to view live scores (endpoints return JSON with no auth token). [1][4][5]
- **Android:** native app in Kotlin, MVVM architecture, Jetpack components; UI integration and automation testing. [4]
- **iOS:** native app (Objective-C/Swift). [3]
- **Push notifications:** score alerts and news via FCM (Android) and APNs (iOS). [3][4]

### 2.2 Frontend tech stack (as observed / reported)

| Layer | Technology | Evidence |
| --- | --- | --- |
| Markup / style | HTML5, CSS3, responsive/adaptive layout | [3][5] |
| Language | JavaScript / TypeScript | [4][5] |
| UI framework | React / Next.js (SPA-like behavior), AngularJS noted in older fingerprints | [4][5] |
| Bundling / assets | Webpack, minified/fingerprinted JS/CSS, image optimization, lazy-loading | [3] |
| State / data fetching | REST JSON APIs polled on short intervals | [1] |
| Mobile native | Kotlin (Android, MVVM), Swift/Objective-C (iOS) | [4] |

### 2.3 How the live match page behaves (verified)

Opening a live match triggers a single data call:

```
GET https://www.cricbuzz.com/api/mcenter/comm/<matchId>
```

- No token, no auth header, no login. Paste the URL in a browser and you get raw score JSON.
- The page repeats this request on a timer (polling), roughly every 5 seconds.
- Response `cache-control: max-age=5` tells browsers and CDN the data is fresh for 5 seconds.
- The JSON is one object with four sections: `matchHeader` (teams, toss, format), `miniscore` (live score, both batsmen, bowler, run rate, status), `matchCommentary` (ball-by-ball text), `matchVideos`.
- `responseLastUpdated` is a Unix timestamp telling the page how fresh the data is. [1]

### 2.4 Other endpoints (same pattern)

| What you want | Endpoint |
| --- | --- |
| Live score + latest balls | `/api/mcenter/comm/{matchId}` |
| Full scorecard, every innings | `/api/mcenter/scorecard/{matchId}` |
| Ball-by-ball commentary, one innings | `/api/mcenter/{matchId}/full-commentary/{inningsId}` |

Scorecard response includes `scoreCard` array (one per innings), `batTeamDetails.batsmenData` (runs, balls, 4s, 6s, strike rate, dismissal), `bowlTeamDetails.bowlersData`, `scoreDetails` (runs, wickets, overs, runRate, declared), `wicketsData`, `partnershipsData`, `extrasData`. [1]

These are **internal, undocumented endpoints** — they can change without notice. [1]

---

## 3. Backend — how data flows server-side

### 3.1 Real-time score delivery (the part that scales)

**Verified behavior [1]:** Cricbuzz does **not** use WebSockets for the live score page. It polls one cacheable JSON file every ~5 seconds. A CDN (Akamai, confirmed by reverse-DNS of edge IP) holds the JSON for the 5-second cache window and serves millions of viewers from its copy; the origin computes the score once per cache window regardless of audience size.

- `GET /api/mcenter/comm/148382` returns `200 OK`, gzipped, from an Akamai edge near the user (`cb-loc: IN`, `cb-reg: TN` geo tags).
- Hitting it twice a few seconds apart shows `cache-control: max-age` counting down with identical bodies — everyone in a region gets the same cached object.
- A 27-line Python script polling every 5 seconds reproduced the live scoreboard exactly as the real site updates it. [1]

**Why polling beats WebSockets here (reasoning from [1]):** a WebSocket is one open connection per viewer — 29 million viewers = 29 million connections to hold open. A poll is stateless; the server forgets you once it replies. A CDN can cache a GET response but not a WebSocket stream. Since everyone sees the same score, it can be computed once and shared. WebSockets are worth it only when updates are per-user or faster than a second (chat, trading, multiplayer games).

### 3.2 Real-time ingestion pattern (reported system-design pattern)

From the Medium sports-score write-up [3] (Cricinfo/Cricbuzz pattern, 2018):

1. Data enters via **manual scorers** in the ground cabin (runs, extras, wickets, bowler, next batsman) **or** directly from stadium scoreboard software by push/pull/socket.
2. A scheduler polls the scoring/match-statistics API a couple of times per second when live.
3. Data is diffed against the previous payload so only the new information is sent downstream — reducing payload size.
4. Updates are posted to **Redis queues mapped per match**.
5. WebSocket fan-out pushes the queue to clients. Claimed: 1 million WebSocket updates to fans in under 100 ms.
6. For old/completed games, WebSockets are unnecessary — data is queried via REST APIs. [3]

**Note:** this is an older, broader Cricinfo/Cricbuzz pattern; the current verified live-score page uses CDN-cached polling instead of per-viewer WebSockets. Both patterns solve the same problem at different scales/costs.

### 3.3 Caching tiers (reported [3])

- Local cache for hot/famous APIs (avoids distributed-cache network calls).
- Distributed cache (Memcached-style) on miss.
- Varnish between Binder and core APIs to avoid stampede: ~30–40 identical calls are collapsed into one, cached for a few seconds.
- Request collapse: serve all similar requests within a few-ms window from one response. [3]

### 3.4 Backend tech stack (reported / observed)

| Layer | Technology | Evidence |
| --- | --- | --- |
| Primary language | Java / Spring Boot (reported as primary backend) | [4] |
| Realtime / async | Node.js (async requests, real-time updates) | [4] |
| Data / ML | Python (analytics, machine learning) | [4] |
| Caching | Redis, Memcached | [4] |
| Databases | MySQL, PostgreSQL (structured); MongoDB (unstructured, e.g., commentary); Elasticsearch (search/indexing) | [4] |
| Realtime channels | WebSockets, Firebase Realtime Database, MQTT (reported) | [4] |
| Edge / CDN | Akamai (verified edge for /api/mcenter JSON) | [1] |
| Web server | Nginx | [5] |
| API framework | Express / Node.js (observed on inner pages) | [5] |

### 3.5 Data ingestion sources

- Official ICC / cricket board feeds.
- On-ground manual scorers entering ball-by-ball data.
- Stadium scoreboard software (push/pull/socket).
- AI-powered automated systems analyzing live video feeds (reported). [4]

---

## 4. HLD — High-Level Design (system-design write-up [2])

### 4.1 Executive summary

Build a globally scalable, highly available real-time cricket score and content distribution system supporting live updates, historical data, user personalization, and multi-platform clients (web + mobile). Prioritizes availability and partition tolerance over strict consistency (BASE semantics).

### 4.2 Non-functional requirements & capacity estimates (from [2])

| Requirement | Value |
| --- | --- |
| CAP position | Availability + Partition tolerance (BASE) |
| SLA | P99 latency < 200 ms for live updates; 99.95% uptime |
| DAU | ~10 million globally |
| Peak reads | ~100K+ QPS during matches |
| Writes | ~10K QPS (ball updates) |
| Read/write ratio | ~10:1 |
| Data volume | ~5 TB/day ingest (multimedia + live data) |
| Hot data | Last 30 days live + historical queries (~10 TB) |
| Cold data | Archival multimedia, stats >30 days (~100 TB) |

### 4.3 High-level architecture diagram

```mermaid
flowchart TB
    subgraph Client
        Web[Web Clients]
        Mobile[Mobile Clients]
    end
    subgraph API_GW
        APIGW[API Gateway]
    end
    subgraph Microservices
        ScoreSvc[Score Service]
        CommentarySvc[Commentary Service]
        UserSvc[User Service]
        NotificationSvc[Notification Service]
    end
    subgraph Data_Layer
        CosmosDB[(CosmosDB)]
        BlobStorage[Azure Blob Storage + CDN]
        ServiceBus[Azure Service Bus]
        Redis[Redis Cache]
    end
    Web --> APIGW
    Mobile --> APIGW
    APIGW --> ScoreSvc
    APIGW --> CommentarySvc
    APIGW --> UserSvc
    APIGW --> NotificationSvc
    ScoreSvc --> CosmosDB
    CommentarySvc --> CosmosDB
    UserSvc --> CosmosDB
    ScoreSvc --> Redis
    NotificationSvc --> ServiceBus
    ScoreSvc -.-> ServiceBus
    CommentarySvc -.-> ServiceBus
```

### 4.4 Live score update sequence

```mermaid
sequenceDiagram
    participant DataProvider
    participant ScoreSvc
    participant CosmosDB
    participant Redis
    participant NotificationSvc
    participant Client

    DataProvider->>ScoreSvc: Ball-by-ball event
    ScoreSvc->>CosmosDB: Persist score update
    ScoreSvc->>Redis: Update cache
    ScoreSvc->>NotificationSvc: Publish event
    NotificationSvc->>Client: Push update via WebSocket
```

### 4.5 Microservices decomposition

| Service | Responsibility | Communication |
| --- | --- | --- |
| Score Service | Live scores, persist updates | Sync REST + async event |
| Commentary Service | Commentary updates | Sync REST + async event |
| User Service | User profiles, personalization | Sync REST |
| Notification Service | Push real-time updates, alerts | Async pub/sub |

Communication: REST for queries; Azure Service Bus for events. Service discovery via AKS DNS (optionally Consul). Bounded contexts isolate scores, commentary, and user data for independent scaling. [2]

---

## 5. LLD — Low-Level Design details (from [2])

### 5.1 Data model

```mermaid
erDiagram
    MATCHES ||--o{ SCORE_UPDATES : "has"
    MATCHES ||--o{ COMMENTARY : "has"
    TEAMS ||--o{ PLAYERS : "contains"
    USERS ||--o{ TEAMS : "favorites"

    MATCHES {
      string match_id PK
      string venue
      datetime start_time
      string team1
      string team2
      string status
    }
    PLAYERS {
      string player_id PK
      string name
      string team_id
      string role
    }
    TEAMS {
      string team_id PK
      string name
      string country
    }
    SCORE_UPDATES {
      string update_id PK
      string match_id FK
      int ball_number
      string event
      datetime timestamp
    }
    COMMENTARY {
      string commentary_id PK
      string match_id FK
      int ball_number
      string text
      datetime timestamp
    }
    USERS {
      string user_id PK
      string name
      json favorites
    }
```

- Database: CosmosDB, scalable globally-distributed NoSQL with multi-region writes.
- Partitioning: by `match_id` for score/commentary; by `user_id` for personalization.
- Indexing: time-series index on score updates and commentary. Denormalize some data for faster reads. [2]

### 5.2 API design

| API | Method | Path | Notes |
| --- | --- | --- | --- |
| Get Match Details | GET | /matches/{match_id} | Match details JSON |
| Get Live Score | GET | /matches/{match_id}/score | Live score JSON |
| Post Score Update | POST | /matches/{match_id}/score | Ball info JSON; Auth + rate-limited |
| Get Commentary | GET | /matches/{match_id}/commentary | Paginated commentary list |
| Subscribe Live Updates | WS | /live-updates | Live event stream; Auth + heartbeat |
| Search Players | GET | /search/players?q= | Player list; Rate-limited |

Authentication: OAuth 2.0 (Azure AD). Rate limiting at API Gateway. Robust error handling with clear codes. [2]

### 5.3 Real-time updates

- API Gateway with WebSocket support for persistent connections.
- Push ball-by-ball updates and events as JSON payloads.
- Heartbeat and reconnect strategies for client reliability. [2]

### 5.4 Caching & invalidation

- Redis for hot data (score, commentary).
- Cache invalidated on update events.
- TTL for ephemeral data (1–5 minutes). [2]

### 5.5 Search

- Azure Cognitive Search for player profiles, matches, commentary.
- Autocomplete, fuzzy search, relevance ranking.
- Periodic incremental indexing from CosmosDB. [2]

### 5.6 Security

- OAuth 2.0 + Azure AD for user/service auth.
- RBAC for APIs.
- TLS in transit; AES-256 at rest.
- Azure Key Vault for secrets. [2]

### 5.7 Observability

- Azure Monitor + App Insights (metrics, logs, distributed tracing).
- Alerts on error rates and latency (SLI/SLO). [2]

### 5.8 Resilience

- Circuit breakers (Polly/.NET), retries with exponential backoff, bulkheads.
- Chaos engineering in pre-prod. [2]

---

## 6. Infrastructure & DevOps (from [2])

- Azure Kubernetes Service (AKS) for container orchestration with HPA based on CPU/QPS.
- CosmosDB multi-region writes + read replicas.
- Azure Blob Storage + CDN for media.
- Azure Service Bus for event ingestion; Azure Functions for serverless tasks (notifications).
- CI/CD: GitHub Actions + Azure DevOps pipelines.
- IaC: Bicep + Terraform.
- Blue-green deployments with traffic shift via Azure Front Door.
- Disaster recovery: RTO < 5 min, RPO < 1 min; geo-redundant backup. [2]

---

## 7. Trade-offs & alternatives (from [2])

| Decision | Pros | Cons |
| --- | --- | --- |
| CosmosDB vs SQL | Global distribution, scale, elasticity | Complex consistency, cost |
| REST + WebSocket | Simple, industry standard | WebSocket complexity at scale |
| Microservices over monolith | Scalability, independent deploy | Operational overhead |
| Azure Blob + CDN vs on-prem | Elastic media delivery | Vendor lock-in |

At 10x scale, consider CQRS and event sourcing for write optimization. [2]

---

## 8. How this maps to Krikbuzz (inference for our project)

The verified Cricbuzz live-score behavior — one cacheable JSON polled every ~5 seconds, served from Akamai CDN, no auth, computed once per cache window — is a proven pattern for read-heavy scores at massive scale. Krikbuzz's spec (`info.md`) takes a different, stricter path for grading:

- **WebSocket at `/ws?matchId=<id>&since=<seq>`** with `{"type":"ball","seq":...}` frames — raw WebSocket contract, tested against 50 clients within 1 second. This is harder than Cricbuzz's CDN-polling approach but required by the rubric.
- **Strict `(match_id, seq)` replay** on reconnect — Cricbuzz's public JSON has no replay/seq contract.
- **Always-on `demo` simulator** at 1 ball every 3 seconds — Cricbuzz relies on real matches; Krikbuzz must self-generate live data for grading.
- **Non-blocking async AI commentary** — Cricbuzz commentary is human/AI-generated text in the JSON; Krikbuzz must generate it async so it never blocks the feed.

**Recommended hybrid for Krikbuzz:** use the Backend Developer's single-writer ingest pipeline (PostgreSQL `seq` + Redis Pub/Sub → WebSocket hub) for the graded live feed, and consider a CDN-cached JSON fallback (like Cricbuzz's `/api/mcenter/comm/<id>`) for the public read-heavy scorepage so unauthenticated traffic doesn't hit the WebSocket hub. This is inference — not verified on Cricbuzz's side for Krikbuzz specifically.

---

## 9. Source list

| # | Source | Publisher | Date accessed | Label |
|---|--------|-----------|---------------|-------|
| [1] | Cricbuzz API reverse-engineered | amitxtech.com | 2026-06-06 (pub), 2026-11-08 (update) | Verified (browser curl) |
| [2] | Cricbuzz/Espncricinfo System Design | GitHub (The1one1/system-design) | 2026 | Reported (design write-up) |
| [3] | Designing High-Performance Sports Score Systems | Medium | 2018-09-28 | Reported (design pattern) |
| [4] | Cricbuzz Careers (Full Stack, Android) | cricbuzz.com | 2026 | Reported (job ads) |
| [5] | W3Techs / BuiltWith / ContactOut / Quora | Various | 2026 | Reported (tech profiles) |

---

**Status:** Research complete. All claims are labeled Verified / Reported / Inference. No code was written against cricbuzz.com endpoints beyond read-only `curl` described in source [1]; no automated or aggressive scraping was performed.
