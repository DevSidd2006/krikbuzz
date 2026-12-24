import { Router } from "express";
import { optionalAuth, type AuthenticatedRequest } from "../auth/security.js";
import type { AppConfig } from "../config.js";
import {
  AppError,
  PushSubscribeBodySchema,
  PushUnsubscribeBodySchema
} from "../domain/types.js";
import type { ApiStore } from "../store/types.js";
import { asyncHandler, parseSchema } from "./helpers.js";

export function createPushRouter(params: {
  store: ApiStore;
  config: AppConfig;
}): Router {
  const { store, config } = params;
  const router = Router();

  router.post(
    "/push/subscribe",
    optionalAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = parseSchema(PushSubscribeBodySchema, req.body);
      const match = await store.getMatch(body.matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      await store.upsertPushSubscription({
        matchId: body.matchId,
        userId: req.authUser?.id ?? null,
        endpoint: body.subscription.endpoint,
        p256dh: body.subscription.keys.p256dh,
        auth: body.subscription.keys.auth
      });
      res.status(201).json({ subscribed: true });
    })
  );

  router.delete(
    "/push/subscribe",
    asyncHandler(async (req, res) => {
      const body = parseSchema(PushUnsubscribeBodySchema, req.body);
      await store.deletePushSubscription(body.endpoint);
      res.status(200).json({ subscribed: false });
    })
  );

  return router;
}
