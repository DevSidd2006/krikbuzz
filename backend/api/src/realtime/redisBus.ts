import crypto from "node:crypto";
import { Redis } from "ioredis";
import type { WsServerMessage } from "../domain/types.js";
import type { RateLimitResult, RateLimiter, RealtimeBus } from "../store/types.js";

const MATCH_CHANNEL_PREFIX = "krikbuzz:match:";
const MATCH_CHANNEL_SUFFIX = ":events";
const MATCH_CHANNEL_PATTERN = `${MATCH_CHANNEL_PREFIX}*${MATCH_CHANNEL_SUFFIX}`;
const DEFAULT_SUBSCRIBE_TIMEOUT_MS = 5_000;

function channelForMatch(matchId: string): string {
  return `${MATCH_CHANNEL_PREFIX}${matchId}${MATCH_CHANNEL_SUFFIX}`;
}

export interface RedisPubSubClient {
  readonly status: string;
  on(event: "error", listener: (err: Error) => void): unknown;
  on(event: "ready" | "close" | "end", listener: () => void): unknown;
  on(
    event: "pmessage",
    listener: (pattern: string, channel: string, message: string) => void
  ): unknown;
  publish(channel: string, message: string): Promise<number>;
  psubscribe(...patterns: string[]): Promise<unknown>;
  quit(): Promise<unknown>;
}

export interface RedisRealtimeBusOptions {
  defaultSubscribeTimeoutMs?: number;
  pubClient?: RedisPubSubClient;
  subClient?: RedisPubSubClient;
}

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: Error) => void;
}

function createDeferred(): Deferred {
  let resolve!: () => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // Avoid unhandled rejections when close/error rejects before a waiter attaches
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function withTimeout(promise: Promise<void>, timeoutMs: number, message: string): Promise<void> {
  if (timeoutMs <= 0) {
    return Promise.reject(new Error(message));
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export class RedisRealtimeBus implements RealtimeBus {
  private readonly pub: RedisPubSubClient;
  private readonly sub: RedisPubSubClient;
  private readonly handlers = new Map<string, Set<(event: WsServerMessage) => void>>();
  private readonly defaultSubscribeTimeoutMs: number;
  private closed = false;
  private subscribed = false;
  private epoch = 0;
  private subscribingEpoch: number | null = null;
  private readyWaiter: Deferred | null = null;

  constructor(redisUrl: string, options?: RedisRealtimeBusOptions) {
    this.defaultSubscribeTimeoutMs =
      options?.defaultSubscribeTimeoutMs ?? DEFAULT_SUBSCRIBE_TIMEOUT_MS;
    this.pub = options?.pubClient ?? new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.sub =
      options?.subClient ??
      new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        // Manage PSUBSCRIBE explicitly per connection epoch so waitUntilSubscribed awaits Redis ACK
        autoResubscribe: false
      });

    this.pub.on("error", (err: Error) => console.error("Redis publisher error:", err));
    this.sub.on("error", (err: Error) => console.error("Redis subscriber error:", err));

    this.sub.on("pmessage", (_pattern: string, channel: string, raw: string) => {
      if (
        !channel.startsWith(MATCH_CHANNEL_PREFIX) ||
        !channel.endsWith(MATCH_CHANNEL_SUFFIX)
      ) {
        return;
      }
      const matchId = channel.slice(
        MATCH_CHANNEL_PREFIX.length,
        channel.length - MATCH_CHANNEL_SUFFIX.length
      );
      const listeners = this.handlers.get(matchId);
      if (!listeners || listeners.size === 0) {
        return;
      }
      try {
        const parsed = JSON.parse(raw) as WsServerMessage;
        for (const listener of [...listeners]) {
          listener(parsed);
        }
      } catch {
        // Ignore malformed payloads on bus
      }
    });

    this.sub.on("ready", () => {
      void this.ensurePatternSubscription();
    });

    this.sub.on("close", () => {
      this.epoch += 1;
      this.subscribed = false;
      this.subscribingEpoch = null;
    });

    this.sub.on("end", () => {
      this.epoch += 1;
      this.subscribed = false;
      this.subscribingEpoch = null;
      this.rejectWaiters(new Error("Redis subscriber connection ended."));
    });

    if (this.sub.status === "ready") {
      void this.ensurePatternSubscription();
    }
  }

  isSubscribed(): boolean {
    return !this.closed && this.subscribed;
  }

  async waitUntilSubscribed(
    _matchId?: string,
    timeoutMs = this.defaultSubscribeTimeoutMs
  ): Promise<void> {
    if (this.closed) {
      throw new Error("RedisRealtimeBus is closed.");
    }
    if (this.subscribed) {
      return;
    }
    if (this.sub.status === "end") {
      throw new Error("Redis subscriber connection ended.");
    }
    if (this.sub.status === "ready" && this.subscribingEpoch === null) {
      void this.ensurePatternSubscription();
    }
    const waiter = this.getOrCreateWaiter();
    await withTimeout(
      waiter.promise,
      timeoutMs,
      `Timed out waiting ${timeoutMs}ms for Redis pattern subscription.`
    );
  }

  async publish(matchId: string, event: WsServerMessage): Promise<void> {
    await this.pub.publish(channelForMatch(matchId), JSON.stringify(event));
  }

  subscribe(matchId: string, handler: (event: WsServerMessage) => void): () => void {
    let listeners = this.handlers.get(matchId);
    if (!listeners) {
      listeners = new Set();
      this.handlers.set(matchId, listeners);
    }
    listeners.add(handler);

    return () => {
      const current = this.handlers.get(matchId);
      if (!current) {
        return;
      }
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(matchId);
      }
    };
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.subscribed = false;
    this.epoch += 1;
    this.subscribingEpoch = null;
    this.rejectWaiters(new Error("RedisRealtimeBus closed."));
    this.handlers.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }

  private getOrCreateWaiter(): Deferred {
    if (!this.readyWaiter) {
      this.readyWaiter = createDeferred();
    }
    return this.readyWaiter;
  }

  private resolveWaiters(): void {
    const waiter = this.readyWaiter;
    this.readyWaiter = null;
    waiter?.resolve();
  }

  private rejectWaiters(err: Error): void {
    const waiter = this.readyWaiter;
    this.readyWaiter = null;
    waiter?.reject(err);
  }

  private async ensurePatternSubscription(): Promise<void> {
    if (this.closed || this.subscribed || this.subscribingEpoch === this.epoch) {
      return;
    }
    const currentEpoch = this.epoch;
    this.subscribingEpoch = currentEpoch;

    try {
      await this.sub.psubscribe(MATCH_CHANNEL_PATTERN);
      if (this.closed || currentEpoch !== this.epoch) {
        return;
      }
      this.subscribed = true;
      this.subscribingEpoch = null;
      this.resolveWaiters();
    } catch (err: unknown) {
      if (this.closed || currentEpoch !== this.epoch) {
        return;
      }
      this.subscribingEpoch = null;
      const error = err instanceof Error ? err : new Error(String(err));
      console.error("Redis pattern subscription failed:", error);
      this.rejectWaiters(error);
    }
  }
}

export class RedisRateLimiter implements RateLimiter {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.redis.on("error", (err: Error) => console.error("Redis rate limiter error:", err));
  }

  async consume(params: {
    key: string;
    limit: number;
    windowSeconds: number;
    dryRun?: boolean;
  }): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = params.windowSeconds * 1000;
    const cutoff = now - windowMs;
    const member = `${now}-${crypto.randomUUID()}`;
    const redisKey = `krikbuzz:rl:${params.key}`;

    const pipeline = this.redis.multi();
    pipeline.zremrangebyscore(redisKey, 0, cutoff);
    pipeline.zcard(redisKey);
    pipeline.zrange(redisKey, 0, 0, "WITHSCORES");
    const pre = await pipeline.exec();

    const currentCount = Number(pre?.[1]?.[1] ?? 0);
    if (currentCount >= params.limit) {
      const oldestRaw = pre?.[2]?.[1] as string[] | undefined;
      const oldestTs = oldestRaw && oldestRaw[1] ? Number(oldestRaw[1]) : now;
      const retryMs = Math.max(1000, oldestTs + windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryMs / 1000)
      };
    }

    if (!params.dryRun) {
      const commit = this.redis.multi();
      commit.zadd(redisKey, now, member);
      commit.pexpire(redisKey, windowMs + 1000);
      await commit.exec();
    }

    return {
      allowed: true,
      remaining: Math.max(0, params.limit - currentCount - (params.dryRun ? 0 : 1)),
      retryAfterSeconds: 0
    };
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
