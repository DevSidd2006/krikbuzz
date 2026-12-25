import type { z } from "zod";
import { buildRealMatchDetailPath } from "./realMatches";
import {
  ApiErrorEnvelopeSchema,
  AskResponseSchema,
  AuthResponseSchema,
  BallsResponseSchema,
  ChatListResponseSchema,
  ChatPostResponseSchema,
  CreatePredictionResponseSchema,
  LeaderboardResponseSchema,
  MatchDetailResponseSchema,
  MatchesResponseSchema,
  MeResponseSchema,
  PredictionsResponseSchema,
  RealMatchDetailResponseSchema,
  RealMatchesResponseSchema,
  SummaryResponseSchema,
  type DismissalType,
  type ExtrasType,
  type LeaderboardScope,
  type PredictionBucket,
  type RealMatchStatus
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/+$/, "") ?? "/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    retryAfterSeconds?: number | null;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
  }
}

interface RequestOptions<S extends z.ZodTypeAny> {
  path: string;
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  token?: string | null;
  schema: S;
  signal?: AbortSignal;
}

async function requestJson<S extends z.ZodTypeAny>(options: RequestOptions<S>): Promise<z.infer<S>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers["Authorization"] = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${options.path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Cannot reach the match server. Check that the API is running."
    });
  }

  const raw: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event("kb:auth-unauthorized"));
    }
    const parsedErr = ApiErrorEnvelopeSchema.safeParse(raw);
    const retryHeader = response.headers.get("Retry-After");
    const retryAfter = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;
    if (parsedErr.success) {
      throw new ApiClientError({
        status: response.status,
        code: parsedErr.data.error.code,
        message: parsedErr.data.error.message,
        retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : null
      });
    }
    throw new ApiClientError({
      status: response.status,
      code: "HTTP_ERROR",
      message: `Request failed with status ${response.status}.`,
      retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : null
    });
  }

  const parsed = options.schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiClientError({
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "Server returned an unexpected data format."
    });
  }
  return parsed.data;
}

export const api = {
  signup(body: { email: string; password: string; name: string }) {
    return requestJson({
      path: "/auth/signup",
      method: "POST",
      body,
      schema: AuthResponseSchema
    });
  },
  login(body: { email: string; password: string }) {
    return requestJson({
      path: "/auth/login",
      method: "POST",
      body,
      schema: AuthResponseSchema
    });
  },
  me(token: string) {
    return requestJson({
      path: "/auth/me",
      token,
      schema: MeResponseSchema
    });
  },
  listMatches(signal?: AbortSignal) {
    return requestJson({
      path: "/matches",
      schema: MatchesResponseSchema,
      signal
    });
  },
  getMatch(matchId: string, signal?: AbortSignal) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}`,
      schema: MatchDetailResponseSchema,
      signal
    });
  },
  getBalls(matchId: string, since = 0, limit = 500, signal?: AbortSignal) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`,
      schema: BallsResponseSchema,
      signal
    });
  },
  getPredictions(matchId: string, token?: string | null, signal?: AbortSignal) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/predictions`,
      token,
      schema: PredictionsResponseSchema,
      signal
    });
  },
  createPrediction(
    matchId: string,
    body: { innings: 1 | 2; over: number; bucket: PredictionBucket },
    token: string
  ) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/predictions`,
      method: "POST",
      body,
      token,
      schema: CreatePredictionResponseSchema
    });
  },
  getLeaderboard(
    matchId: string,
    params: { scope: LeaderboardScope; innings?: 1 | 2; limit?: number },
    token?: string | null,
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({ scope: params.scope });
    if (params.innings) qs.set("innings", String(params.innings));
    if (params.limit) qs.set("limit", String(params.limit));
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/leaderboard?${qs.toString()}`,
      token,
      schema: LeaderboardResponseSchema,
      signal
    });
  },
  listChat(matchId: string, limit = 50, signal?: AbortSignal) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
      schema: ChatListResponseSchema,
      signal
    });
  },
  postChat(matchId: string, text: string, token: string) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/chat`,
      method: "POST",
      body: { text },
      token,
      schema: ChatPostResponseSchema
    });
  },
  askMatch(matchId: string, question: string, token?: string | null) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/ask`,
      method: "POST",
      body: { question },
      token,
      schema: AskResponseSchema
    });
  },
  getSummaries(matchId: string, signal?: AbortSignal) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/summary`,
      schema: SummaryResponseSchema,
      signal
    });
  },
  getRealMatches(
    params?: { limit?: number; status?: RealMatchStatus },
    signal?: AbortSignal
  ) {
    const search = new URLSearchParams();
    if (params?.limit !== undefined) {
      search.set("limit", String(params.limit));
    }
    if (params?.status) {
      search.set("status", params.status);
    }
    const qs = search.toString();
    return requestJson({
      path: `/real-matches${qs ? `?${qs}` : ""}`,
      schema: RealMatchesResponseSchema,
      signal
    });
  },
  getRealMatch(id: string, startTime?: string | null, signal?: AbortSignal) {
    return requestJson({
      path: buildRealMatchDetailPath(id, startTime ?? null),
      schema: RealMatchDetailResponseSchema,
      signal
    });
  },
  simulateBall(
    matchId: string,
    body: {
      runsBatter?: number;
      extrasType?: ExtrasType;
      runsExtras?: number;
      isWicket?: boolean;
      dismissalType?: DismissalType;
      reset?: boolean;
    },
    token: string
  ) {
    return requestJson({
      path: `/matches/${encodeURIComponent(matchId)}/simulate`,
      method: "POST",
      body,
      token,
      schema: MatchDetailResponseSchema.partial().passthrough()
    });
  }
};
