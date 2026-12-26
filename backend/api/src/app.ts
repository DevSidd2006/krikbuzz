import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type { AiProvider } from "./ai/provider.js";
import type { AppConfig } from "./config.js";
import { AppError } from "./domain/types.js";
import { createAskRouter } from "./routes/ask.js";
import { createAuthRouter } from "./routes/auth.js";
import { createChatRouter } from "./routes/chat.js";
import { createHealthRouter } from "./routes/health.js";
import { createMatchesRouter } from "./routes/matches.js";
import { createSportScoreClient, type SportScoreClient } from "./providers/sportscore.js";
import { createPredictionsRouter } from "./routes/predictions.js";
import { createPushRouter } from "./routes/push.js";
import { createRealMatchesRouter } from "./routes/realMatches.js";
import type { ApiStore, RateLimiter, RealtimeBus } from "./store/types.js";

export function createApp(deps: {
  config: AppConfig;
  store: ApiStore;
  bus: RealtimeBus;
  rateLimiter: RateLimiter;
  aiProvider: AiProvider;
  sportScoreClient?: SportScoreClient;
}): express.Express {
  const { config, store, bus, rateLimiter, aiProvider } = deps;
  const sportScoreClient =
    deps.sportScoreClient ??
    createSportScoreClient({
      enabled: config.sportScoreEnabled,
      timeoutMs: config.sportScoreTimeoutMs,
      cacheTtlMs: config.sportScoreCacheTtlMs,
      maxDetailCache: config.sportScoreMaxDetailCache,
      maxRequestsPerDay: config.sportScoreMaxRequestsPerDay
    });
  const app = express();

  app.set("trust proxy", config.trustProxyHops);

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin === "*" ? true : config.corsOrigin.split(",").map((s) => s.trim())
    })
  );
  app.use(express.json({ limit: "64kb" }));

  app.use("/api", createHealthRouter(store, { sportScoreClient }));
  app.use("/api", createAuthRouter({ store, config, rateLimiter }));
  app.use("/api", createMatchesRouter({ store, bus, aiProvider, config }));
  app.use("/api", createRealMatchesRouter({ sportScoreClient, rateLimiter }));
  app.use("/api", createPredictionsRouter({ store, bus, config }));
  app.use("/api", createChatRouter({ store, bus, rateLimiter, aiProvider, config }));
  app.use("/api", createAskRouter({ store, rateLimiter, aiProvider, config }));
  app.use("/api", createPushRouter({ store, config }));

  app.use((_req, _res, next) => {
    next(
      new AppError({
        status: 404,
        code: "NOT_FOUND",
        message: "Route not found."
      })
    );
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      if (err.retryAfterSeconds !== undefined) {
        res.setHeader("Retry-After", String(err.retryAfterSeconds));
      }
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message
        }
      });
      return;
    }

    if (err instanceof URIError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Malformed URL encoding."
        }
      });
      return;
    }

    if (typeof err === "object" && err !== null && "type" in err) {
      const errorType = (err as { type?: unknown }).type;
      if (errorType === "entity.parse.failed") {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Malformed JSON request body."
          }
        });
        return;
      }
      if (errorType === "entity.too.large") {
        res.status(413).json({
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: "Request body is too large."
          }
        });
        return;
      }
    }

    console.error("Unhandled API error:", err);
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error."
      }
    });
  });

  return app;
}
