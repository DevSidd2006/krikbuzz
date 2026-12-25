import { z } from "zod";
import { AppError } from "../domain/types.js";

export const SPORTSCORE_ORIGIN = "https://sportscore.com";
export const SPORTSCORE_PROVIDER_NAME = "sportscore" as const;
export const SPORTSCORE_ID_PREFIX = "sportscore:";
export const SPORTSCORE_MAX_LIMIT = 50;

export const SPORTSCORE_ATTRIBUTION = {
  label: "Powered by SportScore",
  url: "https://sportscore.com",
  termsUrl: "https://sportscore.com/developers/terms/"
} as const;

export const SPORTSCORE_CAPABILITIES = {
  liveScores: true,
  fixtures: true,
  teamTotals: true,
  overs: true,
  ballByBall: false,
  playingXI: false,
  scorecard: false,
  commentary: false
} as const;

const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;
const MATCH_URL_PATH_RE = /^\/cricket\/match\/([a-z0-9][a-z0-9-]{0,127})\/?$/;
const SCORE_PAIR_RE = /^(\d{1,4})\s*\/\s*(\d{1,2})$/;
const INNINGS_SIDE_TEXT_RE = /\binnings?\s*\(\s*(home|away)\s*\)/i;
const START_TIME_TOLERANCE_MS = 60_000;

export const RealMatchStatusSchema = z.enum([
  "live",
  "upcoming",
  "completed",
  "postponed",
  "cancelled",
  "unknown"
]);
export type RealMatchStatus = z.infer<typeof RealMatchStatusSchema>;

export type CacheStatus = "miss" | "hit" | "stale";

export interface RealMatchTeamSummary {
  name: string;
  slug: string | null;
  score: string | null;
}

export interface RealMatchInningsTotal {
  runs: number | null;
  wickets: number | null;
  overs: string | null;
}

export interface RealMatchSummary {
  id: string;
  slug: string;
  source: typeof SPORTSCORE_PROVIDER_NAME;
  readOnly: true;
  status: RealMatchStatus;
  statusText: string | null;
  statusTextSuppressed: boolean;
  startTime: string | null;
  competition: string | null;
  competitionSlug: string | null;
  country: string | null;
  coverageMlive: boolean;
  home: RealMatchTeamSummary;
  away: RealMatchTeamSummary;
}

export interface RealMatchDetail extends RealMatchSummary {
  providerMatchId: string | null;
  innings: {
    home: RealMatchInningsTotal | null;
    away: RealMatchInningsTotal | null;
  };
  ballByBall: null;
  playingXI: null;
  scorecard: null;
  commentary: null;
}

export interface RealMatchResponseMeta {
  source: typeof SPORTSCORE_PROVIDER_NAME;
  readOnly: true;
  attribution: typeof SPORTSCORE_ATTRIBUTION;
  capabilities: typeof SPORTSCORE_CAPABILITIES;
  providerUpdatedAt: string | null;
  fetchedAt: string;
  stale: boolean;
  cache: {
    status: CacheStatus;
    ttlSeconds: number;
    ageSeconds: number;
  };
  warning: string | null;
}

export interface RealMatchListResponse extends RealMatchResponseMeta {
  count: number;
  matches: RealMatchSummary[];
}

export interface RealMatchDetailResponse extends RealMatchResponseMeta {
  match: RealMatchDetail;
}

const UpstreamTeamInningsSchema = z.object({
  runs: z.number().int().min(0).max(5000).nullable().optional(),
  wickets: z.number().int().min(0).max(10).nullable().optional(),
  overs: z.union([z.string().max(16), z.number().min(0).max(1000)]).nullable().optional()
});

// Intentionally omit odds, tracker, logo URLs, incidents, stats, and lineups
// so upstream betting data or arbitrary external URLs are never forwarded.
const UpstreamMatchBaseSchema = z.object({
  home: z.string().trim().min(1).max(160),
  away: z.string().trim().min(1).max(160),
  home_score: z.string().trim().max(64).nullable().optional(),
  away_score: z.string().trim().max(64).nullable().optional(),
  status: z.string().trim().max(64).optional().default("unknown"),
  status_text: z.string().trim().max(160).nullable().optional(),
  time: z.string().trim().max(64).nullable().optional(),
  competition: z.string().trim().max(200).nullable().optional(),
  url: z.string().trim().max(256),
  home_slug: z.string().trim().max(128).nullable().optional(),
  away_slug: z.string().trim().max(128).nullable().optional(),
  competition_slug: z.string().trim().max(128).nullable().optional(),
  country: z.string().trim().max(120).nullable().optional(),
  coverage_mlive: z.boolean().optional().default(false)
});

const UpstreamListEnvelopeSchema = z.object({
  sport: z.literal("cricket"),
  count: z.number().int().min(0).optional(),
  matches: z.array(z.unknown()),
  updated: z.string().trim().max(64).nullable().optional()
});

const UpstreamDetailMatchSchema = UpstreamMatchBaseSchema.extend({
  id: z.union([z.string().trim().min(1).max(64), z.number().int().nonnegative()]).optional(),
  cricket: z
    .object({
      home: UpstreamTeamInningsSchema.nullable().optional(),
      away: UpstreamTeamInningsSchema.nullable().optional()
    })
    .nullable()
    .optional()
});

const UpstreamDetailEnvelopeSchema = z.object({
  sport: z.literal("cricket").optional(),
  match: UpstreamDetailMatchSchema,
  updated: z.string().trim().max(64).nullable().optional()
});

function nonEmptyOrNull(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function safeSlugOrNull(value: string | null | undefined): string | null {
  const cleaned = nonEmptyOrNull(value)?.toLowerCase() ?? null;
  if (!cleaned || !SAFE_SLUG_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractSlugFromPath(path: string): string | null {
  const match = MATCH_URL_PATH_RE.exec(path.trim());
  const slug = match?.[1]?.toLowerCase() ?? null;
  return slug && SAFE_SLUG_RE.test(slug) ? slug : null;
}

function validIsoOrNull(value: string | null | undefined): string | null {
  const cleaned = nonEmptyOrNull(value);
  if (!cleaned) {
    return null;
  }
  const ms = Date.parse(cleaned);
  return Number.isFinite(ms) ? cleaned : null;
}

function normalizeOvers(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const str = String(value).trim();
  if (str.length === 0 || !/^\d{1,3}(?:\.\d{1,2})?$/.test(str)) {
    return null;
  }
  return str;
}

function normalizeInnings(
  raw: z.infer<typeof UpstreamTeamInningsSchema> | null | undefined
): RealMatchInningsTotal | null {
  if (!raw) {
    return null;
  }
  const runs = raw.runs ?? null;
  const wickets = raw.wickets ?? null;
  const overs = normalizeOvers(raw.overs);
  if (runs === null && wickets === null && overs === null) {
    return null;
  }
  return { runs, wickets, overs };
}

export function normalizeSportScoreStatus(
  rawStatus: string | null | undefined,
  rawStatusText: string | null | undefined
): RealMatchStatus {
  const status = (rawStatus ?? "").trim().toLowerCase();
  const text = (rawStatusText ?? "").trim().toLowerCase();

  if (text.includes("cancel") || status === "cancelled" || status === "canceled") {
    return "cancelled";
  }
  if (text.includes("abandon") || status === "abandoned") {
    return "cancelled";
  }
  if (text.includes("postpon") || status === "postponed") {
    return "postponed";
  }
  if (status === "live" || status === "inprogress" || status === "in_progress") {
    return "live";
  }
  if (
    status === "finished" ||
    status === "completed" ||
    status === "ended" ||
    status === "ft"
  ) {
    return "completed";
  }
  if (
    status === "upcoming" ||
    status === "not_started" ||
    status === "notstarted" ||
    status === "scheduled"
  ) {
    return "upcoming";
  }
  return "unknown";
}

export function parseSportScoreId(rawParam: string): string {
  const trimmed = rawParam.trim().toLowerCase();
  const slug = trimmed.startsWith(SPORTSCORE_ID_PREFIX)
    ? trimmed.slice(SPORTSCORE_ID_PREFIX.length)
    : trimmed;

  if (!SAFE_SLUG_RE.test(slug)) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid real match id or slug."
    });
  }
  return slug;
}

export class SportScoreIdentityMismatchError extends Error {
  readonly status = 409;
  readonly code = "IDENTITY_MISMATCH" as const;
  readonly reason: "slug_collision" | "ambiguous_slug";
  readonly requested: {
    slug: string;
    startTime: string | null;
  };

  constructor(params: {
    reason: "slug_collision" | "ambiguous_slug";
    slug: string;
    startTime: string | null;
    message: string;
  }) {
    super(params.message);
    this.name = "SportScoreIdentityMismatchError";
    this.reason = params.reason;
    this.requested = {
      slug: params.slug,
      startTime: params.startTime
    };
  }
}

export function parseOptionalStartTime(rawStartTime: string | undefined): string | null {
  if (rawStartTime === undefined || rawStartTime.trim().length === 0) {
    return null;
  }
  const parsed = validIsoOrNull(rawStartTime);
  if (!parsed) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid startTime query parameter; expected an ISO-8601 timestamp."
    });
  }
  return parsed;
}

function parseScoreTotals(
  scoreText: string | null,
  innings: RealMatchInningsTotal | null
): { runs: number; wickets: number; overs: number | null } | null {
  if (innings && innings.runs !== null && innings.wickets !== null) {
    const parsedOvers = innings.overs !== null ? Number.parseFloat(innings.overs) : null;
    return {
      runs: innings.runs,
      wickets: innings.wickets,
      overs: parsedOvers !== null && Number.isFinite(parsedOvers) ? parsedOvers : null
    };
  }
  if (!scoreText) {
    return null;
  }
  const match = SCORE_PAIR_RE.exec(scoreText.trim());
  if (!match) {
    return null;
  }
  return {
    runs: Number(match[1]),
    wickets: Number(match[2]),
    overs: null
  };
}

export function sanitizeSportScoreStatusText(params: {
  rawStatusText: string | null;
  homeScore: string | null;
  awayScore: string | null;
  homeInnings?: RealMatchInningsTotal | null;
  awayInnings?: RealMatchInningsTotal | null;
}): { statusText: string | null; statusTextSuppressed: boolean } {
  const statusText = nonEmptyOrNull(params.rawStatusText);
  if (!statusText) {
    return { statusText: null, statusTextSuppressed: false };
  }

  const sideMatch = INNINGS_SIDE_TEXT_RE.exec(statusText);
  if (!sideMatch) {
    return { statusText, statusTextSuppressed: false };
  }

  const home = parseScoreTotals(params.homeScore, params.homeInnings ?? null);
  const away = parseScoreTotals(params.awayScore, params.awayInnings ?? null);
  if (!home || !away) {
    return { statusText, statusTextSuppressed: false };
  }

  const claimedSide = sideMatch[1]?.toLowerCase() === "home" ? "home" : "away";
  const claimed = claimedSide === "home" ? home : away;
  const other = claimedSide === "home" ? away : home;

  const claimedEmpty =
    claimed.runs === 0 &&
    claimed.wickets === 0 &&
    (claimed.overs === null || claimed.overs === 0);
  const otherHasScoring =
    other.runs > 0 || other.wickets > 0 || (other.overs !== null && other.overs > 0);

  if (claimedEmpty && otherHasScoring) {
    return { statusText: null, statusTextSuppressed: true };
  }

  return { statusText, statusTextSuppressed: false };
}

function startTimesMatch(expectedIso: string, actualIso: string | null): boolean {
  if (!actualIso) {
    return false;
  }
  const expectedMs = Date.parse(expectedIso);
  const actualMs = Date.parse(actualIso);
  if (!Number.isFinite(expectedMs) || !Number.isFinite(actualMs)) {
    return false;
  }
  return Math.abs(expectedMs - actualMs) <= START_TIME_TOLERANCE_MS;
}

function mapMatchSummary(
  row: z.infer<typeof UpstreamMatchBaseSchema>,
  fallbackSlug?: string,
  innings?: { home: RealMatchInningsTotal | null; away: RealMatchInningsTotal | null }
): RealMatchSummary | null {
  const slug = extractSlugFromPath(row.url) ?? fallbackSlug ?? null;
  if (!slug || !SAFE_SLUG_RE.test(slug)) {
    return null;
  }
  const rawStatusText = nonEmptyOrNull(row.status_text);
  const homeScore = nonEmptyOrNull(row.home_score);
  const awayScore = nonEmptyOrNull(row.away_score);
  const { statusText, statusTextSuppressed } = sanitizeSportScoreStatusText({
    rawStatusText,
    homeScore,
    awayScore,
    homeInnings: innings?.home ?? null,
    awayInnings: innings?.away ?? null
  });
  return {
    id: `${SPORTSCORE_ID_PREFIX}${slug}`,
    slug,
    source: SPORTSCORE_PROVIDER_NAME,
    readOnly: true,
    status: normalizeSportScoreStatus(row.status, rawStatusText),
    statusText,
    statusTextSuppressed,
    startTime: validIsoOrNull(row.time),
    competition: nonEmptyOrNull(row.competition),
    competitionSlug: safeSlugOrNull(row.competition_slug),
    country: nonEmptyOrNull(row.country),
    coverageMlive: Boolean(row.coverage_mlive),
    home: {
      name: row.home,
      slug: safeSlugOrNull(row.home_slug),
      score: homeScore
    },
    away: {
      name: row.away,
      slug: safeSlugOrNull(row.away_slug),
      score: awayScore
    }
  };
}

interface CacheEntry<T> {
  value: T;
  fetchedAtMs: number;
  providerUpdatedAt: string | null;
}

export interface SportScoreClientStatus {
  enabled: boolean;
  requestsUsed24h: number;
  requestBudget24h: number;
  cooldownActive: boolean;
  retryAfterSeconds: number | null;
  listCached: boolean;
  detailCacheSize: number;
  maxDetailCache: number;
}

export interface SportScoreClientOptions {
  enabled: boolean;
  timeoutMs: number;
  cacheTtlMs: number;
  maxDetailCache: number;
  maxRequestsPerDay?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface SportScoreClient {
  listMatches(params?: {
    limit?: number;
    status?: RealMatchStatus;
  }): Promise<RealMatchListResponse>;
  getMatchDetail(
    rawIdOrSlug: string,
    options?: { startTime?: string }
  ): Promise<RealMatchDetailResponse>;
  getStatus(): SportScoreClientStatus;
}

class UpstreamError extends Error {
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;
  readonly isBudgetOrCooldown: boolean;
  constructor(
    message: string,
    status: number | null = null,
    retryAfterSeconds: number | null = null,
    isBudgetOrCooldown = false
  ) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.isBudgetOrCooldown = isBudgetOrCooldown;
  }
}

const HOUR_MS = 3_600_000;
const DAY_HOURS = 24;
const DEFAULT_MAX_REQUESTS_PER_DAY = 8_000;
const MIN_COOLDOWN_SECONDS = 15;
const MAX_COOLDOWN_SECONDS = 900;
const DEFAULT_429_COOLDOWN_SECONDS = 60;
const FAILURE_COOLDOWN_THRESHOLD = 3;

function parseRetryAfterSeconds(headerValue: string | null): number {
  if (!headerValue) {
    return DEFAULT_429_COOLDOWN_SECONDS;
  }
  const numeric = Number.parseInt(headerValue.trim(), 10);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_429_COOLDOWN_SECONDS;
  }
  return Math.min(MAX_COOLDOWN_SECONDS, Math.max(MIN_COOLDOWN_SECONDS, numeric));
}

export function createSportScoreClient(options: SportScoreClientOptions): SportScoreClient {
  const fetchFn = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const ttlMs = Math.max(1000, options.cacheTtlMs);
  const ttlSeconds = Math.round(ttlMs / 1000);
  const maxDetailCache = Math.max(1, options.maxDetailCache);
  const maxRequestsPerDay = Math.max(1, options.maxRequestsPerDay ?? DEFAULT_MAX_REQUESTS_PER_DAY);

  let listCache: CacheEntry<RealMatchSummary[]> | null = null;
  let inFlightList: Promise<CacheEntry<RealMatchSummary[]>> | null = null;

  const detailCache = new Map<string, CacheEntry<RealMatchDetail>>();
  const inFlightDetails = new Map<string, Promise<CacheEntry<RealMatchDetail>>>();

  // Rolling 24-hour request budget stored in O(1)-bounded hourly buckets.
  const hourlyRequestCounts = new Map<number, number>();
  let consecutiveFailures = 0;
  let cooldownUntilMs = 0;

  function pruneAndCountRequests24h(currentMs: number): number {
    const currentHour = Math.floor(currentMs / HOUR_MS);
    const minHour = currentHour - (DAY_HOURS - 1);
    let total = 0;
    for (const [hour, count] of hourlyRequestCounts) {
      if (hour < minHour) {
        hourlyRequestCounts.delete(hour);
      } else {
        total += count;
      }
    }
    return total;
  }

  function reserveRequestBudget(): void {
    const currentMs = now();
    if (currentMs < cooldownUntilMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownUntilMs - currentMs) / 1000));
      throw new UpstreamError(
        "SportScore upstream cooldown active.",
        429,
        retryAfterSeconds,
        true
      );
    }

    const used = pruneAndCountRequests24h(currentMs);
    if (used >= maxRequestsPerDay) {
      const currentHour = Math.floor(currentMs / HOUR_MS);
      const nextHourMs = (currentHour + 1) * HOUR_MS;
      const retryAfterSeconds = Math.max(60, Math.ceil((nextHourMs - currentMs) / 1000));
      throw new UpstreamError(
        "SportScore 24-hour request budget exhausted.",
        429,
        retryAfterSeconds,
        true
      );
    }

    const currentHour = Math.floor(currentMs / HOUR_MS);
    hourlyRequestCounts.set(currentHour, (hourlyRequestCounts.get(currentHour) ?? 0) + 1);
  }

  function recordUpstreamSuccess(): void {
    consecutiveFailures = 0;
    cooldownUntilMs = 0;
  }

  function recordUpstreamFailure(status: number | null, retryAfterHeader: string | null): void {
    if (status === 404) {
      return;
    }
    const currentMs = now();
    if (status === 429) {
      const waitSeconds = parseRetryAfterSeconds(retryAfterHeader);
      cooldownUntilMs = Math.max(cooldownUntilMs, currentMs + waitSeconds * 1000);
      return;
    }
    consecutiveFailures += 1;
    if (consecutiveFailures >= FAILURE_COOLDOWN_THRESHOLD) {
      const exponent = Math.min(2, consecutiveFailures - FAILURE_COOLDOWN_THRESHOLD);
      const waitSeconds = Math.min(60, MIN_COOLDOWN_SECONDS * 2 ** exponent);
      cooldownUntilMs = Math.max(cooldownUntilMs, currentMs + waitSeconds * 1000);
    }
  }

  function buildMeta(params: {
    entry: CacheEntry<unknown>;
    cacheStatus: CacheStatus;
    stale: boolean;
    warning: string | null;
  }): RealMatchResponseMeta {
    const ageSeconds = Math.max(0, Math.floor((now() - params.entry.fetchedAtMs) / 1000));
    return {
      source: SPORTSCORE_PROVIDER_NAME,
      readOnly: true,
      attribution: SPORTSCORE_ATTRIBUTION,
      capabilities: SPORTSCORE_CAPABILITIES,
      providerUpdatedAt: params.entry.providerUpdatedAt,
      fetchedAt: new Date(params.entry.fetchedAtMs).toISOString(),
      stale: params.stale,
      cache: {
        status: params.cacheStatus,
        ttlSeconds,
        ageSeconds
      },
      warning: params.warning
    };
  }

  function setBoundedDetailCache(slug: string, entry: CacheEntry<RealMatchDetail>): void {
    if (detailCache.has(slug)) {
      detailCache.delete(slug);
    } else if (detailCache.size >= maxDetailCache) {
      const oldestKey = detailCache.keys().next().value;
      if (oldestKey !== undefined) {
        detailCache.delete(oldestKey);
      }
    }
    detailCache.set(slug, entry);
  }

  async function fetchJson(url: URL): Promise<unknown> {
    if (url.origin !== SPORTSCORE_ORIGIN) {
      throw new UpstreamError("Refused non-allowlisted upstream origin.");
    }

    reserveRequestBudget();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const res = await fetchFn(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json"
        },
        signal: controller.signal
      });
      if (!res.ok) {
        const retryAfterHeader = res.headers?.get("retry-after") ?? null;
        recordUpstreamFailure(res.status, retryAfterHeader);
        const retryAfterSeconds =
          res.status === 429 ? parseRetryAfterSeconds(retryAfterHeader) : null;
        throw new UpstreamError(`SportScore HTTP ${res.status}`, res.status, retryAfterSeconds);
      }
      recordUpstreamSuccess();
      return await res.json();
    } catch (err) {
      if (err instanceof UpstreamError) {
        throw err;
      }
      recordUpstreamFailure(null, null);
      if (err instanceof Error && err.name === "AbortError") {
        throw new UpstreamError("SportScore request timed out.");
      }
      throw new UpstreamError("SportScore request failed.");
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchMatchesFresh(): Promise<CacheEntry<RealMatchSummary[]>> {
    const url = new URL("/api/widget/matches/", SPORTSCORE_ORIGIN);
    url.searchParams.set("sport", "cricket");
    url.searchParams.set("limit", String(SPORTSCORE_MAX_LIMIT));

    const payload = await fetchJson(url);
    const envelope = UpstreamListEnvelopeSchema.safeParse(payload);
    if (!envelope.success) {
      throw new UpstreamError("Invalid SportScore matches payload.");
    }

    const matches: RealMatchSummary[] = [];
    for (const rawRow of envelope.data.matches) {
      const parsedRow = UpstreamMatchBaseSchema.safeParse(rawRow);
      if (!parsedRow.success) {
        continue;
      }
      const mapped = mapMatchSummary(parsedRow.data);
      if (mapped) {
        matches.push(mapped);
      }
    }

    if (envelope.data.matches.length > 0 && matches.length === 0) {
      throw new UpstreamError("No valid cricket matches in SportScore payload.");
    }

    const entry: CacheEntry<RealMatchSummary[]> = {
      value: matches,
      fetchedAtMs: now(),
      providerUpdatedAt: validIsoOrNull(envelope.data.updated)
    };
    listCache = entry;
    return entry;
  }

  async function fetchDetailFresh(slug: string): Promise<CacheEntry<RealMatchDetail>> {
    const url = new URL("/api/widget/match/", SPORTSCORE_ORIGIN);
    url.searchParams.set("sport", "cricket");
    url.searchParams.set("slug", slug);

    const payload = await fetchJson(url);
    const envelope = UpstreamDetailEnvelopeSchema.safeParse(payload);
    if (!envelope.success) {
      throw new UpstreamError("Invalid SportScore match detail payload.");
    }

    const innings = {
      home: normalizeInnings(envelope.data.match.cricket?.home),
      away: normalizeInnings(envelope.data.match.cricket?.away)
    };
    const summary = mapMatchSummary(envelope.data.match, slug, innings);
    if (!summary) {
      throw new UpstreamError("Invalid match identifier in SportScore detail payload.");
    }

    const detail: RealMatchDetail = {
      ...summary,
      providerMatchId:
        envelope.data.match.id !== undefined ? String(envelope.data.match.id) : null,
      innings,
      ballByBall: null,
      playingXI: null,
      scorecard: null,
      commentary: null
    };

    const entry: CacheEntry<RealMatchDetail> = {
      value: detail,
      fetchedAtMs: now(),
      providerUpdatedAt: validIsoOrNull(envelope.data.updated)
    };
    setBoundedDetailCache(slug, entry);
    return entry;
  }

  function ensureEnabled(): void {
    if (!options.enabled) {
      throw new AppError({
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        message: "Real cricket matches feed is disabled."
      });
    }
  }

  return {
    async listMatches(params = {}): Promise<RealMatchListResponse> {
      ensureEnabled();

      const limit = Math.min(SPORTSCORE_MAX_LIMIT, Math.max(1, params.limit ?? SPORTSCORE_MAX_LIMIT));
      const statusFilter = params.status;

      let entry: CacheEntry<RealMatchSummary[]>;
      let cacheStatus: CacheStatus;
      let stale = false;
      let warning: string | null = null;

      if (listCache && now() - listCache.fetchedAtMs < ttlMs) {
        entry = listCache;
        cacheStatus = "hit";
      } else {
        try {
          if (!inFlightList) {
            inFlightList = fetchMatchesFresh().finally(() => {
              inFlightList = null;
            });
          }
          entry = await inFlightList;
          cacheStatus = "miss";
        } catch (err) {
          const isLimited = err instanceof UpstreamError && err.isBudgetOrCooldown;
          const retryAfterSeconds =
            err instanceof UpstreamError && err.retryAfterSeconds !== null
              ? err.retryAfterSeconds
              : undefined;
          if (listCache) {
            entry = listCache;
            cacheStatus = "stale";
            stale = true;
            warning = isLimited
              ? "Live feed temporarily rate-limited; showing cached data."
              : "Live feed temporarily unavailable; showing cached data.";
          } else {
            throw new AppError({
              status: 503,
              code: "SERVICE_UNAVAILABLE",
              message: isLimited
                ? "Real cricket feed is temporarily rate-limited; try again shortly."
                : "Real cricket feed is temporarily unavailable.",
              retryAfterSeconds
            });
          }
        }
      }

      const filtered = statusFilter
        ? entry.value.filter((match) => match.status === statusFilter)
        : entry.value;
      const sliced = filtered.slice(0, limit);

      return {
        ...buildMeta({ entry, cacheStatus, stale, warning }),
        count: sliced.length,
        matches: sliced
      };
    },

    async getMatchDetail(
      rawIdOrSlug: string,
      detailOptions?: { startTime?: string }
    ): Promise<RealMatchDetailResponse> {
      ensureEnabled();
      const slug = parseSportScoreId(rawIdOrSlug);
      const expectedStartTime = parseOptionalStartTime(detailOptions?.startTime);

      // Guard against non-unique upstream slugs: if the caller did not specify
      // startTime and the cached list already contains multiple fixtures with
      // this slug, refuse to return an ambiguous match.
      let listExpectedStartTime = expectedStartTime;
      if (!listExpectedStartTime && listCache) {
        const matchingListRows = listCache.value.filter((item) => item.slug === slug);
        if (matchingListRows.length > 1) {
          throw new SportScoreIdentityMismatchError({
            reason: "ambiguous_slug",
            slug,
            startTime: null,
            message:
              "Match detail unavailable: multiple fixtures share this provider slug."
          });
        }
        if (matchingListRows.length === 1) {
          listExpectedStartTime = matchingListRows[0]?.startTime ?? null;
        }
      }

      const cached = detailCache.get(slug) ?? null;
      let entry: CacheEntry<RealMatchDetail>;
      let cacheStatus: CacheStatus;
      let stale = false;
      let warning: string | null = null;

      if (cached && now() - cached.fetchedAtMs < ttlMs) {
        entry = cached;
        cacheStatus = "hit";
      } else {
        try {
          let pending = inFlightDetails.get(slug);
          if (!pending) {
            pending = fetchDetailFresh(slug).finally(() => {
              inFlightDetails.delete(slug);
            });
            inFlightDetails.set(slug, pending);
          }
          entry = await pending;
          cacheStatus = "miss";
        } catch (err) {
          const isLimited = err instanceof UpstreamError && err.isBudgetOrCooldown;
          const retryAfterSeconds =
            err instanceof UpstreamError && err.retryAfterSeconds !== null
              ? err.retryAfterSeconds
              : undefined;
          if (cached) {
            entry = cached;
            cacheStatus = "stale";
            stale = true;
            warning = isLimited
              ? "Live match feed temporarily rate-limited; showing cached data."
              : "Live match feed temporarily unavailable; showing cached data.";
          } else if (err instanceof UpstreamError && err.status === 404) {
            throw new AppError({
              status: 404,
              code: "NOT_FOUND",
              message: "Real match not found."
            });
          } else {
            throw new AppError({
              status: 503,
              code: "SERVICE_UNAVAILABLE",
              message: isLimited
                ? "Real cricket feed is temporarily rate-limited; try again shortly."
                : "Real cricket feed is temporarily unavailable.",
              retryAfterSeconds
            });
          }
        }
      }

      if (listExpectedStartTime && !startTimesMatch(listExpectedStartTime, entry.value.startTime)) {
        throw new SportScoreIdentityMismatchError({
          reason: "slug_collision",
          slug,
          startTime: listExpectedStartTime,
          message:
            "Match detail unavailable: the provider returned a different fixture for this slug."
        });
      }

      return {
        ...buildMeta({ entry, cacheStatus, stale, warning }),
        match: entry.value
      };
    },

    getStatus(): SportScoreClientStatus {
      const currentMs = now();
      const cooldownActive = currentMs < cooldownUntilMs;
      return {
        enabled: options.enabled,
        requestsUsed24h: pruneAndCountRequests24h(currentMs),
        requestBudget24h: maxRequestsPerDay,
        cooldownActive,
        retryAfterSeconds: cooldownActive
          ? Math.max(1, Math.ceil((cooldownUntilMs - currentMs) / 1000))
          : null,
        listCached: listCache !== null,
        detailCacheSize: detailCache.size,
        maxDetailCache
      };
    }
  };
}
