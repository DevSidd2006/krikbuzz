import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import request, { type Response } from "supertest";
import { WebSocket } from "ws";
import { createAiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import { attachWsHub, type WsHubLimits } from "../src/realtime/wsHub.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";
import type { RateLimiter, RealtimeBus } from "../src/store/types.js";

function openWs(
  url: string,
  headers?: Record<string, string>
): Promise<{
  ws: WebSocket;
  closePromise: Promise<{ code: number; reason: string }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    const closePromise = new Promise<{ code: number; reason: string }>((resClose) => {
      ws.once("close", (code, reason) => {
        resClose({ code, reason: reason.toString() });
      });
    });
    ws.once("open", () => resolve({ ws, closePromise }));
    ws.once("error", (err) => reject(err));
  });
}

function expectUpgradeRejected(
  url: string,
  headers?: Record<string, string>
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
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

describe("TRUST_PROXY_HOPS configuration", () => {
  it("defaults to 0 (direct connection, no forwarded-header trust)", () => {
    const config = loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "memory" });
    expect(config.trustProxyHops).toBe(0);
  });

  it("parses an exact integer hop count", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      TRUST_PROXY_HOPS: "2"
    });
    expect(config.trustProxyHops).toBe(2);
  });

  it.each(["-1", "1.5", "abc", "11"])("rejects invalid hop count %s", (value) => {
    expect(() =>
      loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "memory", TRUST_PROXY_HOPS: value })
    ).toThrow();
  });
});

describe("trusted proxy client IP rate limits", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function setup(options?: {
    trustProxyHops?: string;
    wsLimits?: WsHubLimits;
    rateLimiter?: RateLimiter;
    bus?: RealtimeBus;
  }) {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
      DEMO_SIMULATOR_ENABLED: "false",
      AI_PROVIDER: "none",
      ...(options?.trustProxyHops !== undefined
        ? { TRUST_PROXY_HOPS: options.trustProxyHops }
        : {})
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
    const wsHub = attachWsHub({
      server,
      store,
      bus,
      limits: options?.wsLimits,
      trustedProxyHops: config.trustProxyHops
    });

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

    return { app, store, bus, server, wsHub, baseWs };
  }

  async function loginAttempts(
    app: ReturnType<typeof createApp>,
    xff: string | null,
    count: number
  ): Promise<Response[]> {
    const responses: Response[] = [];
    for (let i = 0; i < count; i += 1) {
      let req = request(app)
        .post("/api/auth/login")
        .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
      if (xff !== null) {
        req = req.set("X-Forwarded-For", xff);
      }
      responses.push(await req);
    }
    return responses;
  }

  it("ignores spoofed X-Forwarded-For by default (hops=0)", async () => {
    const { app } = await setup();

    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `203.0.113.${i + 1}`)
        .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
      expect(res.status).toBe(401);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.200")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
  });

  it("with hops=1 uses the rightmost X-Forwarded-For entry as the client IP", async () => {
    const { app } = await setup({ trustProxyHops: "1" });

    const first = await loginAttempts(app, "1.1.1.1, 198.51.100.10", 10);
    expect(first.every((res) => res.status === 401)).toBe(true);

    // Same rightmost entry (real client behind one proxy) is throttled even
    // when the client-controlled leftmost entries differ.
    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "9.9.9.9, 198.51.100.10")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(blocked.status).toBe(429);

    // A different real client IP gets its own bucket.
    const other = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "7.7.7.7, 198.51.100.20")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(other.status).toBe(401);
  });

  it("with hops=2 trusts exactly two proxy hops and ignores deeper entries", async () => {
    const { app } = await setup({ trustProxyHops: "2" });

    // Chain client -> proxy1 -> proxy2 -> app: client IP is the leftmost
    // entry, two positions away from the socket peer.
    const first = await loginAttempts(app, "198.51.100.30, 10.0.0.1", 10);
    expect(first.every((res) => res.status === 401)).toBe(true);

    // Same client, different middle proxy: still the same rate-limit bucket.
    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.30, 10.0.0.2")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(blocked.status).toBe(429);

    // A different client two hops out gets its own bucket.
    const other = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.31, 10.0.0.1")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(other.status).toBe(401);
  });

  it("falls back to the socket IP when no forwarding headers are present", async () => {
    const { app } = await setup({ trustProxyHops: "1" });

    const first = await loginAttempts(app, null, 10);
    expect(first.every((res) => res.status === 401)).toBe(true);

    const blocked = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "wrong-password" });
    expect(blocked.status).toBe(429);
  });

  it("applies the same hop count to the per-IP WebSocket connection limit", async () => {
    const { baseWs } = await setup({
      trustProxyHops: "1",
      wsLimits: { maxConnectionsPerIp: 1, maxConnections: 10 }
    });

    const c1 = await openWs(`${baseWs}/ws?matchId=demo`, {
      "x-forwarded-for": "203.0.113.10"
    });
    const c2 = await openWs(`${baseWs}/ws?matchId=demo`, {
      "x-forwarded-for": "203.0.113.20"
    });

    // Rightmost entry decides the bucket; leftmost spoofed entries are ignored.
    const rejected = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`, {
      "x-forwarded-for": "198.51.100.99, 203.0.113.10"
    });
    expect(rejected.statusCode).toBe(429);
    expect(JSON.parse(rejected.body).error.code).toBe("RATE_LIMITED");

    c1.ws.close();
    c2.ws.close();
    await Promise.all([c1.closePromise, c2.closePromise]);
  });

  it("ignores forwarded headers for WebSocket limits when hops=0", async () => {
    const { baseWs } = await setup({
      wsLimits: { maxConnectionsPerIp: 1, maxConnections: 10 }
    });

    const c1 = await openWs(`${baseWs}/ws?matchId=demo`, {
      "x-forwarded-for": "203.0.113.10"
    });

    const rejected = await expectUpgradeRejected(`${baseWs}/ws?matchId=demo`, {
      "x-forwarded-for": "203.0.113.20"
    });
    expect(rejected.statusCode).toBe(429);

    c1.ws.close();
    await c1.closePromise;
  });
});
