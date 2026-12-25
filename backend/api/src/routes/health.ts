import { Router } from "express";
import type { SportScoreClient } from "../providers/sportscore.js";
import type { ApiStore } from "../store/types.js";
import { asyncHandler } from "./helpers.js";

export function createHealthRouter(
  store: ApiStore,
  options?: { sportScoreClient?: SportScoreClient }
): Router {
  const router = Router();

  router.get(
    "/health",
    asyncHandler(async (_req, res) => {
      const ok = await store.healthCheck();
      if (!ok) {
        res.status(503).json({
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Database health check failed."
          }
        });
        return;
      }
      res.status(200).json({ status: "ok" });
    })
  );

  router.get(
    "/ready",
    asyncHandler(async (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const dbOk = await store.healthCheck();
      const sportscore = options?.sportScoreClient?.getStatus() ?? null;
      if (!dbOk) {
        res.status(503).json({
          status: "not_ready",
          checks: {
            database: "error",
            sportscore
          }
        });
        return;
      }
      res.status(200).json({
        status: "ready",
        checks: {
          database: "ok",
          sportscore
        }
      });
    })
  );

  return router;
}
