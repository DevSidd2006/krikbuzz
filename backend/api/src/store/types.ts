import type {
  BallEvent,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  StoredUser,
  UserRole,
  WsServerMessage
} from "../domain/types.js";

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
}

export interface AppendBallInput {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  deliveryIndex: number;
  ballInOver: number;
  overDisplay: string;
  runsBatter: number;
  runsExtras: number;
  runsTotal: number;
  extrasType: BallEvent["extrasType"];
  isLegal: boolean;
  isWicket: boolean;
  dismissalType: BallEvent["dismissalType"];
  batter: string;
  nonStriker: string;
  bowler: string;
  outBatter: string | null;
  scoreSnapshot: BallEvent["scoreSnapshot"];
  nextMatchStatus: MatchRecord["status"];
  nextCurrentInnings: 1 | 2;
  nextTarget: number | null;
  nextCycle?: number;
}

export interface CreatePredictionInput {
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}

export interface OverSettlementInput {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  voidIncomplete?: boolean;
}

export interface CreateChatInput {
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  overDisplay: string | null;
}

export interface PushSubscriptionInput {
  matchId: string;
  userId: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface ApiStore {
  ensureSeedData(adminSeed: { email: string; passwordHash: string; name: string } | null): Promise<void>;
  healthCheck(): Promise<boolean>;

  // Auth & users
  createUser(input: CreateUserInput): Promise<PublicUser>;
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<PublicUser | null>;

  // Matches & balls
  listMatches(status?: MatchRecord["status"]): Promise<MatchRecord[]>;
  getMatch(matchId: string): Promise<MatchRecord | null>;
  getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]>;
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallEvent[]>;
  appendBallTransaction(input: AppendBallInput): Promise<{
    ball: BallEvent;
    match: MatchRecord;
    lockedOver: number | null;
  }>;
  resetDemoCycle(matchId: string): Promise<MatchRecord>;
  updateBallCommentary(matchId: string, seq: number, commentary: string): Promise<boolean>;

  // Predictions & leaderboard
  createPrediction(input: CreatePredictionInput): Promise<PredictionRecord>;
  lockOverPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<number>;
  settleOverPredictions(input: OverSettlementInput): Promise<number>;
  voidOpenInningsPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
  }): Promise<number[]>;
  getUserPredictions(params: {
    matchId: string;
    cycle: number;
    userId: string;
  }): Promise<PredictionRecord[]>;
  getOverBucketDistribution(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<{ totalPicks: number; counts: Record<PredictionBucket, number> }>;
  getLeaderboard(params: {
    matchId: string;
    scope: "match" | "innings" | "all";
    innings?: 1 | 2;
    limit: number;
    currentUserId?: string;
  }): Promise<{ entries: LeaderboardEntry[]; currentUser: LeaderboardEntry | null }>;

  // Chat
  createChatMessage(input: CreateChatInput): Promise<ChatMessageRecord>;
  listChatMessages(params: {
    matchId: string;
    limit: number;
    before?: string;
  }): Promise<ChatMessageRecord[]>;

  // AI summaries & push
  saveInningsSummary(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    highlights: [string, string, string];
    asOfSeq: number;
    source: "llm" | "fallback";
  }): Promise<InningsSummaryRecord>;
  getInningsSummaries(params: {
    matchId: string;
    /** Omit to get the latest cycle that has stored summaries for the match. */
    cycle?: number;
    innings?: 1 | 2;
  }): Promise<InningsSummaryRecord[]>;
  /** Ascending list of cycles that have at least one stored innings summary. */
  listSummaryCycles(matchId: string): Promise<number[]>;
  upsertPushSubscription(input: PushSubscriptionInput): Promise<void>;
  deletePushSubscription(endpoint: string): Promise<boolean>;

  close(): Promise<void>;
}

export interface RealtimeBus {
  publish(matchId: string, event: WsServerMessage): Promise<void>;
  subscribe(matchId: string, handler: (event: WsServerMessage) => void): () => void;
  close(): Promise<void>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(params: {
    key: string;
    limit: number;
    windowSeconds: number;
    dryRun?: boolean;
  }): Promise<RateLimitResult>;
  close(): Promise<void>;
}
