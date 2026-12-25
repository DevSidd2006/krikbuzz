import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { AiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import type { WsServerMessage } from "../src/domain/types.js";
import { RedisRealtimeBus, type RedisPubSubClient } from "../src/realtime/redisBus.js";
import { attachWsHub } from "../src/realtime/wsHub.js";
import { InMemoryRateLimiter, MemoryStore } from "../src/store/memoryStore.js";

function patternToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

class SimulatedRedisBroker {
  private readonly subscriptions = new Map<FakeRedisClient, Set<string>>();

  addPattern(client: FakeRedisClient, pattern: string): void {
    let patterns = this.subscriptions.get(client);
    if (!patterns) {
      patterns = new Set();
      this.subscriptions.set(client, patterns);
    }
    patterns.add(pattern);
  }

  clearClient(client: FakeRedisClient): void {
    this.subscriptions.delete(client);
  }

  hasMatchingSubscription(client: FakeRedisClient, channel: string): boolean {
    if (client.status !== "ready") {
      return false;
    }
    const patterns = this.subscriptions.get(client);
    if (!patterns) {
      return false;
    }
    for (const pattern of patterns) {
      if (patternToRegex(pattern).test(channel)) {
        return true;
      }
    }
    return false;
  }

  publish(channel: string, message: string): number {
    let delivered = 0;
    for (const [client, patterns] of this.subscriptions.entries()) {
      for (const pattern of patterns) {
        if (patternToRegex(pattern).test(channel)) {
          delivered += 1;
          queueMicrotask(() => {
            if (client.status === "ready") {
              client.emit("pmessage", pattern, channel, message);
            }
          });
          break;
        }
      }
    }
    return delivered;
  }
}

function createGate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

async function waitUntil(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition.");
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 2));
  }
}

class FakeRedisClient extends EventEmitter implements RedisPubSubClient {
  status = "wait";
  psubscribeCalls = 0;
  private psubscribeDelayMs: number;
  private readonly psubscribeGates: Array<Promise<void>> = [];
  private epoch = 0;
  private timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly broker: SimulatedRedisBroker,
    options?: {
      connectDelayMs?: number;
      psubscribeDelayMs?: number;
      neverConnect?: boolean;
    }
  ) {
    super();
    this.psubscribeDelayMs = options?.psubscribeDelayMs ?? 0;
    if (!options?.neverConnect) {
      const connectDelayMs = options?.connectDelayMs ?? 0;
      this.status = "connecting";
      this.schedule(connectDelayMs, () => {
        if (this.status === "end") return;
        this.status = "ready";
        this.emit("ready");
      });
    } else {
      this.status = "connecting";
    }
  }

  setPsubscribeDelay(delayMs: number): void {
    this.psubscribeDelayMs = delayMs;
  }

  queuePsubscribeGate(gate: Promise<void>): void {
    this.psubscribeGates.push(gate);
  }

  simulateDisconnect(reconnectDelayMs: number): void {
    this.epoch += 1;
    this.broker.clearClient(this);
    this.status = "close";
    this.emit("close");
    this.schedule(reconnectDelayMs, () => {
      if (this.status === "end") return;
      this.status = "ready";
      this.emit("ready");
    });
  }

  simulateEnd(): void {
    this.epoch += 1;
    this.broker.clearClient(this);
    this.status = "end";
    this.emit("end");
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.broker.publish(channel, message);
  }

  async psubscribe(...patterns: string[]): Promise<number> {
    this.psubscribeCalls += 1;
    const startEpoch = this.epoch;
    const gate = this.psubscribeGates.shift();
    if (this.psubscribeDelayMs > 0) {
      await new Promise<void>((resolve) => {
        this.schedule(this.psubscribeDelayMs, resolve);
      });
    }
    if (gate) {
      await gate;
    }
    if (this.status === "end" || startEpoch !== this.epoch) {
      throw new Error("Connection closed during PSUBSCRIBE.");
    }
    for (const pattern of patterns) {
      this.broker.addPattern(this, pattern);
    }
    return patterns.length;
  }

  async quit(): Promise<"OK"> {
    this.epoch += 1;
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.broker.clearClient(this);
    this.status = "end";
    return "OK";
  }

  private schedule(delayMs: number, fn: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, delayMs);
    this.timers.add(timer);
  }
}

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

describe("RedisRealtimeBus P0 async SUBSCRIBE race prevention", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function bootSharedStoreAndAdmin() {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
      DEMO_SIMULATOR_ENABLED: "false",
      AI_PROVIDER: "none"
    });
    const store = new MemoryStore();
    await store.ensureSeedData({
      email: "admin@krikbuzz.local",
      passwordHash: await hashPassword("test-fixture-admin-pw"),
      name: "Match Admin"
    });
    const aiProvider: AiProvider = {
      generateBallCommentary: async (b) => `Commentary seq ${b.seq}`,
      generateInningsHighlights: async () => ["H1", "H2", "H3"],
      answerMatchQuestion: async () => ({ answer: "Mock", grounded: false }),
      moderateChat: async () => ({ allowed: true, reason: null })
    };
    return { config, store, aiProvider };
  }

  async function bootApiInstance(params: {
    config: ReturnType<typeof loadConfig>;
    store: MemoryStore;
    aiProvider: AiProvider;
    bus: RedisRealtimeBus;
  }) {
    const rateLimiter = new InMemoryRateLimiter();
    const app = createApp({
      config: params.config,
      store: params.store,
      bus: params.bus,
      rateLimiter,
      aiProvider: params.aiProvider
    });
    const server = http.createServer(app);
    const wsHub = attachWsHub({ server, store: params.store, bus: params.bus });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    cleanups.push(async () => {
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all([rateLimiter.close(), params.bus.close()]);
    });
    return {
      baseHttp: `http://127.0.0.1:${port}`,
      baseWs: `ws://127.0.0.1:${port}`
    };
  }

  it("delivers the very first ball to a newly connected WebSocket on a cold second instance with 0ms settle delay", async () => {
    const broker = new SimulatedRedisBroker();

    // Control proof: publishing before an unawaited PSUBSCRIBE finishes loses the event in Redis Pub/Sub
    const controlPub = new FakeRedisClient(broker, { connectDelayMs: 0 });
    const controlSub = new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 25 });
    const controlReceived: string[] = [];
    controlSub.on("pmessage", (_p, _c, msg) => controlReceived.push(msg));
    await new Promise<void>((resolve) => controlSub.once("ready", resolve));
    const pendingControlSub = controlSub.psubscribe("krikbuzz:match:*:events");
    await controlPub.publish("krikbuzz:match:demo:events", "dropped-before-ack");
    await pendingControlSub;
    expect(controlReceived).toEqual([]);
    await Promise.all([controlPub.quit(), controlSub.quit()]);

    const { config, store, aiProvider } = await bootSharedStoreAndAdmin();
    cleanups.push(() => store.close());

    const bus1 = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 })
    });
    await bus1.waitUntilSubscribed();
    const instance1 = await bootApiInstance({ config, store, aiProvider, bus: bus1 });

    const login = await request(instance1.baseHttp)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(login.status).toBe(200);
    const adminToken = login.body.token as string;

    // Repeated cold instance-2 boots with 60ms async connect + PSUBSCRIBE ACK latency and 0ms client settle delay
    for (let round = 1; round <= 3; round += 1) {
      const bus2 = new RedisRealtimeBus("redis://simulated:6379", {
        pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
        subClient: new FakeRedisClient(broker, { connectDelayMs: 25, psubscribeDelayMs: 35 })
      });
      expect(bus2.isSubscribed()).toBe(false);
      const instance2 = await bootApiInstance({ config, store, aiProvider, bus: bus2 });

      const wsClient = await connectWs(`${instance2.baseWs}/ws?matchId=demo`);
      cleanups.push(async () => wsClient.ws.close());
      expect(bus2.isSubscribed()).toBe(true);

      const sim = await request(instance1.baseHttp)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ runsBatter: 6 });
      expect(sim.status).toBe(201);

      await wsClient.waitFor(
        (msgs) => msgs.some((m) => m.type === "ball" && m.seq === round),
        1000
      );
      wsClient.ws.close();
    }
  });

  it("holds WebSocket upgrade during a Redis reconnect until PSUBSCRIBE re-confirms so no event is dropped", async () => {
    const broker = new SimulatedRedisBroker();
    const { config, store, aiProvider } = await bootSharedStoreAndAdmin();
    cleanups.push(() => store.close());

    const bus1 = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 })
    });
    const sub2 = new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 });
    const bus2 = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: sub2
    });
    await Promise.all([bus1.waitUntilSubscribed(), bus2.waitUntilSubscribed()]);

    const instance1 = await bootApiInstance({ config, store, aiProvider, bus: bus1 });
    const instance2 = await bootApiInstance({ config, store, aiProvider, bus: bus2 });

    const login = await request(instance1.baseHttp)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    const adminToken = login.body.token as string;

    // Drop Redis connection on instance 2 and slow down post-reconnect PSUBSCRIBE ACK
    sub2.setPsubscribeDelay(30);
    sub2.simulateDisconnect(30);
    expect(bus2.isSubscribed()).toBe(false);

    // Connect immediately without settle delay during the reconnect window
    const wsClient = await connectWs(`${instance2.baseWs}/ws?matchId=demo`);
    cleanups.push(async () => wsClient.ws.close());
    expect(bus2.isSubscribed()).toBe(true);

    const sim = await request(instance1.baseHttp)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ runsBatter: 4 });
    expect(sim.status).toBe(201);

    await wsClient.waitFor((msgs) => msgs.some((m) => m.type === "ball" && m.seq === 1), 1000);
  });

  it("holds HTTP 101 until a gated PSUBSCRIBE ACK, then delivers the first ball with zero settle delay", async () => {
    const broker = new SimulatedRedisBroker();
    const { config, store, aiProvider } = await bootSharedStoreAndAdmin();
    cleanups.push(() => store.close());

    const bus1 = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 })
    });
    await bus1.waitUntilSubscribed();
    const instance1 = await bootApiInstance({ config, store, aiProvider, bus: bus1 });

    const login = await request(instance1.baseHttp)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(login.status).toBe(200);
    const adminToken = login.body.token as string;

    // Gate instance 2's PSUBSCRIBE ACK: Redis has not confirmed the subscription until we open it.
    const ackGate = createGate();
    const sub2 = new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 });
    sub2.queuePsubscribeGate(ackGate.promise);
    const bus2 = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: sub2
    });
    const instance2 = await bootApiInstance({ config, store, aiProvider, bus: bus2 });

    const ws = new WebSocket(`${instance2.baseWs}/ws?matchId=demo`);
    let wsOpened = false;
    let wsError: Error | null = null;
    const openPromise = new Promise<void>((resolve, reject) => {
      ws.once("open", () => {
        wsOpened = true;
        ws.on("error", (err) => {
          wsError = err;
        });
        resolve();
      });
      ws.once("unexpected-response", (_req, res) => {
        reject(new Error(`Unexpected HTTP ${res.statusCode}`));
      });
      ws.once("error", (err) => {
        wsError = err;
        reject(err);
      });
    });
    openPromise.catch(() => {});
    cleanups.push(async () => ws.close());

    await waitUntil(() => sub2.psubscribeCalls === 1);
    // Give any broken implementation several event-loop turns to upgrade prematurely.
    await new Promise<void>((resolve) => setTimeout(resolve, 40));
    expect(wsOpened).toBe(false);
    expect(ws.readyState).toBe(WebSocket.CONNECTING);
    expect(wsError).toBeNull();
    expect(bus2.isSubscribed()).toBe(false);
    expect(broker.hasMatchingSubscription(sub2, "krikbuzz:match:demo:events")).toBe(false);

    ackGate.open();
    await openPromise;
    expect(wsOpened).toBe(true);
    expect(bus2.isSubscribed()).toBe(true);
    expect(broker.hasMatchingSubscription(sub2, "krikbuzz:match:demo:events")).toBe(true);

    const received: Array<Record<string, unknown>> = [];
    ws.on("message", (raw) => {
      received.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });

    // Immediate simulate right after open: zero client-side settle delay.
    const sim = await request(instance1.baseHttp)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ runsBatter: 6 });
    expect(sim.status).toBe(201);

    await waitUntil(() => received.some((m) => m.type === "ball" && m.seq === 1));
    expect(received[0]).toMatchObject({ type: "ball", matchId: "demo", seq: 1 });
  });

  it("ignores a stale PSUBSCRIBE ACK from an earlier connection epoch after reconnect", async () => {
    const broker = new SimulatedRedisBroker();
    const sub = new FakeRedisClient(broker, { connectDelayMs: 0, psubscribeDelayMs: 0 });
    const firstAck = createGate();
    const secondAck = createGate();
    sub.queuePsubscribeGate(firstAck.promise);
    sub.queuePsubscribeGate(secondAck.promise);
    const bus = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker, { connectDelayMs: 0 }),
      subClient: sub
    });
    cleanups.push(() => bus.close());

    const delivered: WsServerMessage[] = [];
    bus.subscribe("demo", (event) => delivered.push(event));

    await waitUntil(() => sub.psubscribeCalls === 1);
    let waitSettled = false;
    const waiting = bus.waitUntilSubscribed("demo", 2000).then(() => {
      waitSettled = true;
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    expect(waitSettled).toBe(false);
    expect(bus.isSubscribed()).toBe(false);

    // Drop the connection while PSUBSCRIBE #1 is still awaiting its ACK.
    sub.simulateDisconnect(0);
    await waitUntil(() => sub.psubscribeCalls === 2);
    expect(bus.isSubscribed()).toBe(false);

    // ACK #1 belongs to the aborted connection; it must not mark the new epoch ready.
    firstAck.open();
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    expect(bus.isSubscribed()).toBe(false);
    expect(waitSettled).toBe(false);
    expect(broker.hasMatchingSubscription(sub, "krikbuzz:match:demo:events")).toBe(false);

    secondAck.open();
    await waiting;
    expect(waitSettled).toBe(true);
    expect(bus.isSubscribed()).toBe(true);
    expect(broker.hasMatchingSubscription(sub, "krikbuzz:match:demo:events")).toBe(true);

    await bus.publish("demo", {
      type: "commentary",
      matchId: "demo",
      seq: 1,
      commentary: "First after reconnect"
    });
    await waitUntil(() => delivered.length === 1);
    expect(delivered[0]?.seq).toBe(1);
  });

  it("routes pattern messages per matchId, handles multiple listeners, and ignores malformed payloads", async () => {
    const broker = new SimulatedRedisBroker();
    const pubClient = new FakeRedisClient(broker);
    const subClient = new FakeRedisClient(broker);
    const bus = new RedisRealtimeBus("redis://simulated:6379", { pubClient, subClient });
    cleanups.push(() => bus.close());

    await bus.waitUntilSubscribed();

    const demoA: WsServerMessage[] = [];
    const demoB: WsServerMessage[] = [];
    const otherMatch: WsServerMessage[] = [];

    const unsubA = bus.subscribe("demo", (e) => demoA.push(e));
    const unsubB = bus.subscribe("demo", (e) => demoB.push(e));
    const unsubOther = bus.subscribe("match-2", (e) => otherMatch.push(e));

    await bus.publish("demo", {
      type: "commentary",
      matchId: "demo",
      seq: 1,
      commentary: "Cracking cover drive"
    });
    await pubClient.publish("krikbuzz:match:demo:events", "{not-json");
    await pubClient.publish("unrelated:channel", JSON.stringify({ type: "error" }));
    await new Promise((r) => setTimeout(r, 15));

    expect(demoA).toHaveLength(1);
    expect(demoB).toHaveLength(1);
    expect(otherMatch).toHaveLength(0);

    unsubA();
    unsubA(); // idempotent unsubscribe
    await bus.publish("demo", {
      type: "commentary",
      matchId: "demo",
      seq: 2,
      commentary: "Single to deep square"
    });
    await bus.publish("match-2", {
      type: "commentary",
      matchId: "match-2",
      seq: 1,
      commentary: "Match 2 opener"
    });
    await new Promise((r) => setTimeout(r, 15));

    expect(demoA).toHaveLength(1);
    expect(demoB).toHaveLength(2);
    expect(otherMatch).toHaveLength(1);

    unsubB();
    unsubOther();
  });

  it("rejects waitUntilSubscribed cleanly on timeout, end, or bus close without hanging", async () => {
    const broker = new SimulatedRedisBroker();
    const stuckSub = new FakeRedisClient(broker, { neverConnect: true });
    const stuckBus = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker),
      subClient: stuckSub,
      defaultSubscribeTimeoutMs: 40
    });
    cleanups.push(() => stuckBus.close());

    await expect(stuckBus.waitUntilSubscribed("demo")).rejects.toThrow(/Timed out waiting 40ms/);

    const pendingWait = stuckBus.waitUntilSubscribed("demo", 5000);
    await stuckBus.close();
    await expect(pendingWait).rejects.toThrow(/closed/i);
    await expect(stuckBus.waitUntilSubscribed("demo")).rejects.toThrow(/closed/i);

    const endedSub = new FakeRedisClient(broker, { neverConnect: true });
    const endedBus = new RedisRealtimeBus("redis://simulated:6379", {
      pubClient: new FakeRedisClient(broker),
      subClient: endedSub
    });
    cleanups.push(() => endedBus.close());

    const endWait = endedBus.waitUntilSubscribed("demo", 5000);
    endedSub.simulateEnd();
    await expect(endWait).rejects.toThrow(/ended/i);
    await expect(endedBus.waitUntilSubscribed("demo")).rejects.toThrow(/ended/i);
  });
});
