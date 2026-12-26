import crypto from "node:crypto";
import { buildTossInfo } from "../domain/cricket.js";
import { scorePrediction } from "../domain/predictions.js";
import {
  AppError,
  type BallEvent,
  type ChatMessageRecord,
  type InningsSummaryRecord,
  type LeaderboardEntry,
  type MatchRecord,
  type PredictionBucket,
  type PredictionRecord,
  type PublicUser,
  type StoredUser,
  type WsServerMessage
} from "../domain/types.js";
import type {
  ApiStore,
  AppendBallInput,
  CreateChatInput,
  CreatePredictionInput,
  CreateUserInput,
  OverSettlementInput,
  PushSubscriptionInput,
  RateLimitResult,
  RateLimiter,
  RealtimeBus
} from "./types.js";

export class InMemoryRealtimeBus implements RealtimeBus {
  private readonly handlers = new Map<string, Set<(event: WsServerMessage) => void>>();

  async publish(matchId: string, event: WsServerMessage): Promise<void> {
    const listeners = this.handlers.get(matchId);
    if (!listeners) {
      return;
    }
    for (const listener of [...listeners]) {
      listener(event);
    }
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
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(matchId);
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  async consume(params: {
    key: string;
    limit: number;
    windowSeconds: number;
    dryRun?: boolean;
  }): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = params.windowSeconds * 1000;
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(params.key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= params.limit) {
      const oldest = timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.buckets.set(params.key, timestamps);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    if (!params.dryRun) {
      timestamps.push(now);
      this.buckets.set(params.key, timestamps);
    }
    return {
      allowed: true,
      remaining: Math.max(0, params.limit - timestamps.length),
      retryAfterSeconds: 0
    };
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}

export class MemoryStore implements ApiStore {
  private readonly users = new Map<string, StoredUser>();
  private readonly usersByEmail = new Map<string, string>();
  private readonly matches = new Map<string, MatchRecord>();
  private readonly ballsByMatch = new Map<string, BallEvent[]>();
  private readonly predictions = new Map<string, PredictionRecord>();
  private readonly predictionKeys = new Map<string, string>();
  private readonly chatByMatch = new Map<string, ChatMessageRecord[]>();
  private readonly summaries = new Map<string, InningsSummaryRecord>();
  private readonly pushSubs = new Map<string, PushSubscriptionInput>();

  async ensureSeedData(
    adminSeed: { email: string; passwordHash: string; name: string } | null
  ): Promise<void> {
    if (!this.matches.has("demo")) {
      this.matches.set("demo", {
        id: "demo",
        title: "India vs Australia (Demo)",
        format: "T20",
        maxOvers: 20,
        status: "live",
        cycle: 1,
        currentInnings: 1,
        team1Code: "IND",
        team1Name: "India",
        team2Code: "AUS",
        team2Name: "Australia",
        target: null,
        toss: buildTossInfo("IND", "India", "bat"),
        lastSeq: 0,
        updatedAt: new Date().toISOString()
      });
      this.ballsByMatch.set("demo", []);
    }

    if (adminSeed) {
      const normalizedEmail = adminSeed.email.toLowerCase();
      if (!this.usersByEmail.has(normalizedEmail)) {
        await this.createUser({
          email: normalizedEmail,
          name: adminSeed.name,
          passwordHash: adminSeed.passwordHash,
          role: "admin"
        });
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
    const email = input.email.toLowerCase();
    if (this.usersByEmail.has(email)) {
      throw new AppError({
        status: 409,
        code: "CONFLICT",
        message: "An account with this email already exists."
      });
    }
    const id = crypto.randomUUID();
    const user: StoredUser = {
      id,
      email,
      name: input.name,
      role: input.role,
      passwordHash: input.passwordHash,
      createdAt: new Date().toISOString()
    };
    this.users.set(id, user);
    this.usersByEmail.set(email, id);
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const id = this.usersByEmail.get(email.toLowerCase());
    if (!id) return null;
    return this.users.get(id) ?? null;
  }

  async findUserById(id: string): Promise<PublicUser | null> {
    const user = this.users.get(id);
    if (!user) return null;
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }

  async listMatches(status?: MatchRecord["status"]): Promise<MatchRecord[]> {
    const all = Array.from(this.matches.values());
    return status ? all.filter((m) => m.status === status) : all;
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const match = this.matches.get(matchId);
    return match ? { ...match } : null;
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]> {
    const all = this.ballsByMatch.get(matchId) ?? [];
    return all.filter((b) => b.cycle === cycle).sort((a, b) => a.seq - b.seq);
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallEvent[]> {
    const all = this.ballsByMatch.get(matchId) ?? [];
    return all
      .filter((b) => b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
  }

  async appendBallTransaction(input: AppendBallInput): Promise<{
    ball: BallEvent;
    match: MatchRecord;
    lockedOver: number | null;
  }> {
    const match = this.matches.get(input.matchId);
    if (!match) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    const list = this.ballsByMatch.get(input.matchId) ?? [];
    const duplicateDelivery = list.some(
      (b) =>
        b.cycle === input.cycle &&
        b.innings === input.innings &&
        b.over === input.over &&
        b.deliveryIndex === input.deliveryIndex
    );
    if (duplicateDelivery) {
      throw new AppError({
        status: 409,
        code: "CONFLICT",
        message: "Duplicate delivery sequence in current over."
      });
    }

    const seq = match.lastSeq + 1;
    const now = new Date().toISOString();
    const ball: BallEvent = {
      seq,
      matchId: input.matchId,
      cycle: input.cycle,
      innings: input.innings,
      over: input.over,
      deliveryIndex: input.deliveryIndex,
      ballInOver: input.ballInOver,
      overDisplay: input.overDisplay,
      runsBatter: input.runsBatter,
      runsExtras: input.runsExtras,
      runsTotal: input.runsTotal,
      extrasType: input.extrasType,
      isLegal: input.isLegal,
      isWicket: input.isWicket,
      dismissalType: input.dismissalType,
      batter: input.batter,
      nonStriker: input.nonStriker,
      bowler: input.bowler,
      outBatter: input.outBatter,
      commentary: null,
      scoreSnapshot: input.scoreSnapshot,
      createdAt: now
    };
    list.push(ball);
    this.ballsByMatch.set(input.matchId, list);

    match.lastSeq = seq;
    match.status = input.nextMatchStatus;
    match.currentInnings = input.nextCurrentInnings;
    match.target = input.nextTarget;
    match.updatedAt = now;

    let lockedOver: number | null = null;
    if (input.deliveryIndex === 1) {
      const locked = await this.lockOverPredictions({
        matchId: input.matchId,
        cycle: input.cycle,
        innings: input.innings,
        over: input.over
      });
      if (locked > 0) {
        lockedOver = input.over;
      }
    }

    return { ball: { ...ball }, match: { ...match }, lockedOver };
  }

  async resetDemoCycle(matchId: string): Promise<MatchRecord> {
    const match = this.matches.get(matchId);
    if (!match) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    match.cycle += 1;
    if (matchId === "demo") {
      match.title = "India vs Australia (Demo)";
      match.team1Code = "IND";
      match.team1Name = "India";
      match.team2Code = "AUS";
      match.team2Name = "Australia";
      match.toss = Math.random() < 0.5
        ? buildTossInfo("IND", "India", "bat")
        : buildTossInfo("AUS", "Australia", "field");
    }
    match.status = "live";
    match.currentInnings = 1;
    match.target = null;
    match.updatedAt = new Date().toISOString();
    return { ...match };
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string
  ): Promise<boolean> {
    const list = this.ballsByMatch.get(matchId);
    if (!list) return false;
    const ball = list.find((b) => b.seq === seq);
    if (!ball) return false;
    ball.commentary = commentary;
    return true;
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const match = this.matches.get(input.matchId);
    if (!match) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    const balls = this.ballsByMatch.get(input.matchId) ?? [];
    const overStarted = balls.some(
      (b) => b.cycle === input.cycle && b.innings === input.innings && b.over === input.over
    );
    if (overStarted) {
      throw new AppError({
        status: 409,
        code: "CONFLICT",
        message: `Over ${input.over} has already started and is locked.`
      });
    }

    const uniqKey = `${input.matchId}:${input.cycle}:${input.innings}:${input.over}:${input.userId}`;
    if (this.predictionKeys.has(uniqKey)) {
      throw new AppError({
        status: 409,
        code: "CONFLICT",
        message: "Only one prediction per over is allowed."
      });
    }

    const record: PredictionRecord = {
      id: crypto.randomUUID(),
      matchId: input.matchId,
      cycle: input.cycle,
      userId: input.userId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      status: "open",
      actualRuns: null,
      actualBucket: null,
      points: null,
      createdAt: new Date().toISOString(),
      settledAt: null
    };
    this.predictions.set(record.id, record);
    this.predictionKeys.set(uniqKey, record.id);
    return { ...record };
  }

  async lockOverPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<number> {
    let count = 0;
    for (const p of this.predictions.values()) {
      if (
        p.matchId === params.matchId &&
        p.cycle === params.cycle &&
        p.innings === params.innings &&
        p.over === params.over &&
        p.status === "open"
      ) {
        p.status = "locked";
        count += 1;
      }
    }
    return count;
  }

  async settleOverPredictions(input: OverSettlementInput): Promise<number> {
    let count = 0;
    const now = new Date().toISOString();
    for (const p of this.predictions.values()) {
      if (
        p.matchId === input.matchId &&
        p.cycle === input.cycle &&
        p.innings === input.innings &&
        p.over === input.over &&
        (p.status === "open" || p.status === "locked")
      ) {
        p.status = "settled";
        p.actualRuns = input.actualRuns;
        p.actualBucket = input.actualBucket;
        p.points = scorePrediction(p.bucket, input.actualBucket);
        p.settledAt = now;
        count += 1;
      }
    }
    return count;
  }

  async voidOpenInningsPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
  }): Promise<number[]> {
    const voidedOvers = new Set<number>();
    const now = new Date().toISOString();
    for (const p of this.predictions.values()) {
      if (
        p.matchId === params.matchId &&
        p.cycle === params.cycle &&
        p.innings === params.innings &&
        (p.status === "open" || p.status === "locked")
      ) {
        p.status = "void";
        p.points = 0;
        p.settledAt = now;
        voidedOvers.add(p.over);
      }
    }
    return Array.from(voidedOvers.values()).sort((a, b) => a - b);
  }

  async getUserPredictions(params: {
    matchId: string;
    cycle: number;
    userId: string;
  }): Promise<PredictionRecord[]> {
    return Array.from(this.predictions.values())
      .filter(
        (p) =>
          p.matchId === params.matchId &&
          p.cycle === params.cycle &&
          p.userId === params.userId
      )
      .sort((a, b) => a.innings - b.innings || a.over - b.over);
  }

  async getOverBucketDistribution(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<{ totalPicks: number; counts: Record<PredictionBucket, number> }> {
    const counts: Record<PredictionBucket, number> = { "0-5": 0, "6-10": 0, "11+": 0 };
    let totalPicks = 0;
    for (const p of this.predictions.values()) {
      if (
        p.matchId === params.matchId &&
        p.cycle === params.cycle &&
        p.innings === params.innings &&
        p.over === params.over
      ) {
        counts[p.bucket] += 1;
        totalPicks += 1;
      }
    }
    return { totalPicks, counts };
  }

  async getLeaderboard(params: {
    matchId: string;
    scope: "match" | "innings" | "all";
    innings?: 1 | 2;
    limit: number;
    currentUserId?: string;
  }): Promise<{ entries: LeaderboardEntry[]; currentUser: LeaderboardEntry | null }> {
    const agg = new Map<
      string,
      { userId: string; name: string; points: number; exactCount: number; predictionsCount: number }
    >();

    const currentCycle =
      params.scope === "all" ? null : this.matches.get(params.matchId)?.cycle ?? null;

    for (const p of this.predictions.values()) {
      if (p.status !== "settled") continue;
      if (params.scope !== "all") {
        if (
          currentCycle === null ||
          p.matchId !== params.matchId ||
          p.cycle !== currentCycle
        ) {
          continue;
        }
      }
      if (params.scope === "innings" && params.innings && p.innings !== params.innings) continue;

      const user = this.users.get(p.userId);
      const name = user?.name ?? "Fan";
      const cur = agg.get(p.userId) ?? {
        userId: p.userId,
        name,
        points: 0,
        exactCount: 0,
        predictionsCount: 0
      };
      cur.points += p.points ?? 0;
      if (p.points === 10) cur.exactCount += 1;
      cur.predictionsCount += 1;
      agg.set(p.userId, cur);
    }

    const sorted = Array.from(agg.values()).sort(
      (a, b) =>
        b.points - a.points ||
        b.exactCount - a.exactCount ||
        a.userId.localeCompare(b.userId)
    );

    const ranked: LeaderboardEntry[] = sorted.map((row, idx) => ({
      rank: idx + 1,
      ...row
    }));

    const currentUser = params.currentUserId
      ? ranked.find((r) => r.userId === params.currentUserId) ?? null
      : null;

    return {
      entries: ranked.slice(0, params.limit),
      currentUser
    };
  }

  async createChatMessage(input: CreateChatInput): Promise<ChatMessageRecord> {
    if (!this.matches.has(input.matchId)) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    const msg: ChatMessageRecord = {
      id: crypto.randomUUID(),
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName,
      text: input.text,
      overDisplay: input.overDisplay,
      createdAt: new Date().toISOString()
    };
    const list = this.chatByMatch.get(input.matchId) ?? [];
    list.push(msg);
    this.chatByMatch.set(input.matchId, list);
    return { ...msg };
  }

  async listChatMessages(params: {
    matchId: string;
    limit: number;
    before?: string;
  }): Promise<ChatMessageRecord[]> {
    const list = this.chatByMatch.get(params.matchId) ?? [];
    const filtered = params.before
      ? list.filter((m) => m.createdAt < params.before!)
      : list;
    return filtered.slice(-params.limit);
  }

  async saveInningsSummary(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    highlights: [string, string, string];
    asOfSeq: number;
    source: "llm" | "fallback";
  }): Promise<InningsSummaryRecord> {
    const record: InningsSummaryRecord = {
      cycle: params.cycle,
      innings: params.innings,
      highlights: params.highlights,
      asOfSeq: params.asOfSeq,
      generatedAt: new Date().toISOString(),
      source: params.source
    };
    this.summaries.set(`${params.matchId}:${params.cycle}:${params.innings}`, record);
    return { ...record };
  }

  async getInningsSummaries(params: {
    matchId: string;
    cycle?: number;
    innings?: 1 | 2;
  }): Promise<InningsSummaryRecord[]> {
    let cycle = params.cycle;
    if (cycle === undefined) {
      const cycles = await this.listSummaryCycles(params.matchId);
      cycle = cycles[cycles.length - 1];
    }
    if (cycle === undefined) return [];

    const out: InningsSummaryRecord[] = [];
    for (const innings of [1, 2] as const) {
      if (params.innings && params.innings !== innings) continue;
      const item = this.summaries.get(`${params.matchId}:${cycle}:${innings}`);
      if (item) out.push({ ...item });
    }
    return out;
  }

  async listSummaryCycles(matchId: string): Promise<number[]> {
    const prefix = `${matchId}:`;
    const cycles = new Set<number>();
    for (const key of this.summaries.keys()) {
      if (!key.startsWith(prefix)) continue;
      const cycle = Number(key.slice(prefix.length).split(":")[0]);
      if (Number.isInteger(cycle) && cycle >= 1) {
        cycles.add(cycle);
      }
    }
    return Array.from(cycles).sort((a, b) => a - b);
  }

  async upsertPushSubscription(input: PushSubscriptionInput): Promise<void> {
    if (!this.matches.has(input.matchId)) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    this.pushSubs.set(input.endpoint, input);
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    return this.pushSubs.delete(endpoint);
  }

  async close(): Promise<void> {
    // No external sockets to tear down
  }
}
