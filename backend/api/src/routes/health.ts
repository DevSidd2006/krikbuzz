import { Router } from "express";
import type { ApiStore } from "../store/types.js";
import { asyncHandler } from "./helpers.js";

export function createHealthRouter(store: ApiStore): Router {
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

  return router;
}
