import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createAiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  createSportScoreClient,
  normalizeSportScoreStatus,
  sanitizeSportScoreStatusText,
  SPORTSCORE_ATTRIBUTION,
  SPORTSCORE_CAPABILITIES
} from "../src/providers/sportscore.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";
import {
  SPORTSCORE_DETAIL_FIXTURE,
  SPORTSCORE_LIST_FIXTURE
} from "./fixtures/sportscore.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function makeTestApp(sportScoreClient: ReturnType<typeof createSportScoreClient>) {
  const config = loadConfig({
    NODE_ENV: "test",
    STORAGE_DRIVER: "memory",
    JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
    DEMO_SIMULATOR_ENABLED: "false",
    AI_PROVIDER: "none"
  });
  return createApp({
    config,
    store: new MemoryStore(),
    bus: new InMemoryRealtimeBus(),
    rateLimiter: new InMemoryRateLimiter(),
    aiProvider: createAiProvider(config),
    sportScoreClient
  });
}

describe("SportScore status normalization", () => {
  it("maps upstream statuses truthfully", () => {
    expect(normalizeSportScoreStatus("live", "1st innings (home)")).toBe("live");
    expect(normalizeSportScoreStatus("upcoming", "Not started")).toBe("upcoming");
    expect(normalizeSportScoreStatus("upcoming", "Postponed")).toBe("postponed");
    expect(normalizeSportScoreStatus("finished", "Ended")).toBe("completed");
    expect(normalizeSportScoreStatus("upcoming", "Match abandoned")).toBe("cancelled");
    expect(normalizeSportScoreStatus("weird", "")).toBe("unknown");
  });
});

describe("SportScore client", () => {
  it("normalizes list fixtures, drops invalid URLs, strips logo URLs, and includes metadata", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(SPORTSCORE_LIST_FIXTURE));
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => 1_700_000_000_000
    });

    const result = await client.listMatches();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://sportscore.com/api/widget/matches/?sport=cricket&limit=50"
    );
    expect(result.source).toBe("sportscore");
    expect(result.readOnly).toBe(true);
    expect(result.attribution).toEqual(SPORTSCORE_ATTRIBUTION);
    expect(result.capabilities).toEqual(SPORTSCORE_CAPABILITIES);
    expect(result.providerUpdatedAt).toBe("2026-12-25T07:54:38.335684+00:00");
    expect(result.stale).toBe(false);
    expect(result.cache).toEqual({ status: "miss", ttlSeconds: 60, ageSeconds: 0 });
    expect(result.warning).toBeNull();
    // Evil URL row dropped -> 4 valid matches remain
    expect(result.count).toBe(4);
    expect(result.matches.map((m) => m.id)).toEqual([
      "sportscore:citizens-bank-vs-walton",
      "sportscore:peshawar-panthers-vs-islamabad-leopards",
      "sportscore:australia-vs-new-zealand",
      "sportscore:india-vs-england"
    ]);
    expect(result.matches.map((m) => m.status)).toEqual([
      "postponed",
      "live",
      "upcoming",
      "completed"
    ]);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("img.thesports.com");
    expect(serialized).not.toContain("evil.example");
    expect(serialized).not.toContain("odds");
  });

  it("caches list responses for 60s and filters locally without extra upstream calls", async () => {
    let clock = 1_700_000_000_000;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
      jsonResponse(SPORTSCORE_LIST_FIXTURE)
    );
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => clock
    });

    await client.listMatches();
    clock += 15_000;
    const liveOnly = await client.listMatches({ status: "live", limit: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(liveOnly.cache).toEqual({ status: "hit", ttlSeconds: 60, ageSeconds: 15 });
    expect(liveOnly.count).toBe(1);
    expect(liveOnly.matches[0]?.slug).toBe("peshawar-panthers-vs-islamabad-leopards");

    // Advance past 60s TTL -> refreshes
    clock += 50_000;
    const refreshed = await client.listMatches();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(refreshed.cache.status).toBe("miss");
    expect(refreshed.stale).toBe(false);
  });

  it("returns stale cached data on upstream failure and throws 503 when cache is cold", async () => {
    let clock = 1_700_000_000_000;
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(SPORTSCORE_LIST_FIXTURE))
      .mockResolvedValueOnce(new Response("boom", { status: 502 }));

    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => clock
    });

    await client.listMatches();
    clock += 61_000;
    const stale = await client.listMatches();
    expect(stale.stale).toBe(true);
    expect(stale.cache.status).toBe("stale");
    expect(stale.warning).toContain("cached");
    expect(stale.count).toBe(4);

    const coldClient = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error("ECONNRESET")),
      now: () => clock
    });
    await expect(coldClient.listMatches()).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE"
    });
  });

  it("strips odds and tracker from match detail and keeps unavailable fields explicitly null", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(SPORTSCORE_DETAIL_FIXTURE));
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl,
      now: () => 1_700_000_000_000
    });

    const detail = await client.getMatchDetail("sportscore:peshawar-panthers-vs-islamabad-leopards");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://sportscore.com/api/widget/match/?sport=cricket&slug=peshawar-panthers-vs-islamabad-leopards"
    );
    expect(detail.match.id).toBe("sportscore:peshawar-panthers-vs-islamabad-leopards");
    expect(detail.match.providerMatchId).toBe("965mkzc0dvd1m1g");
    expect(detail.match.innings).toEqual({
      home: { runs: 156, wickets: 4, overs: "18" },
      away: { runs: 0, wickets: 0, overs: null }
    });
    expect(detail.match.ballByBall).toBeNull();
    expect(detail.match.playingXI).toBeNull();
    expect(detail.match.scorecard).toBeNull();
    expect(detail.match.commentary).toBeNull();

    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain("odds");
    expect(serialized).not.toContain("BET365");
    expect(serialized).not.toContain("tracker");
    expect(serialized).not.toContain("47q3ktv6gh1u8mx");
  });

  it("bounds detail cache size by evicting oldest entries", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      const slug = url.searchParams.get("slug") ?? "match";
      return jsonResponse({
        ...SPORTSCORE_DETAIL_FIXTURE,
        match: {
          ...SPORTSCORE_DETAIL_FIXTURE.match,
          url: `/cricket/match/${slug}/`
        }
      });
    });

    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 2,
      fetchImpl,
      now: () => 1_700_000_000_000
    });

    await client.getMatchDetail("match-one");
    await client.getMatchDetail("match-two");
    await client.getMatchDetail("match-three"); // evicts match-one
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    const hitTwo = await client.getMatchDetail("match-two");
    expect(hitTwo.cache.status).toBe("hit");
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    const missOne = await client.getMatchDetail("match-one");
    expect(missOne.cache.status).toBe("miss");
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("maps upstream timeout to 503 and upstream 404 to 404 on cold detail cache", async () => {
    const timeoutFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    const timeoutClient = createSportScoreClient({
      enabled: true,
      timeoutMs: 20,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl: timeoutFetch
    });
    await expect(timeoutClient.getMatchDetail("slow-match")).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE"
    });

    const notFoundClient = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response("Not found", { status: 404 }))
    });
    await expect(notFoundClient.getMatchDetail("missing-match")).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
  });

  it("coalesces concurrent list requests into one upstream fetch", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
      () => new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
    );
    const client = createSportScoreClient({
      enabled: true,
      timeoutMs: 2000,
      cacheTtlMs: 60000,
      maxDetailCache: 10,
      fetchImpl
    });

    const p1 = client.listMatches();
    const p2 = client.listMatches();
    resolveFetch(jsonResponse(SPORTSCORE_LIST_FIXTURE));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(r1.count).toBe(4);
    expect(r2.count).toBe(4);
  });
});

describe("Real matches HTTP routes", () => {
  it("serves read-only list and detail endpoints with cache headers and rejects invalid IDs", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/widget/matches/") {
        return jsonResponse(SPORTSCORE_LIST_FIXTURE);
      }
      return jsonResponse(SPORTSCORE_DETAIL_FIXTURE);
    });
    const app = makeTestApp(
      createSportScoreClient({
        enabled: true,
        timeoutMs: 2000,
        cacheTtlMs: 60000,
        maxDetailCache: 10,
        fetchImpl
      })
    );

    const listRes = await request(app).get("/api/real-matches?status=live&limit=10");
    expect(listRes.status).toBe(200);
    expect(listRes.headers["cache-control"]).toContain("max-age=30");
    expect(listRes.body.source).toBe("sportscore");
    expect(listRes.body.readOnly).toBe(true);
    expect(listRes.body.count).toBe(1);

    const detailRes = await request(app).get(
      "/api/real-matches/sportscore:peshawar-panthers-vs-islamabad-leopards"
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.match.innings.home).toEqual({
      runs: 156,
      wickets: 4,
      overs: "18"
    });
    expect(JSON.stringify(detailRes.body)).not.toContain("odds");

    const ssrfAttempt = await request(app).get("/api/real-matches/https%3A%2F%2Fevil.example");
    expect(ssrfAttempt.status).toBe(400);
    expect(ssrfAttempt.body.error.code).toBe("VALIDATION_ERROR");

    const badLimit = await request(app).get("/api/real-matches?limit=500");
    expect(badLimit.status).toBe(400);

    const postAttempt = await request(app).post("/api/real-matches").send({});
    expect(postAttempt.status).toBe(404);
  });

  it("returns 409 IDENTITY_MISMATCH on slug collision with explicit startTime and allows matching timestamp", async () => {
    const oldDec17Detail = {
      sport: "cricket",
      match: {
        ...SPORTSCORE_DETAIL_FIXTURE.match,
        id: "318q68c3j8k8mo9",
        home: "Australia",
        away: "New Zealand",
        status: "finished",
        status_text: "Finished",
        time: "2026-12-17T00:30:00+00:00",
        url: "/cricket/match/australia-vs-new-zealand/",
        home_slug: "australia",
        away_slug: "new-zealand",
        cricket: undefined
      },
      updated: "2026-12-25T08:05:00+00:00"
    };

    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/widget/matches/") {
        return jsonResponse(SPORTSCORE_LIST_FIXTURE);
      }
      return jsonResponse(oldDec17Detail);
    });

    const app = makeTestApp(
      createSportScoreClient({
        enabled: true,
        timeoutMs: 2000,
        cacheTtlMs: 60000,
        maxDetailCache: 10,
        fetchImpl
      })
    );

    // Explicit Dec 26 startTime mismatches Dec 17 detail returned for same slug
    const mismatchRes = await request(app).get(
      "/api/real-matches/sportscore:australia-vs-new-zealand?startTime=2026-12-25T23:30:00%2B00:00"
    );
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.headers["cache-control"]).toBe("no-store");
    expect(mismatchRes.body.error.code).toBe("IDENTITY_MISMATCH");
    expect(mismatchRes.body.reason).toBe("slug_collision");
    expect(mismatchRes.body.source).toBe("sportscore");
    expect(mismatchRes.body.readOnly).toBe(true);
    expect(mismatchRes.body.attribution).toEqual(SPORTSCORE_ATTRIBUTION);
    expect(mismatchRes.body.requested).toEqual({
      slug: "australia-vs-new-zealand",
      startTime: "2026-12-25T23:30:00+00:00"
    });
    expect(JSON.stringify(mismatchRes.body)).not.toContain("318q68c3j8k8mo9");
    expect(JSON.stringify(mismatchRes.body)).not.toContain("Finished");

    // Matching startTime (in Z format) succeeds
    const okRes = await request(app).get(
      "/api/real-matches/sportscore:australia-vs-new-zealand?startTime=2026-12-17T00:30:00Z"
    );
    expect(okRes.status).toBe(200);
    expect(okRes.body.match.providerMatchId).toBe("318q68c3j8k8mo9");

    // Invalid startTime query param rejected with 400
    const badStart = await request(app).get(
      "/api/real-matches/sportscore:australia-vs-new-zealand?startTime=not-a-date"
    );
    expect(badStart.status).toBe(400);
    expect(badStart.body.error.code).toBe("VALIDATION_ERROR");

    // Populate listCache with Dec 26 Australia vs New Zealand, then omit startTime
    await request(app).get("/api/real-matches");
    const inferredMismatch = await request(app).get(
      "/api/real-matches/sportscore:australia-vs-new-zealand"
    );
    expect(inferredMismatch.status).toBe(409);
    expect(inferredMismatch.body.error.code).toBe("IDENTITY_MISMATCH");
    expect(inferredMismatch.body.reason).toBe("slug_collision");
  });

  it("returns 409 ambiguous_slug when cached list contains duplicate slugs and no startTime is given", async () => {
    const duplicateSlugList = {
      ...SPORTSCORE_LIST_FIXTURE,
      count: 2,
      matches: [
        SPORTSCORE_LIST_FIXTURE.matches[2],
        {
          ...SPORTSCORE_LIST_FIXTURE.matches[2],
          status: "finished",
          status_text: "Finished",
          time: "2026-12-17T00:30:00+00:00"
        }
      ]
    };

    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/widget/matches/") {
        return jsonResponse(duplicateSlugList);
      }
      return jsonResponse(SPORTSCORE_DETAIL_FIXTURE);
    });

    const app = makeTestApp(
      createSportScoreClient({
        enabled: true,
        timeoutMs: 2000,
        cacheTtlMs: 60000,
        maxDetailCache: 10,
        fetchImpl
      })
    );

    await request(app).get("/api/real-matches");
    const res = await request(app).get("/api/real-matches/sportscore:australia-vs-new-zealand");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("IDENTITY_MISMATCH");
    expect(res.body.reason).toBe("ambiguous_slug");
  });
});

describe("SportScore status text sanitization", () => {
  it("suppresses contradictory innings-side labels without inventing who bats", () => {
    // Peshawar Markhors 0/0 vs Fata Cheetahs 131/9 -> "1st innings (home)" is wrong
    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "1st innings (home)",
        homeScore: "0/0",
        awayScore: "131/9",
        homeInnings: { runs: 0, wickets: 0, overs: null },
        awayInnings: { runs: 131, wickets: 9, overs: "20" }
      })
    ).toEqual({ statusText: null, statusTextSuppressed: true });

    // Islamabad Leopards 167/5 vs Peshawar Panthers 0/0 -> "1st innings (away)" is wrong
    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "1st innings (away)",
        homeScore: "167/5",
        awayScore: "0/0"
      })
    ).toEqual({ statusText: null, statusTextSuppressed: true });

    // Consistent labels remain untouched
    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "1st innings (home)",
        homeScore: "156/4",
        awayScore: "0/0",
        homeInnings: { runs: 156, wickets: 4, overs: "18" },
        awayInnings: { runs: 0, wickets: 0, overs: null }
      })
    ).toEqual({ statusText: "1st innings (home)", statusTextSuppressed: false });

    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "2nd innings (away)",
        homeScore: "167/5",
        awayScore: "42/1"
      })
    ).toEqual({ statusText: "2nd innings (away)", statusTextSuppressed: false });

    // Both 0/0 is not a contradiction
    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "1st innings (home)",
        homeScore: "0/0",
        awayScore: "0/0"
      })
    ).toEqual({ statusText: "1st innings (home)", statusTextSuppressed: false });

    // Non-innings status text is preserved
    expect(
      sanitizeSportScoreStatusText({
        rawStatusText: "Postponed",
        homeScore: null,
        awayScore: null
      })
    ).toEqual({ statusText: "Postponed", statusTextSuppressed: false });
  });

  it("suppresses contradictory statusText end-to-end on real-match detail responses", async () => {
    const contradictoryDetail = {
      ...SPORTSCORE_DETAIL_FIXTURE,
      match: {
        ...SPORTSCORE_DETAIL_FIXTURE.match,
        home: "Peshawar Markhors",
        away: "Fata Cheetahs",
        home_score: "0/0",
        away_score: "131/9",
        status: "live",
        status_text: "1st innings (home)",
        url: "/cricket/match/fata-cheetahs-vs-peshawar-markhors/",
        cricket: {
          home: { runs: 0, wickets: 0 },
          away: { runs: 131, wickets: 9, overs: "20" }
        }
      }
    };

    const app = makeTestApp(
      createSportScoreClient({
        enabled: true,
        timeoutMs: 2000,
        cacheTtlMs: 60000,
        maxDetailCache: 10,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(contradictoryDetail))
      })
    );

    const res = await request(app).get(
      "/api/real-matches/sportscore:fata-cheetahs-vs-peshawar-markhors"
    );
    expect(res.status).toBe(200);
    expect(res.body.match.status).toBe("live");
    expect(res.body.match.statusText).toBeNull();
    expect(res.body.match.statusTextSuppressed).toBe(true);
  });
});
