import { Router } from "express";
import { z } from "zod";
import {
  optionalAuth,
  requireAuth,
  type AuthenticatedRequest
} from "../auth/security.js";
import type { AppConfig } from "../config.js";
import { computeInningsState } from "../domain/cricket.js";
import {
  assertOverOpenForPrediction,
  getNextOpenPredictionOver
} from "../domain/predictions.js";
import { AppError, PredictionBodySchema } from "../domain/types.js";
import type { ApiStore, RealtimeBus } from "../store/types.js";
import { asyncHandler, getMatchIdParam, parseSchema } from "./helpers.js";

const LeaderboardQuerySchema = z.object({
  scope: z.enum(["match", "innings", "all"]).default("match"),
  innings: z.coerce.number().int().min(1).max(2).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

export function createPredictionsRouter(params: {
  store: ApiStore;
  bus: RealtimeBus;
  config: AppConfig;
}): Router {
  const { store, bus, config } = params;
  const router = Router();

  router.post(
    "/matches/:id/predictions",
    requireAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const matchId = getMatchIdParam(req);
      const body = parseSchema(PredictionBodySchema, req.body);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
      const requestedInnings = body.innings as 1 | 2;
      const inningsState = computeInningsState({
        match,
        innings: requestedInnings,
        cycleBalls
      });

      assertOverOpenForPrediction({
        match,
        inningsState,
        cycleBalls,
        requestedInnings,
        requestedOver: body.over
      });

      const prediction = await store.createPrediction({
        matchId: match.id,
        cycle: match.cycle,
        userId: req.authUser!.id,
        innings: requestedInnings,
        over: body.over,
        bucket: body.bucket
      });

      try {
        await bus.publish(match.id, {
          type: "prediction_update",
          matchId: match.id,
          innings: requestedInnings,
          over: body.over,
          status: "open",
          actualRuns: null,
          actualBucket: null
        });
      } catch {
        // The prediction was committed; a realtime outage must not turn success into a retry.
      }

      res.status(201).json({ prediction });
    })
  );

  router.get(
    "/matches/:id/predictions",
    optionalAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
      const activeState = computeInningsState({
        match,
        innings: match.currentInnings,
        cycleBalls
      });
      const openOverMeta = getNextOpenPredictionOver({
        match,
        inningsState: activeState,
        cycleBalls
      });

      let openOver: {
        innings: 1 | 2;
        over: number;
        locksOnBall: string;
        totalPicks: number;
        distribution: { "0-5": number; "6-10": number; "11+": number };
      } | null = null;

      if (openOverMeta) {
        const dist = await store.getOverBucketDistribution({
          matchId: match.id,
          cycle: match.cycle,
          innings: openOverMeta.innings,
          over: openOverMeta.over
        });
        const pct = (count: number) =>
          dist.totalPicks === 0 ? 0 : Math.round((count * 100) / dist.totalPicks);
        openOver = {
          ...openOverMeta,
          totalPicks: dist.totalPicks,
          distribution: {
            "0-5": pct(dist.counts["0-5"]),
            "6-10": pct(dist.counts["6-10"]),
            "11+": pct(dist.counts["11+"])
          }
        };
      }

      const myPredictions = req.authUser
        ? await store.getUserPredictions({
            matchId: match.id,
            cycle: match.cycle,
            userId: req.authUser.id
          })
        : [];

      res.status(200).json({
        matchId: match.id,
        openOver,
        myPredictions
      });
    })
  );

  router.get(
    "/matches/:id/leaderboard",
    optionalAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      const query = parseSchema(LeaderboardQuerySchema, req.query);
      const result = await store.getLeaderboard({
        matchId: match.id,
        scope: query.scope,
        innings: query.innings as 1 | 2 | undefined,
        limit: query.limit,
        currentUserId: req.authUser?.id
      });
      res.status(200).json({
        matchId: match.id,
        scope: query.scope,
        entries: result.entries,
        currentUser: result.currentUser
      });
    })
  );

  return router;
}
