import { Router } from "express";
import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { optionalAuth, type AuthenticatedRequest } from "../auth/security.js";
import type { AppConfig } from "../config.js";
import { buildMatchFacts } from "../domain/ask.js";
import { AppError, AskBodySchema } from "../domain/types.js";
import type { ApiStore, RateLimiter } from "../store/types.js";
import { asyncHandler, getMatchIdParam, parseSchema } from "./helpers.js";

const SummaryQuerySchema = z.object({
  cycle: z.coerce.number().int().min(1).optional(),
  innings: z.coerce.number().int().min(1).max(2).optional()
});

export function createAskRouter(params: {
  store: ApiStore;
  rateLimiter: RateLimiter;
  aiProvider: AiProvider;
  config: AppConfig;
}): Router {
  const { store, rateLimiter, aiProvider, config } = params;
  const router = Router();

  router.post(
    "/matches/:id/ask",
    optionalAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const matchId = getMatchIdParam(req);
      const body = parseSchema(AskBodySchema, req.body);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const actorKey = req.authUser?.id ?? req.ip ?? "anon";
      const limitCheck = await rateLimiter.consume({
        key: `ask:${actorKey}`,
        limit: 20,
        windowSeconds: 60
      });
      if (!limitCheck.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many AI questions. Please try again shortly.",
          retryAfterSeconds: limitCheck.retryAfterSeconds
        });
      }

      const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
      const facts = buildMatchFacts(match, cycleBalls);
      const resolution = await aiProvider.answerMatchQuestion(body.question, facts);

      res.status(200).json({
        answer: resolution.answer,
        grounded: resolution.grounded,
        asOfSeq: facts.asOfSeq
      });
    })
  );

  router.get(
    "/matches/:id/summary",
    asyncHandler(async (req, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      const query = parseSchema(SummaryQuerySchema, req.query);
      const availableCycles = await store.listSummaryCycles(matchId);
      // Without ?cycle=, serve the newest cycle that has summaries. Completed
      // summaries stay visible after the demo auto-resets, and the cycle fields
      // below make it explicit that they belong to an earlier cycle.
      const cycle = query.cycle ?? availableCycles[availableCycles.length - 1] ?? match.cycle;
      const summaries = await store.getInningsSummaries({
        matchId: match.id,
        cycle,
        innings: query.innings as 1 | 2 | undefined
      });
      res.status(200).json({
        matchId: match.id,
        cycle,
        currentCycle: match.cycle,
        isCurrentCycle: cycle === match.cycle,
        availableCycles,
        summaries
      });
    })
  );

  return router;
}
