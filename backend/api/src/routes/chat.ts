import { Router } from "express";
import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { requireAuth, type AuthenticatedRequest } from "../auth/security.js";
import type { AppConfig } from "../config.js";
import { AppError, ChatBodySchema } from "../domain/types.js";
import type { ApiStore, RateLimiter, RealtimeBus } from "../store/types.js";
import { asyncHandler, getMatchIdParam, parseSchema } from "./helpers.js";

const ChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().datetime().optional()
});

export function createChatRouter(params: {
  store: ApiStore;
  bus: RealtimeBus;
  rateLimiter: RateLimiter;
  aiProvider: AiProvider;
  config: AppConfig;
}): Router {
  const { store, bus, rateLimiter, aiProvider, config } = params;
  const router = Router();

  router.post(
    "/matches/:id/chat",
    requireAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const matchId = getMatchIdParam(req);
      const body = parseSchema(ChatBodySchema, req.body);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const authUser = req.authUser!;
      const preCheck = await rateLimiter.consume({
        key: `chat:${authUser.id}`,
        limit: 5,
        windowSeconds: 10,
        dryRun: true
      });
      if (!preCheck.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Rate limit exceeded. Maximum 5 messages every 10 seconds.",
          retryAfterSeconds: preCheck.retryAfterSeconds
        });
      }

      const moderationBurst = await rateLimiter.consume({
        key: `chat-mod:${authUser.id}`,
        limit: 20,
        windowSeconds: 10
      });
      if (!moderationBurst.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many chat attempts. Please wait a few seconds.",
          retryAfterSeconds: moderationBurst.retryAfterSeconds
        });
      }

      const moderation = await aiProvider.moderateChat(body.text);
      if (!moderation.allowed) {
        throw new AppError({
          status: 422,
          code: "MODERATION_BLOCKED",
          message: moderation.reason ?? "Message blocked by moderation."
        });
      }

      const limitCheck = await rateLimiter.consume({
        key: `chat:${authUser.id}`,
        limit: 5,
        windowSeconds: 10
      });
      if (!limitCheck.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message: "Rate limit exceeded. Maximum 5 messages every 10 seconds.",
          retryAfterSeconds: limitCheck.retryAfterSeconds
        });
      }

      const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
      const lastBall =
        cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] ?? null : null;

      const message = await store.createChatMessage({
        matchId: match.id,
        userId: authUser.id,
        userName: authUser.name,
        text: body.text,
        overDisplay: lastBall?.overDisplay ?? null
      });

      await bus.publish(match.id, {
        type: "chat",
        matchId: match.id,
        message
      });

      res.status(201).json({ message });
    })
  );

  router.get(
    "/matches/:id/chat",
    asyncHandler(async (req, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      const query = parseSchema(ChatQuerySchema, req.query);
      const messages = await store.listChatMessages({
        matchId: match.id,
        limit: query.limit,
        before: query.before
      });
      res.status(200).json({ matchId: match.id, messages });
    })
  );

  return router;
}
