import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createAiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword, signToken } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import { AppError } from "../src/domain/types.js";
import { attachWsHub, type WsHubLimits } from "../src/realtime/wsHub.js";
import { createAuthRouter } from "../src/routes/auth.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";
import type { RateLimiter, RealtimeBus } from "../src/store/types.js";

function openWs(url: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  closePromise: Promise<{ code: number; reason: string }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    ws.on("message", (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON frames in test helper
      }
    });
    const closePromise = new Promise<{ code: number; reason: string }>((resClose) => {
      ws.once("close", (code, reason) => {
        resClose({ code, reason: reason.toString() });
      });
    });

    ws.once("open", () => resolve({ ws, messages, closePromise }));
    ws.once("error", (err) => reject(err));
  });
}

function expectUpgradeRejected(url: string): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let settled = false;

    ws.once("unexpected-response", (_req, res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      res.on("end", () => {
        settled = true;
        resolve({ statusCode: res.statusCode ?? 0, body });
      });
    });

    ws.once("open", () => {
      ws.close();
      if (!settled) {
        settled = true;
        reject(new Error("Expected WebSocket upgrade to be rejected, but it opened."));
      }
    });

    ws.once("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

describe("Backend security P1 controls", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function setupHttpAndWs(options?: {
    rateLimiter?: RateLimiter;
    wsLimits?: WsHubLimits;
    bus?: RealtimeBus;
  }) {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
      DEMO_SIMULATOR_ENABLED: "false",
      AI_PROVIDER: "none"
    });
    const store = new MemoryStore();
    const bus = options?.bus ?? new InMemoryRealtimeBus();
    const rateLimiter = options?.rateLimiter ?? new InMemoryRateLimiter();
    const aiProvider = createAiProvider(config);

    await store.ensureSeedData({
      email: "admin@krikbuzz.local",
      passwordHash: await hashPassword("test-fixture-admin-pw"),
      name: "Match Admin"
    });

    const app = createApp({ config, store, bus, rateLimiter, aiProvider });
    const server = http.createServer(app);
    const wsHub = attachWsHub({ server, store, bus, limits: options?.wsLimits });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    const baseWs = `ws://127.0.0.1:${port}`;

    cleanups.push(async () => {
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all([rateLimiter.close(), bus.close(), store.close()]);
    });

    return { app, config, store, bus, server, wsHub, baseWs };
  }

  it("rate limits /api/auth/signup per IP before running scrypt or creating users", async () => {
    const { app, store } = await setupHttpAndWs();

    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post("/api/auth/signup")
        .send({
          email: `fan-${i}@example.com`,
          password: "password123",
          name: `Fan ${i}`
        });
      expect(res.status).toBe(201);
    }

    const blocked = await request(app)
      .post("/api/auth/signup")
      .send({
        email: "fan-blocked@example.com",
        password: "password123",
        name: "Blocked Fan"
      });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(await store.findUserByEmail("fan-blocked@example.com")).toBeNull();
  });

  it("rate limits /api/auth/login per IP and ignores spoofed X-Forwarded-For headers", async () => {
    const { app } = await setupHttpAndWs();

    for (let i = 0; i < 10; i += 1) {
      const bad = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `203.0.113.${i + 1}`)
        .send({
          email: "admin@krikbuzz.local",
          password: "wrong-password"
        });
      expect(bad.status).toBe(401);
    }

    // Even valid credentials and a new spoofed header from the same socket IP are throttled
    const throttled = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.99")
      .send({
        email: "admin@krikbuzz.local",
        password: "test-fixture-admin-pw"
      });
    expect(throttled.status).toBe(429);
    expect(throttled.body.error.code).toBe("RATE_LIMITED");
    expect(Number(throttled.headers["retry-after"])).toBeGreaterThanOrEqual(1);
  });

  it("protects /api/auth/me independently and falls back safely if external rateLimiter fails", async () => {
    const failingLimiter: RateLimiter = {
      async consume() {
        throw new Error("Redis unavailable");
      },
      async close() {}
    };

    const { app } = await setupHttpAndWs({ rateLimiter: failingLimiter });

    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email: "fallback@example.com", password: "password123", name: "Fallback" });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;

    // Fallback limiter still caps login attempts at 10/window despite Redis error
    for (let i = 0; i < 10; i += 1) {
      const bad = await request(app)
        .post("/api/auth/login")
        .send({ email: "fallback@example.com", password: "wrong" });
      expect(bad.status).toBe(401);
    }
    const loginBlocked = await request(app)
      .post("/api/auth/login")
      .send({ email: "fallback@example.com", password: "password123" });
    expect(loginBlocked.status).toBe(429);

    // /auth/me has its own 60/min quota and stays usable while login is throttled
    const meOk = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(meOk.status).toBe(200);
  });

  it("revalidates the admin role against the store so stale tokens cannot escalate", async () => {
    const { app, config } = await setupHttpAndWs();

    const signup = await request(app)
      .post("/api/auth/signup")
      .send({ email: "fan-role@example.com", password: "password123", name: "Fan Role" });
    expect(signup.status).toBe(201);
    const fan = signup.body.user as { id: string; email: string; name: string };

    // Token signed while the account was admin, or forged claims, must not
    // outlive a role change: the store is the source of truth.
    const staleAdminToken = signToken(
      { id: fan.id, email: fan.email, name: fan.name, role: "admin" },
      config
    );
    const demoted = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${staleAdminToken}`)
      .send({ runsBatter: 1 });
    expect(demoted.status).toBe(403);
    expect(demoted.body.error.code).toBe("FORBIDDEN");

    const ghostToken = signToken(
      { id: "ghost-user-id", email: "ghost@example.com", name: "Ghost", role: "admin" },
      config
    );
    const deleted = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${ghostToken}`)
      .send({ runsBatter: 1 });
    expect(deleted.status).toBe(401);

    // A genuine admin token still passes the store check.
    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(adminLogin.status).toBe(200);
    const adminSim = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminLogin.body.token}`)
      .send({ runsBatter: 2 });
    expect(adminSim.status).toBe(201);
  });

  it("enforces standalone auth router limits when mounted without an external rateLimiter", async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
      DEMO_SIMULATOR_ENABLED: "false",
      AI_PROVIDER: "none"
    });
    const store = new MemoryStore();
    const standalone = express();
    standalone.use(express.json());
    standalone.use(
      "/api",
      createAuthRouter({
        store,
        config,
        rateLimitOptions: { meLimit: 2, windowSeconds: 60 }
      })
    );
    standalone.use(
      (
        err: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction
      ) => {
        if (err instanceof AppError) {
          if (err.retryAfterSeconds !== undefined) {
            res.setHeader("Retry-After", String(err.retryAfterSeconds));
          }
          res.status(err.status).json({ error: { code: err.code, message: err.message } });
          return;
        }
        res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Unexpected" } });
      }
    );

    const signup = await request(standalone)
      .post("/api/auth/signup")
      .send({ email: "standalone@example.com", password: "password123", name: "Standalone" });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;

    expect(
      (await request(standalone).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (await request(standalone).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status
    ).toBe(200);
    const thirdMe = await request(standalone)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(thirdMe.status).toBe(429);
    expect(thirdMe.body.error.code).toBe("RATE_LIMITED");
  });

  it("closes WebSocket connections exceeding default 4096-byte maxPayload without crashing", async () => {
    const { baseWs, wsHub, bus } = await setupHttpAndWs();
    const attacker = await openWs(`${baseWs}/ws?matchId=demo`);
    const bystander = await openWs(`${baseWs}/ws?matchId=demo`);
    const bystanderMessages: Array<Record<string, unknown>> = [];
    bystander.ws.on("message", (raw) => {
      bystanderMessages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    cleanups.push(async () => {
      bystander.ws.close();
    });

    // Attach error listener on client side in case ws closes mid-send
    attacker.ws.on("error", () => {});
    attacker.ws.send("x".repeat(5_000));

    const closed = await attacker.closePromise;
    expect(closed.code).toBe(1009);
    expect(bystander.ws.readyState).toBe(WebSocket.OPEN);

    for (let i = 0; i < 20 && wsHub.getClientCount() > 1; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(wsHub.getClientCount()).toBe(1);

    await bus.publish("demo", {
      type: "error",
      code: "INTERNAL_ERROR",
      message: "bystander-alive-check"
    });
    for (let i = 0; i < 20 && bystanderMessages.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(bystanderMessages.some((m) => m.message === "bystander-alive-check")).toBe(true);
  });

  it("closes WebSocket clients flooding unexpected client messages", async () => {
    const { baseWs } = await setupHttpAndWs({
      wsLimits: { maxClientMessages: 2 }
    });
    const client = await openWs(`${baseWs}/ws?matchId=demo`);
    client.ws.on("error", () => {});

    client.ws.send("ping1");
    client.ws.send("ping2");
    client.ws.send("ping3");

    const closed = await client.closePromise;
    expect(closed.code).toBe(1008);
  });

  it("enforces per-IP WebSocket connection limit and frees slots on close", async () => {
    const { baseWs } = await setupHttpAndWs({
      wsLimits: { maxConnectionsPerIp: 2, maxConnections: 10 }
    });

    const c1 = await openWs(`${baseWs}/ws?matchId=demo`);
    const c2 = await openWs(`${baseWs}/ws?matchId=demo`);

    const rejected = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`);
    expect(rejected.statusCode).toBe(429);
    expect(JSON.parse(rejected.body).error.code).toBe("RATE_LIMITED");

    c1.ws.close();
    await c1.closePromise;

    const c3 = await openWs(`${baseWs}/ws?matchId=demo`);
    expect(c3.ws.readyState).toBe(WebSocket.OPEN);

    c2.ws.close();
    c3.ws.close();
  });

  it("enforces total WebSocket connection limit and rejects long matchId", async () => {
    const { baseWs } = await setupHttpAndWs({
      wsLimits: { maxConnections: 2, maxConnectionsPerIp: 10 }
    });

    const badMatch = await openWs(`${baseWs}/ws?matchId=${"a".repeat(65)}`);
    const badClosed = await badMatch.closePromise;
    expect(badClosed.code).toBe(1008);

    // Slot from rejected invalid matchId was freed, so 2 valid connections still fit
    const c1 = await openWs(`${baseWs}/ws?matchId=demo`);
    const c2 = await openWs(`${baseWs}/ws?matchId=demo`);

    const rejected = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`);
    expect(rejected.statusCode).toBe(503);
    expect(JSON.parse(rejected.body).error.code).toBe("SERVICE_UNAVAILABLE");

    c1.ws.close();
    c2.ws.close();
  });

  it("skips waitUntilSubscribed on fast path when bus isSubscribed() is already true", async () => {
    const inner = new InMemoryRealtimeBus();
    let waitCalls = 0;
    const readyBus = {
      publish: inner.publish.bind(inner),
      subscribe: inner.subscribe.bind(inner),
      close: inner.close.bind(inner),
      isSubscribed: () => true,
      waitUntilSubscribed: async () => {
        waitCalls += 1;
      }
    };

    const { baseWs } = await setupHttpAndWs({ bus: readyBus });
    const c1 = await openWs(`${baseWs}/ws?matchId=demo`);
    expect(c1.ws.readyState).toBe(WebSocket.OPEN);
    expect(waitCalls).toBe(0);
    c1.ws.close();
  });

  it("awaits waitUntilSubscribed before handleUpgrade while enforcing per-IP slot limits and releasing on 503", async () => {
    const inner = new InMemoryRealtimeBus();
    let subscribed = false;
    let rejectNext = false;
    let resolvePending!: () => void;
    let rejectPending!: (err: Error) => void;
    let pendingPromise: Promise<void> | null = null;

    const armPending = () => {
      pendingPromise = new Promise<void>((res, rej) => {
        resolvePending = res;
        rejectPending = rej;
      });
    };
    armPending();

    const gatedBus = {
      publish: inner.publish.bind(inner),
      subscribe: inner.subscribe.bind(inner),
      close: inner.close.bind(inner),
      isSubscribed: () => subscribed,
      waitUntilSubscribed: async () => {
        if (rejectNext) {
          throw new Error("Redis PSUBSCRIBE timeout");
        }
        await pendingPromise;
      }
    };

    const { baseWs } = await setupHttpAndWs({
      bus: gatedBus,
      wsLimits: { maxConnectionsPerIp: 1, maxConnections: 5 }
    });

    // Connection 1 reserves the single IP slot while awaiting Redis readiness
    let openedBeforeReady = false;
    const c1Promise = openWs(`${baseWs}/ws?matchId=demo`).then((opened) => {
      openedBeforeReady = true;
      return opened;
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(openedBeforeReady).toBe(false);

    // Second connection from same IP is rejected immediately with 429 because slot 1 is reserved
    const overLimit = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`);
    expect(overLimit.statusCode).toBe(429);

    // Fail readiness on connection 1 -> client receives 503 and slot is released
    rejectPending(new Error("Redis unavailable"));
    await expect(c1Promise).rejects.toThrow();

    // Subsequent readiness failure via immediate reject returns 503 and frees slot too
    rejectNext = true;
    const rejected503 = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`);
    expect(rejected503.statusCode).toBe(503);
    expect(JSON.parse(rejected503.body).error.code).toBe("SERVICE_UNAVAILABLE");

    // Once readiness resolves, a new connection succeeds cleanly
    rejectNext = false;
    armPending();
    const c2Promise = openWs(`${baseWs}/ws?matchId=demo`);
    await new Promise((r) => setTimeout(r, 20));
    subscribed = true;
    resolvePending();

    const c2 = await c2Promise;
    expect(c2.ws.readyState).toBe(WebSocket.OPEN);
    c2.ws.close();
  });

  it("awaits waitUntilSubscribed in connection if bus becomes unsubscribed between onUpgrade and getMatch", async () => {
    const inner = new InMemoryRealtimeBus();
    let isSubscribedCallCount = 0;
    let waitCallsInConnection = 0;
    let releaseReadiness!: () => void;
    const readinessGate = new Promise<void>((res) => {
      releaseReadiness = res;
    });

    const flappingBus = {
      publish: inner.publish.bind(inner),
      subscribe: inner.subscribe.bind(inner),
      close: inner.close.bind(inner),
      isSubscribed: () => {
        isSubscribedCallCount += 1;
        // 1st call in onUpgrade -> true (fast path); 2nd call in connection -> false (epoch dropped)
        return isSubscribedCallCount === 1;
      },
      waitUntilSubscribed: async () => {
        waitCallsInConnection += 1;
        await readinessGate;
      }
    };

    const { baseWs, store } = await setupHttpAndWs({ bus: flappingBus });
    let getMatchCalls = 0;
    const origGetMatch = store.getMatch.bind(store);
    store.getMatch = async (matchId: string) => {
      getMatchCalls += 1;
      return origGetMatch(matchId);
    };

    const c1 = await openWs(`${baseWs}/ws?matchId=demo&since=0`);
    await new Promise((r) => setTimeout(r, 25));
    expect(waitCallsInConnection).toBe(1);
    expect(getMatchCalls).toBe(0);

    const replayDone = new Promise<void>((res) => {
      c1.ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === "replay_complete") res();
      });
    });

    releaseReadiness();
    await replayDone;
    expect(getMatchCalls).toBe(1);
    c1.ws.close();
  });

  it("holds 101 open until live-only store.getMatch completes, preserves buffered balls, and cleans up aborted upgrades", async () => {
    const inner = new InMemoryRealtimeBus();
    let activeHandlers = 0;
    const trackedBus: RealtimeBus = {
      publish: inner.publish.bind(inner),
      subscribe(matchId, handler) {
        activeHandlers += 1;
        const unsub = inner.subscribe(matchId, handler);
        let called = false;
        return () => {
          if (called) return;
          called = true;
          activeHandlers -= 1;
          unsub();
        };
      },
      close: inner.close.bind(inner)
    };

    const { baseWs, store } = await setupHttpAndWs({
      bus: trackedBus,
      wsLimits: { maxConnectionsPerIp: 1, maxConnections: 5 }
    });

    let releaseMatch!: () => void;
    let matchGate = new Promise<void>((res) => {
      releaseMatch = res;
    });
    const origGetMatch = store.getMatch.bind(store);
    store.getMatch = async (matchId: string) => {
      await matchGate;
      return origGetMatch(matchId);
    };

    // 1. Live-only client (no ?since) must NOT receive ws.open before store.getMatch finishes
    let openedEarly = false;
    const c1Promise = openWs(`${baseWs}/ws?matchId=demo`).then((opened) => {
      openedEarly = true;
      return opened;
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(openedEarly).toBe(false);
    expect(activeHandlers).toBe(1);

    // Ball published after bus.subscribe while upgrade completes (lastSeq still 0 in store)
    await trackedBus.publish("demo", {
      type: "ball",
      seq: 1,
      matchId: "demo",
      cycle: 1,
      innings: 1,
      over: 1,
      deliveryIndex: 1,
      ballInOver: 1,
      overDisplay: "0.1",
      runsBatter: 4,
      runsExtras: 0,
      runsTotal: 4,
      extrasType: "none",
      isLegal: true,
      isWicket: false,
      dismissalType: "none",
      batter: "V. Kohli",
      nonStriker: "R. Sharma",
      bowler: "M. Starc",
      outBatter: null,
      commentary: null,
      scoreSnapshot: { runs: 4, wickets: 0, overs: "0.1", runRate: 24 },
      createdAt: new Date().toISOString()
    });

    releaseMatch();
    const c1 = await c1Promise;
    for (
      let i = 0;
      i < 40 && !c1.messages.some((m) => m.type === "ball" && m.seq === 1);
      i += 1
    ) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(c1.messages.some((m) => m.type === "ball" && m.seq === 1)).toBe(true);

    c1.ws.close();
    await c1.closePromise;
    for (let i = 0; i < 20 && activeHandlers > 0; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(activeHandlers).toBe(0);

    // 2. Client aborting during slow store.getMatch leaks neither subscription nor IP slot
    matchGate = new Promise<void>((res) => {
      releaseMatch = res;
    });
    const aborted = new WebSocket(`${baseWs}/ws?matchId=demo`);
    aborted.on("error", () => {});
    await new Promise((r) => setTimeout(r, 25));
    expect(activeHandlers).toBe(1);
    aborted.terminate();

    for (let i = 0; i < 30 && activeHandlers > 0; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(activeHandlers).toBe(0);
    releaseMatch();

    // IP slot was released so a fresh connection succeeds
    const c2 = await openWs(`${baseWs}/ws?matchId=demo`);
    expect(c2.ws.readyState).toBe(WebSocket.OPEN);
    c2.ws.close();
    await c2.closePromise;

    // 3. Unknown matchId without ?since still returns NOT_FOUND (1008) and cleans up
    const missing = await openWs(`${baseWs}/ws?matchId=no-such-match`);
    const missingClosed = await missing.closePromise;
    expect(missingClosed.code).toBe(1008);
    expect(missing.messages.some((m) => m.code === "NOT_FOUND")).toBe(true);
    expect(activeHandlers).toBe(0);
  });
});
