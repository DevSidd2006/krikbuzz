import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createAiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { AppError } from "../src/domain/types.js";
import { createSportScoreClient } from "../src/providers/sportscore.js";
import { createRealMatchesRouter } from "../src/routes/realMatches.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";
import type { RateLimiter } from "../src/store/types.js";
import {
  SPORTSCORE_DETAIL_FIXTURE,
  SPORTSCORE_LIST_FIXTURE
} from "./fixtures/sportscore.js";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });
}

function makeTestApp(params: {
  sportScoreClient: ReturnType<typeof createSportScoreClient>;
  store?: MemoryStore;
  rateLimiter?: RateLimiter;
}) {
  const config = loadConfig({
    NODE_ENV: "test",
    STORAGE_DRIVER: "memory",
    JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
    DEMO_SIMULATOR_ENABLED: "false",
    AI_PROVIDER: "none"
  });
  return createApp({
    config,
    store: params.store ?? new MemoryStore(),
    bus: new InMemoryRealtimeBus(),
    rateLimiter: params.rateLimiter ?? new InMemoryRateLimiter(),
    aiProvider: createAiProvider(config),
    sportScoreClient: params.sportScoreClient
  });
}

describe("SportScore request budget and cooldown protections", () => {
  it("enforces rolling 24h upstream budget, serves stale when cached, and recovers after 24h", async () => {
    let clock = Date.UTC(2026, 11, 25, 8, 0, 0);
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/widget/matches/") {
        return jsonResponse(SPORTSCORE_LIST_FIXTURE);
      }
      return jsonResponse(SPORTSCORE_DETAIL_FIXTURE);
    });

    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60_000,
      maxDetailCache: 10,
      maxRequestsPerDay: 2,
      fetchImpl,
      now: () => clock
    });

    // 1st upstream call: list
    await client.listMatches();
    // 2nd upstream call: detail
    await client.getMatchDetail("peshawar-panthers-vs-islamabad-leopards");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(client.getStatus().requestsUsed24h).toBe(2);

    // Budget exhausted: uncached detail throws 503 with Retry-After without hitting upstream
    await expect(client.getMatchDetail("another-match")).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      retryAfterSeconds: expect.any(Number)
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    // Expired list cache still serves stale safely when budget is exhausted
    clock += 61_000;
    const staleList = await client.listMatches();
    expect(staleList.stale).toBe(true);
    expect(staleList.cache.status).toBe("stale");
    expect(staleList.warning).toContain("rate-limited");
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    // After 24h window rolls over, budget recovers
    clock += 24 * 3_600_000;
    const fresh = await client.listMatches();
    expect(fresh.stale).toBe(false);
    expect(fresh.cache.status).toBe("miss");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("honors upstream HTTP 429 Retry-After cooldown and recovers once expired", async () => {
    let clock = Date.UTC(2026, 11, 25, 8, 0, 0);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: "rate limited" }, 429, { "Retry-After": "45" })
      )
      .mockResolvedValueOnce(jsonResponse(SPORTSCORE_LIST_FIXTURE));

    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60_000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => clock
    });

    await expect(client.listMatches()).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      retryAfterSeconds: 45
    });
    expect(client.getStatus().cooldownActive).toBe(true);
    expect(client.getStatus().retryAfterSeconds).toBe(45);

    // During cooldown, upstream is NOT called again
    clock += 10_000;
    await expect(client.listMatches()).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      retryAfterSeconds: 35
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // After cooldown expires, upstream call succeeds and clears cooldown
    clock += 36_000;
    const ok = await client.listMatches();
    expect(ok.count).toBe(4);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(client.getStatus().cooldownActive).toBe(false);
  });

  it("opens short cooldown after 3 consecutive upstream 5xx failures", async () => {
    let clock = Date.UTC(2026, 11, 25, 8, 0, 0);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("upstream error", { status: 502 }));

    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60_000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => clock
    });

    await expect(client.listMatches()).rejects.toMatchObject({ status: 503 });
    await expect(client.listMatches()).rejects.toMatchObject({ status: 503 });
    expect(client.getStatus().cooldownActive).toBe(false);

    await expect(client.listMatches()).rejects.toMatchObject({ status: 503 });
    expect(client.getStatus().cooldownActive).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    // 4th call blocked by cooldown without hitting upstream
    await expect(client.listMatches()).rejects.toMatchObject({
      status: 503,
      retryAfterSeconds: 15
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe("Real-matches route rate limiting and /api/ready", () => {
  it("rate limits real-matches requests per IP and fails open safely on limiter errors", async () => {
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60_000,
      maxDetailCache: 10,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(SPORTSCORE_LIST_FIXTURE))
    });

    const app = express();
    app.use(
      "/api",
      createRealMatchesRouter({
        sportScoreClient: client,
        rateLimiter: new InMemoryRateLimiter(),
        rateLimitPerMinute: 2
      })
    );
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof AppError) {
        if (err.retryAfterSeconds !== undefined) {
          res.setHeader("Retry-After", String(err.retryAfterSeconds));
        }
        res.status(err.status).json({ error: { code: err.code, message: err.message } });
        return;
      }
      res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "error" } });
    });

    expect((await request(app).get("/api/real-matches")).status).toBe(200);
    expect((await request(app).get("/api/real-matches")).status).toBe(200);
    const limited = await request(app).get("/api/real-matches");
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    expect(limited.headers["retry-after"]).toBeTruthy();

    // Failing external rate limiter degrades open without crashing cached feed
    const failingLimiter: RateLimiter = {
      consume: async () => {
        throw new Error("Redis connection lost");
      },
      close: async () => {}
    };
    const resilientApp = makeTestApp({
      sportScoreClient: client,
      rateLimiter: failingLimiter
    });
    const resilientRes = await request(resilientApp).get("/api/real-matches");
    expect(resilientRes.status).toBe(200);
  });

  it("reports database and SportScore readiness on GET /api/ready without leaking secrets", async () => {
    const store = new MemoryStore();
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60_000,
      maxDetailCache: 25,
      maxRequestsPerDay: 8000,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse({ error: "limited" }, 429, { "Retry-After": "30" }))
    });
    await expect(client.listMatches()).rejects.toMatchObject({ status: 503 });

    const app = makeTestApp({ sportScoreClient: client, store });
    const readyRes = await request(app).get("/api/ready");
    expect(readyRes.status).toBe(200);
    expect(readyRes.headers["cache-control"]).toBe("no-store");
    expect(readyRes.body).toEqual({
      status: "ready",
      checks: {
        database: "ok",
        sportscore: {
          enabled: true,
          requestsUsed24h: 1,
          requestBudget24h: 8000,
          cooldownActive: true,
          retryAfterSeconds: 30,
          listCached: false,
          detailCacheSize: 0,
          maxDetailCache: 25
        }
      }
    });

    // Database outage returns 503 not_ready
    const failingStore = new MemoryStore();
    vi.spyOn(failingStore, "healthCheck").mockResolvedValue(false);
    const downApp = makeTestApp({ sportScoreClient: client, store: failingStore });
    const downRes = await request(downApp).get("/api/ready");
    expect(downRes.status).toBe(503);
    expect(downRes.body.status).toBe("not_ready");
    expect(downRes.body.checks.database).toBe("error");
  });
});
