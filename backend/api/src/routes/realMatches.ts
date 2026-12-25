import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../domain/types.js";
import {
  RealMatchStatusSchema,
  SPORTSCORE_ATTRIBUTION,
  SPORTSCORE_MAX_LIMIT,
  SPORTSCORE_PROVIDER_NAME,
  SportScoreIdentityMismatchError,
  type SportScoreClient
} from "../providers/sportscore.js";
import type { RateLimiter } from "../store/types.js";
import { normalizeClientIp } from "./auth.js";
import { asyncHandler, parseSchema } from "./helpers.js";

const DEFAULT_WINDOW_SECONDS = 60;
const DEFAULT_REAL_MATCHES_LIMIT = 60;

const RealMatchesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(SPORTSCORE_MAX_LIMIT).default(SPORTSCORE_MAX_LIMIT),
  status: RealMatchStatusSchema.optional()
});

const RealMatchDetailQuerySchema = z.object({
  startTime: z.string().trim().min(1).max(64).optional()
});

function createIpRateLimitMiddleware(params: {
  rateLimiter?: RateLimiter;
  scope: "list" | "detail";
  limit: number;
  windowSeconds: number;
}): RequestHandler {
  const { rateLimiter, scope, limit, windowSeconds } = params;
  if (!rateLimiter) {
    return (_req, _res, next) => next();
  }
  return asyncHandler(async (req, _res, next) => {
    const ip = normalizeClientIp(req.ip);
    try {
      const result = await rateLimiter.consume({
        key: `real-matches:${scope}:${ip}`,
        limit,
        windowSeconds
      });
      if (!result.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many real-match requests. Please slow down.",
          retryAfterSeconds: result.retryAfterSeconds
        });
      }
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      console.warn(
        `Real-matches rate limiter unavailable (${scope}):`,
        err instanceof Error ? err.message : "unknown error"
      );
    }
    next();
  });
}

export function createRealMatchesRouter(params: {
  sportScoreClient: SportScoreClient;
  rateLimiter?: RateLimiter;
  rateLimitPerMinute?: number;
}): Router {
  const { sportScoreClient, rateLimiter } = params;
  const limitPerMinute = params.rateLimitPerMinute ?? DEFAULT_REAL_MATCHES_LIMIT;
  const router = Router();

  const limitList = createIpRateLimitMiddleware({
    rateLimiter,
    scope: "list",
    limit: limitPerMinute,
    windowSeconds: DEFAULT_WINDOW_SECONDS
  });
  const limitDetail = createIpRateLimitMiddleware({
    rateLimiter,
    scope: "detail",
    limit: limitPerMinute,
    windowSeconds: DEFAULT_WINDOW_SECONDS
  });

  router.get(
    "/real-matches",
    limitList,
    asyncHandler(async (req, res) => {
      const query = parseSchema(RealMatchesQuerySchema, req.query);
      const data = await sportScoreClient.listMatches({
        limit: query.limit,
        status: query.status
      });
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      res.status(200).json(data);
    })
  );

  router.get(
    "/real-matches/:id",
    limitDetail,
    asyncHandler(async (req, res) => {
      const rawId = req.params.id ?? "";
      const query = parseSchema(RealMatchDetailQuerySchema, req.query);
      try {
        const data = await sportScoreClient.getMatchDetail(rawId, {
          startTime: query.startTime
        });
        res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        res.status(200).json(data);
      } catch (err) {
        if (err instanceof SportScoreIdentityMismatchError) {
          res.setHeader("Cache-Control", "no-store");
          res.status(err.status).json({
            error: {
              code: err.code,
              message: err.message
            },
            source: SPORTSCORE_PROVIDER_NAME,
            readOnly: true,
            attribution: SPORTSCORE_ATTRIBUTION,
            reason: err.reason,
            requested: err.requested
          });
          return;
        }
        throw err;
      }
    })
  );

  return router;
}
