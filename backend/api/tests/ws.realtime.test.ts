import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { AiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import { attachWsHub } from "../src/realtime/wsHub.js";
import { startDemoSimulatorLoop } from "../src/simulator/demoSimulator.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";

function connectWs(url: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  waitFor(predicate: (msgs: Array<Record<string, unknown>>) => boolean, timeoutMs?: number): Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      predicate: (msgs: Array<Record<string, unknown>>) => boolean;
      done: () => void;
    }> = [];

    ws.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        const w = waiters[i];
        if (w && w.predicate(messages)) {
          waiters.splice(i, 1);
          w.done();
        }
      }
    });

    ws.once("open", () => {
      resolve({
        ws,
        messages,
        waitFor(predicate, timeoutMs = 2000) {
          if (predicate(messages)) {
            return Promise.resolve();
          }
          return new Promise((resWait, rejWait) => {
            const timer = setTimeout(() => {
              rejWait(new Error("Timed out waiting for WebSocket message."));
            }, timeoutMs);
            waiters.push({
              predicate,
              done: () => {
                clearTimeout(timer);
                resWait();
              }
            });
          });
        }
      });
    });

    ws.once("error", reject);
  });
}

describe("WebSocket realtime fan-out, replay, and demo simulator", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function bootServer(aiProviderOverride?: AiProvider) {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
      DEMO_SIMULATOR_ENABLED: "false",
      AI_PROVIDER: "none"
    });
    const store = new MemoryStore();
    const bus = new InMemoryRealtimeBus();
    const rateLimiter = new InMemoryRateLimiter();

    await store.ensureSeedData({
      email: "admin@krikbuzz.local",
      passwordHash: await hashPassword("test-fixture-admin-pw"),
      name: "Match Admin"
    });

    const aiProvider: AiProvider = aiProviderOverride ?? {
      generateBallCommentary: async (b) => `Auto commentary seq ${b.seq}`,
      generateInningsHighlights: async () => ["H1", "H2", "H3"],
      answerMatchQuestion: async () => ({ answer: "Mock", grounded: false }),
      moderateChat: async () => ({ allowed: true, reason: null })
    };

    const app = createApp({ config, store, bus, rateLimiter, aiProvider });
    const server = http.createServer(app);
    const wsHub = attachWsHub({ server, store, bus });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    const baseHttp = `http://127.0.0.1:${port}`;
    const baseWs = `ws://127.0.0.1:${port}`;

    cleanups.push(async () => {
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all([rateLimiter.close(), bus.close(), store.close()]);
    });

    const login = await request(baseHttp)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    const adminToken = login.body.token as string;

    return { baseHttp, baseWs, adminToken, store, bus, aiProvider };
  }

  it("delivers balls to 50 concurrent WebSocket clients in under 1 second", async () => {
    const { baseHttp, baseWs, adminToken } = await bootServer();

    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs(`${baseWs}/ws?matchId=demo`))
    );
    cleanups.push(async () => {
      for (const c of clients) c.ws.close();
    });

    const startedAt = Date.now();
    const simRes = await request(baseHttp)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ runsBatter: 6 });
    expect(simRes.status).toBe(201);

    await Promise.all(
      clients.map((c) =>
        c.waitFor((msgs) => msgs.some((m) => m.type === "ball" && m.seq === 1), 1000)
      )
    );
    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeLessThan(1000);
  });

  it("replays missed balls in strict seq order on reconnect before live balls", async () => {
    const { baseHttp, baseWs, adminToken } = await bootServer();

    const c1 = await connectWs(`${baseWs}/ws?matchId=demo`);
    for (let i = 0; i < 3; i += 1) {
      await request(baseHttp)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ runsBatter: 1 });
    }
    await c1.waitFor((msgs) => msgs.some((m) => m.type === "ball" && m.seq === 3));
    c1.ws.close();

    // Simulate seq 4, 5, 6 while disconnected
    for (let i = 0; i < 3; i += 1) {
      await request(baseHttp)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ runsBatter: 4 });
    }

    const c2 = await connectWs(`${baseWs}/ws?matchId=demo&since=3`);
    cleanups.push(async () => c2.ws.close());

    await c2.waitFor((msgs) => msgs.some((m) => m.type === "replay_complete"));

    // Simulate live seq 7 after reconnect
    await request(baseHttp)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ runsBatter: 2 });

    await c2.waitFor((msgs) => msgs.some((m) => m.type === "ball" && m.seq === 7));

    const ballSeqs = c2.messages
      .filter((m) => m.type === "ball")
      .map((m) => m.seq);
    expect(ballSeqs).toEqual([4, 5, 6, 7]);
  });

  it("never delays live ball delivery when AI commentary is slow or failing", async () => {
    const slowFailingAi: AiProvider = {
      generateBallCommentary: () =>
        new Promise((_res, rej) => setTimeout(() => rej(new Error("LLM down")), 1500)),
      generateInningsHighlights: async () => ["H1", "H2", "H3"],
      answerMatchQuestion: async () => ({ answer: "Unavailable", grounded: false }),
      moderateChat: async () => ({ allowed: true, reason: null })
    };

    const { baseHttp, baseWs, adminToken } = await bootServer(slowFailingAi);
    const client = await connectWs(`${baseWs}/ws?matchId=demo`);
    cleanups.push(async () => client.ws.close());

    const t0 = Date.now();
    const sim = await request(baseHttp)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ runsBatter: 4 });
    expect(sim.status).toBe(201);

    await client.waitFor((msgs) => msgs.some((m) => m.type === "ball" && m.seq === 1), 500);
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it("runs the demo simulator continuously at <= 3s intervals with increasing seq", async () => {
    const { baseWs, store, bus, aiProvider } = await bootServer();
    const client = await connectWs(`${baseWs}/ws?matchId=demo`);
    const loop = startDemoSimulatorLoop({
      tickMs: 120,
      store,
      bus,
      aiProvider
    });
    cleanups.push(async () => {
      loop.stop();
      client.ws.close();
    });

    await client.waitFor(
      (msgs) => msgs.filter((m) => m.type === "ball").length >= 3,
      2000
    );
    const seqs = client.messages.filter((m) => m.type === "ball").map((m) => m.seq);
    expect(seqs).toEqual([1, 2, 3]);
  });
});
