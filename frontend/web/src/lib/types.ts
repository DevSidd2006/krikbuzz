import { z } from "zod";

export const UserRoleSchema = z.enum(["fan", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const PublicUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: UserRoleSchema
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: PublicUserSchema
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const MeResponseSchema = z.object({
  user: PublicUserSchema
});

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

export const ScoreSummarySchema = z.object({
  runs: z.number(),
  wickets: z.number(),
  overs: z.string(),
  runRate: z.number()
});

export const BallEventSchema = z.object({
  seq: z.number(),
  matchId: z.string(),
  cycle: z.number(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number(),
  deliveryIndex: z.number(),
  ballInOver: z.number(),
  overDisplay: z.string(),
  runsBatter: z.number(),
  runsExtras: z.number(),
  runsTotal: z.number(),
  extrasType: ExtrasTypeSchema,
  isLegal: z.boolean(),
  isWicket: z.boolean(),
  dismissalType: DismissalTypeSchema,
  batter: z.string(),
  nonStriker: z.string(),
  bowler: z.string(),
  outBatter: z.string().nullable(),
  commentary: z.string().nullable(),
  scoreSnapshot: ScoreSummarySchema,
  createdAt: z.string()
});
export type BallEvent = z.infer<typeof BallEventSchema>;

export const BatterStatsSchema = z.object({
  name: z.string(),
  onStrike: z.boolean(),
  out: z.boolean(),
  dismissal: z.string().nullable(),
  runs: z.number(),
  balls: z.number(),
  fours: z.number(),
  sixes: z.number(),
  strikeRate: z.number()
});
export type BatterStats = z.infer<typeof BatterStatsSchema>;

export const BowlerStatsSchema = z.object({
  name: z.string(),
  overs: z.string(),
  legalBalls: z.number(),
  maidens: z.number(),
  runs: z.number(),
  wickets: z.number(),
  economy: z.number()
});
export type BowlerStats = z.infer<typeof BowlerStatsSchema>;

export const TossInfoSchema = z.object({
  winnerCode: z.string(),
  winnerName: z.string(),
  decision: z.enum(["bat", "field"]),
  summary: z.string()
});
export type TossInfo = z.infer<typeof TossInfoSchema>;

export const MatchResultSchema = z.object({
  outcome: z.enum(["win", "tie"]),
  winnerCode: z.string().nullable(),
  winnerName: z.string().nullable(),
  winBy: z.enum(["runs", "wickets"]).nullable(),
  margin: z.number().nullable(),
  ballsRemaining: z.number().nullable(),
  summary: z.string()
});
export type MatchResult = z.infer<typeof MatchResultSchema>;

export const PlayingXITeamSchema = z.object({
  code: z.string(),
  name: z.string(),
  players: z.array(z.string())
});
export type PlayingXITeam = z.infer<typeof PlayingXITeamSchema>;

export const PlayingXISchema = z.object({
  team1: PlayingXITeamSchema,
  team2: PlayingXITeamSchema
});
export type PlayingXI = z.infer<typeof PlayingXISchema>;

export const Innings2ScoreSchema = z.object({
  teamCode: z.string(),
  teamName: z.string(),
  runs: z.number(),
  wickets: z.number(),
  overs: z.string(),
  runRate: z.number()
});

export const ScorecardExtrasSchema = z.object({
  total: z.number(),
  wides: z.number(),
  noBalls: z.number(),
  byes: z.number(),
  legByes: z.number()
});

export const FallOfWicketSchema = z.object({
  wicketNumber: z.number(),
  batter: z.string(),
  dismissalType: DismissalTypeSchema,
  bowler: z.string().nullable().optional(),
  runs: z.number(),
  score: z.string(),
  overDisplay: z.string(),
  legalBalls: z.number()
});
export type FallOfWicket = z.infer<typeof FallOfWicketSchema>;

export const ScorecardInningsSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  battingTeamCode: z.string(),
  battingTeamName: z.string(),
  bowlingTeamCode: z.string(),
  bowlingTeamName: z.string(),
  runs: z.number(),
  wickets: z.number(),
  legalBalls: z.number(),
  overs: z.string(),
  runRate: z.number(),
  overRunsByNumber: z.record(z.string(), z.number()).optional(),
  extras: ScorecardExtrasSchema,
  batters: z.array(BatterStatsSchema),
  yetToBat: z.array(z.string()),
  bowlers: z.array(BowlerStatsSchema),
  fallOfWickets: z.array(FallOfWicketSchema),
  completed: z.boolean(),
  completionReason: z.enum(["all_out", "overs_completed", "target_reached"]).nullable()
});
export type ScorecardInnings = z.infer<typeof ScorecardInningsSchema>;

export const OpenPredictionOverMetaSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number(),
  locksOnBall: z.string()
});
export type OpenPredictionOverMeta = z.infer<typeof OpenPredictionOverMetaSchema>;

export const MatchListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  format: z.string(),
  status: MatchStatusSchema,
  currentInnings: z.union([z.literal(1), z.literal(2)]),
  target: z.number().nullable(),
  lastSeq: z.number(),
  battingTeam: z.object({
    code: z.string(),
    name: z.string(),
    runs: z.number(),
    wickets: z.number(),
    overs: z.string(),
    runRate: z.number()
  }),
  bowlingTeam: z.object({
    code: z.string(),
    name: z.string(),
    runs: z.number(),
    wickets: z.number(),
    overs: z.string(),
    runRate: z.number()
  }),
  toss: TossInfoSchema.nullable().optional(),
  result: MatchResultSchema.nullable().optional()
});
export type MatchListItem = z.infer<typeof MatchListItemSchema>;

export const MatchesResponseSchema = z.object({
  matches: z.array(MatchListItemSchema)
});

export const MatchDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  format: z.string(),
  status: MatchStatusSchema,
  cycle: z.number(),
  currentInnings: z.union([z.literal(1), z.literal(2)]),
  target: z.number().nullable(),
  lastSeq: z.number(),
  score: z.object({
    runs: z.number(),
    wickets: z.number(),
    legalBalls: z.number(),
    overs: z.string(),
    runRate: z.number(),
    requiredRunRate: z.number().nullable(),
    runsNeeded: z.number().nullable(),
    ballsRemaining: z.number().nullable()
  }),
  innings1Score: z.object({
    teamCode: z.string(),
    teamName: z.string(),
    runs: z.number(),
    wickets: z.number(),
    overs: z.string(),
    runRate: z.number()
  }),
  batters: z.array(BatterStatsSchema),
  bowler: BowlerStatsSchema,
  openPredictionOver: OpenPredictionOverMetaSchema.nullable(),
  recentBalls: z.array(BallEventSchema),
  toss: TossInfoSchema.nullable().optional(),
  result: MatchResultSchema.nullable().optional(),
  playingXI: PlayingXISchema.nullable().optional(),
  innings2Score: Innings2ScoreSchema.nullable().optional(),
  scorecard: z.array(ScorecardInningsSchema).optional()
});
export type MatchDetail = z.infer<typeof MatchDetailSchema>;

export const MatchDetailResponseSchema = z.object({
  match: MatchDetailSchema
});

export const BallsResponseSchema = z.object({
  balls: z.array(BallEventSchema)
});

export const PredictionRecordSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  cycle: z.number(),
  userId: z.string(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number(),
  bucket: PredictionBucketSchema,
  status: PredictionStatusSchema,
  actualRuns: z.number().nullable(),
  actualBucket: PredictionBucketSchema.nullable(),
  points: z.number().nullable(),
  createdAt: z.string(),
  settledAt: z.string().nullable()
});
export type PredictionRecord = z.infer<typeof PredictionRecordSchema>;

export const OpenPredictionOverSchema = OpenPredictionOverMetaSchema.extend({
  totalPicks: z.number(),
  distribution: z.object({
    "0-5": z.number(),
    "6-10": z.number(),
    "11+": z.number()
  })
});
export type OpenPredictionOver = z.infer<typeof OpenPredictionOverSchema>;

export const PredictionsResponseSchema = z.object({
  matchId: z.string(),
  openOver: OpenPredictionOverSchema.nullable(),
  myPredictions: z.array(PredictionRecordSchema)
});
export type PredictionsResponse = z.infer<typeof PredictionsResponseSchema>;

export const CreatePredictionResponseSchema = z.object({
  prediction: PredictionRecordSchema
});

export const LeaderboardEntrySchema = z.object({
  rank: z.number(),
  userId: z.string(),
  name: z.string(),
  points: z.number(),
  exactCount: z.number(),
  predictionsCount: z.number()
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LeaderboardScopeSchema = z.enum(["match", "innings", "all"]);
export type LeaderboardScope = z.infer<typeof LeaderboardScopeSchema>;

export const LeaderboardResponseSchema = z.object({
  matchId: z.string(),
  scope: LeaderboardScopeSchema,
  entries: z.array(LeaderboardEntrySchema),
  currentUser: LeaderboardEntrySchema.nullable()
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  userId: z.string(),
  userName: z.string(),
  text: z.string(),
  overDisplay: z.string().nullable(),
  createdAt: z.string()
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatListResponseSchema = z.object({
  matchId: z.string(),
  messages: z.array(ChatMessageSchema)
});

export const ChatPostResponseSchema = z.object({
  message: ChatMessageSchema
});

export const AskResponseSchema = z.object({
  answer: z.string(),
  grounded: z.boolean(),
  asOfSeq: z.number()
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

export const InningsSummarySchema = z.object({
  cycle: z.number().optional(),
  innings: z.union([z.literal(1), z.literal(2)]),
  highlights: z.tuple([z.string(), z.string(), z.string()]),
  asOfSeq: z.number(),
  generatedAt: z.string(),
  source: z.enum(["llm", "fallback"])
});
export type InningsSummary = z.infer<typeof InningsSummarySchema>;

export const SummaryResponseSchema = z.object({
  matchId: z.string(),
  cycle: z.number().optional(),
  currentCycle: z.number().optional(),
  isCurrentCycle: z.boolean().optional(),
  availableCycles: z.array(z.number()).optional(),
  summaries: z.array(InningsSummarySchema)
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string()
  })
});

export const WsServerMessageSchema = z.discriminatedUnion("type", [
  BallEventSchema.extend({ type: z.literal("ball") }),
  z.object({
    type: z.literal("replay_complete"),
    matchId: z.string(),
    replayedCount: z.number(),
    lastSeq: z.number()
  }),
  z.object({
    type: z.literal("commentary"),
    matchId: z.string(),
    seq: z.number(),
    commentary: z.string()
  }),
  z.object({
    type: z.literal("chat"),
    matchId: z.string(),
    message: ChatMessageSchema
  }),
  z.object({
    type: z.literal("prediction_update"),
    matchId: z.string(),
    innings: z.union([z.literal(1), z.literal(2)]),
    over: z.number(),
    status: z.enum(["open", "locked", "settled", "void"]),
    actualRuns: z.number().nullable(),
    actualBucket: PredictionBucketSchema.nullable()
  }),
  z.object({
    type: z.literal("innings_summary"),
    matchId: z.string(),
    cycle: z.number().optional(),
    innings: z.union([z.literal(1), z.literal(2)]),
    highlights: z.tuple([z.string(), z.string(), z.string()]),
    source: z.enum(["llm", "fallback"]),
    asOfSeq: z.number()
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string()
  })
]);
export type WsServerMessage = z.infer<typeof WsServerMessageSchema>;

export type ConnectionState =
  | { kind: "connecting" }
  | { kind: "syncing"; lastSeq: number }
  | { kind: "live"; lastSeq: number }
  | { kind: "reconnecting"; attempt: number; lastSeq: number }
  | { kind: "offline"; reason: string };

export const RealMatchStatusSchema = z.enum([
  "live",
  "upcoming",
  "completed",
  "postponed",
  "cancelled",
  "unknown"
]);
export type RealMatchStatus = z.infer<typeof RealMatchStatusSchema>;

export const RealMatchTeamSummarySchema = z.object({
  name: z.string(),
  slug: z.string().nullable(),
  score: z.string().nullable()
});
export type RealMatchTeamSummary = z.infer<typeof RealMatchTeamSummarySchema>;

export const RealMatchInningsTotalSchema = z.object({
  runs: z.number().nullable(),
  wickets: z.number().nullable(),
  overs: z.string().nullable()
});
export type RealMatchInningsTotal = z.infer<typeof RealMatchInningsTotalSchema>;

export const RealMatchSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  source: z.literal("sportscore"),
  readOnly: z.literal(true),
  status: RealMatchStatusSchema,
  statusText: z.string().nullable(),
  statusTextSuppressed: z.boolean().optional().default(false),
  startTime: z.string().nullable(),
  competition: z.string().nullable(),
  competitionSlug: z.string().nullable(),
  country: z.string().nullable(),
  coverageMlive: z.boolean(),
  home: RealMatchTeamSummarySchema,
  away: RealMatchTeamSummarySchema
});
export type RealMatchSummary = z.infer<typeof RealMatchSummarySchema>;

export const RealMatchDetailSchema = RealMatchSummarySchema.extend({
  providerMatchId: z.string().nullable(),
  innings: z.object({
    home: RealMatchInningsTotalSchema.nullable(),
    away: RealMatchInningsTotalSchema.nullable()
  }),
  ballByBall: z.null(),
  playingXI: z.null(),
  scorecard: z.null(),
  commentary: z.null()
});
export type RealMatchDetail = z.infer<typeof RealMatchDetailSchema>;

export const RealMatchAttributionSchema = z.object({
  label: z.string(),
  url: z.string(),
  termsUrl: z.string()
});

export const RealMatchCapabilitiesSchema = z.object({
  liveScores: z.boolean(),
  fixtures: z.boolean(),
  teamTotals: z.boolean(),
  overs: z.boolean(),
  ballByBall: z.boolean(),
  playingXI: z.boolean(),
  scorecard: z.boolean(),
  commentary: z.boolean()
});

export const RealMatchCacheMetaSchema = z.object({
  status: z.enum(["miss", "hit", "stale"]),
  ttlSeconds: z.number(),
  ageSeconds: z.number()
});

export const RealMatchesResponseSchema = z.object({
  source: z.literal("sportscore"),
  readOnly: z.literal(true),
  attribution: RealMatchAttributionSchema,
  capabilities: RealMatchCapabilitiesSchema,
  providerUpdatedAt: z.string().nullable(),
  fetchedAt: z.string(),
  stale: z.boolean(),
  cache: RealMatchCacheMetaSchema,
  warning: z.string().nullable(),
  count: z.number(),
  matches: z.array(RealMatchSummarySchema)
});
export type RealMatchesResponse = z.infer<typeof RealMatchesResponseSchema>;

export const RealMatchDetailResponseSchema = z.object({
  source: z.literal("sportscore"),
  readOnly: z.literal(true),
  attribution: RealMatchAttributionSchema,
  capabilities: RealMatchCapabilitiesSchema,
  providerUpdatedAt: z.string().nullable(),
  fetchedAt: z.string(),
  stale: z.boolean(),
  cache: RealMatchCacheMetaSchema,
  warning: z.string().nullable(),
  match: RealMatchDetailSchema
});
export type RealMatchDetailResponse = z.infer<typeof RealMatchDetailResponseSchema>;
