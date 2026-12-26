import { z } from "zod";

export const UserRoleSchema = z.enum(["fan", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MatchStatusSchema = z.enum(["upcoming", "live", "completed"]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const ExtrasTypeSchema = z.enum(["none", "wide", "no_ball", "bye", "leg_bye"]);
export type ExtrasType = z.infer<typeof ExtrasTypeSchema>;

export const DismissalTypeSchema = z.enum([
  "none",
  "bowled",
  "caught",
  "lbw",
  "run_out",
  "stumped",
  "hit_wicket"
]);
export type DismissalType = z.infer<typeof DismissalTypeSchema>;

export const PredictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const PredictionStatusSchema = z.enum(["open", "locked", "settled", "void"]);
export type PredictionStatus = z.infer<typeof PredictionStatusSchema>;

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "MODERATION_BLOCKED",
  "RATE_LIMITED",
  "PAYLOAD_TOO_LARGE",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR"
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    code: ApiErrorCode;
    message: string;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "AppError";
    this.status = params.status;
    this.code = params.code;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export const SignupBodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(60)
});
export type SignupBody = z.infer<typeof SignupBodySchema>;

export const LoginBodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});
export type LoginBody = z.infer<typeof LoginBodySchema>;

export const PredictionBodySchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: PredictionBucketSchema
});
export type PredictionBody = z.infer<typeof PredictionBodySchema>;

export const ChatBodySchema = z.object({
  text: z.string().trim().min(1).max(500)
});
export type ChatBody = z.infer<typeof ChatBodySchema>;

export const AskBodySchema = z.object({
  question: z.string().trim().min(1).max(400)
});
export type AskBody = z.infer<typeof AskBodySchema>;

export const OutBatterRoleSchema = z.enum(["striker", "non_striker"]);
export type OutBatterRole = z.infer<typeof OutBatterRoleSchema>;

export const SimulateBodySchema = z
  .object({
    runsBatter: z.number().int().min(0).max(6).optional(),
    extrasType: ExtrasTypeSchema.optional(),
    runsExtras: z.number().int().min(0).max(6).optional(),
    isWicket: z.boolean().optional(),
    dismissalType: DismissalTypeSchema.optional(),
    outBatterRole: OutBatterRoleSchema.optional(),
    reset: z.boolean().optional()
  })
  .default({});
export type SimulateBody = z.infer<typeof SimulateBodySchema>;

const PushEndpointSchema = z
  .string()
  .url()
  .max(2048)
  .refine((value) => value.startsWith("https://"), {
    message: "Push endpoint must be an https URL."
  });

export const PushSubscribeBodySchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  subscription: z.object({
    endpoint: PushEndpointSchema,
    keys: z.object({
      p256dh: z.string().min(1).max(512),
      auth: z.string().min(1).max(512)
    })
  })
});
export type PushSubscribeBody = z.infer<typeof PushSubscribeBodySchema>;

export const PushUnsubscribeBodySchema = z.object({
  endpoint: PushEndpointSchema
});

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface StoredUser extends PublicUser {
  passwordHash: string;
  createdAt: string;
}

export interface ScoreSummary {
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
}

export interface BallEvent {
  seq: number;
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
  extrasType: ExtrasType;
  isLegal: boolean;
  isWicket: boolean;
  dismissalType: DismissalType;
  batter: string;
  nonStriker: string;
  bowler: string;
  outBatter: string | null;
  commentary: string | null;
  scoreSnapshot: ScoreSummary;
  createdAt: string;
}

export const TossDecisionSchema = z.enum(["bat", "field"]);
export type TossDecision = z.infer<typeof TossDecisionSchema>;

export interface TossInfo {
  winnerCode: string;
  winnerName: string;
  decision: TossDecision;
  summary: string;
}

export interface FallOfWicket {
  wicketNumber: number;
  batter: string;
  dismissalType: DismissalType;
  bowler: string | null;
  runs: number;
  score: string;
  overDisplay: string;
  legalBalls: number;
}

export interface MatchResult {
  outcome: "win" | "tie";
  winnerCode: string | null;
  winnerName: string | null;
  winBy: "runs" | "wickets" | null;
  margin: number | null;
  ballsRemaining: number | null;
  summary: string;
}

export interface PlayingXITeam {
  code: string;
  name: string;
  players: string[];
}

export interface PlayingXI {
  team1: PlayingXITeam;
  team2: PlayingXITeam;
}

export interface MatchRecord {
  id: string;
  title: string;
  format: string;
  maxOvers: number;
  status: MatchStatus;
  cycle: number;
  currentInnings: 1 | 2;
  team1Code: string;
  team1Name: string;
  team2Code: string;
  team2Name: string;
  target: number | null;
  toss?: TossInfo | null;
  lastSeq: number;
  updatedAt: string;
}

export interface BatterStats {
  name: string;
  onStrike: boolean;
  out: boolean;
  dismissal: string | null;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
}

export interface BowlerStats {
  name: string;
  overs: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface InningsState {
  innings: 1 | 2;
  battingTeamCode: string;
  battingTeamName: string;
  bowlingTeamCode: string;
  bowlingTeamName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  currentOver: number;
  currentOverDeliveries: number;
  legalBallsInCurrentOver: number;
  overRunsByNumber: Record<number, number>;
  completedOvers: number[];
  striker: string;
  nonStriker: string;
  currentBowler: string;
  nextBatterIndex: number;
  batters: BatterStats[];
  yetToBat: string[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  lastWicket: {
    batter: string;
    dismissalType: DismissalType;
    bowler: string;
    overDisplay: string;
    teamScore: string;
  } | null;
  completed: boolean;
  completionReason: "all_out" | "overs_completed" | "target_reached" | null;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeamCode: string;
  battingTeamName: string;
  bowlingTeamCode: string;
  bowlingTeamName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  overRunsByNumber: Record<number, number>;
  extras: InningsState["extras"];
  batters: BatterStats[];
  yetToBat: string[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  completed: boolean;
  completionReason: InningsState["completionReason"];
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  createdAt: string;
  settledAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactCount: number;
  predictionsCount: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  overDisplay: string | null;
  createdAt: string;
}

export interface InningsSummaryRecord {
  cycle: number;
  innings: 1 | 2;
  highlights: [string, string, string];
  asOfSeq: number;
  generatedAt: string;
  source: "llm" | "fallback";
}

export type WsServerMessage =
  | ({ type: "ball" } & BallEvent)
  | {
      type: "replay_complete";
      matchId: string;
      replayedCount: number;
      lastSeq: number;
    }
  | {
      type: "commentary";
      matchId: string;
      seq: number;
      commentary: string;
    }
  | {
      type: "chat";
      matchId: string;
      message: ChatMessageRecord;
    }
  | {
      type: "prediction_update";
      matchId: string;
      innings: 1 | 2;
      over: number;
      status: "open" | "locked" | "settled" | "void";
      actualRuns: number | null;
      actualBucket: PredictionBucket | null;
    }
  | {
      type: "innings_summary";
      matchId: string;
      cycle: number;
      innings: 1 | 2;
      highlights: [string, string, string];
      source: "llm" | "fallback";
      asOfSeq: number;
    }
  | {
      type: "error";
      code: string;
      message: string;
    };
