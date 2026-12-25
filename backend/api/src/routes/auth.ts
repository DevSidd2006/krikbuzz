import { Router, type Request, type RequestHandler } from "express";
import {
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest
} from "../auth/security.js";
import type { AppConfig } from "../config.js";
import { AppError, LoginBodySchema, SignupBodySchema } from "../domain/types.js";
import type { ApiStore, RateLimitResult, RateLimiter } from "../store/types.js";
import { asyncHandler, parseSchema } from "./helpers.js";

const DEFAULT_WINDOW_SECONDS = 60;
const DEFAULT_SIGNUP_LIMIT = 10;
const DEFAULT_LOGIN_LIMIT = 10;
const DEFAULT_ME_LIMIT = 60;
const MAX_FALLBACK_KEYS = 10_000;

// Well-formed scrypt hash used to keep password verification timing uniform
// when the email does not exist, so login cannot enumerate accounts by latency.
const DUMMY_PASSWORD_HASH = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;

export interface AuthRateLimitOptions {
  signupLimit?: number;
  loginLimit?: number;
  meLimit?: number;
  windowSeconds?: number;
}

class BoundedIpRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  async consume(params: {
    key: string;
    limit: number;
    windowSeconds: number;
    dryRun?: boolean;
  }): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = params.windowSeconds * 1000;
    const cutoff = now - windowMs;
    const existing = this.buckets.get(params.key);
    const active = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (active.length >= params.limit) {
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.setBucket(params.key, active);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    if (!params.dryRun) {
      active.push(now);
      this.setBucket(params.key, active);
    } else if (existing && active.length === 0) {
      this.buckets.delete(params.key);
    }

    return {
      allowed: true,
      remaining: Math.max(0, params.limit - active.length),
      retryAfterSeconds: 0
    };
  }

  private setBucket(key: string, timestamps: number[]): void {
    if (this.buckets.has(key)) {
      this.buckets.delete(key);
    } else if (this.buckets.size >= MAX_FALLBACK_KEYS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
    this.buckets.set(key, timestamps);
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = rawIp?.trim() ?? "";
  if (!trimmed) {
    return "unknown";
  }
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

function getClientIp(req: Request): string {
  // Rely on Express req.ip (ignores spoofable X-Forwarded-For unless trust proxy is configured)
  return normalizeClientIp(req.ip ?? req.socket?.remoteAddress);
}

export function createAuthRouter(params: {
  store: ApiStore;
  config: AppConfig;
  rateLimiter?: RateLimiter;
  rateLimitOptions?: AuthRateLimitOptions;
}): Router {
  const { store, config, rateLimiter, rateLimitOptions } = params;
  const fallbackLimiter = new BoundedIpRateLimiter();
  const windowSeconds = rateLimitOptions?.windowSeconds ?? DEFAULT_WINDOW_SECONDS;
  const signupLimit = rateLimitOptions?.signupLimit ?? DEFAULT_SIGNUP_LIMIT;
  const loginLimit = rateLimitOptions?.loginLimit ?? DEFAULT_LOGIN_LIMIT;
  const meLimit = rateLimitOptions?.meLimit ?? DEFAULT_ME_LIMIT;
  const router = Router();

  const limitByIp = (scope: string, limit: number, message: string): RequestHandler => {
    return asyncHandler(async (req, _res, next) => {
      const ip = getClientIp(req);
      const key = `auth:${scope}:${ip}`;
      let check: RateLimitResult;
      if (rateLimiter) {
        try {
          check = await rateLimiter.consume({ key, limit, windowSeconds });
        } catch (err) {
          console.error(
            "Auth rate limiter fallback triggered:",
            err instanceof Error ? err.message : err
          );
          check = await fallbackLimiter.consume({ key, limit, windowSeconds });
        }
      } else {
        check = await fallbackLimiter.consume({ key, limit, windowSeconds });
      }

      if (!check.allowed) {
        throw new AppError({
          status: 429,
          code: "RATE_LIMITED",
          message,
          retryAfterSeconds: check.retryAfterSeconds
        });
      }
      next();
    });
  };

  router.post(
    "/auth/signup",
    limitByIp("signup", signupLimit, "Too many signup attempts from this IP. Please try again later."),
    asyncHandler(async (req, res) => {
      const body = parseSchema(SignupBodySchema, req.body);
      const passwordHash = await hashPassword(body.password);
      // Role is always forced to "fan" on the server
      const user = await store.createUser({
        email: body.email.toLowerCase(),
        name: body.name,
        passwordHash,
        role: "fan"
      });
      const token = signToken(user, config);
      res.status(201).json({ token, user });
    })
  );

  router.post(
    "/auth/login",
    limitByIp("login", loginLimit, "Too many login attempts from this IP. Please try again later."),
    asyncHandler(async (req, res) => {
      const body = parseSchema(LoginBodySchema, req.body);
      const stored = await store.findUserByEmail(body.email.toLowerCase());
      const valid = await verifyPassword(body.password, stored?.passwordHash ?? DUMMY_PASSWORD_HASH);
      if (!stored || !valid) {
        throw new AppError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Invalid email or password."
        });
      }
      const user = {
        id: stored.id,
        email: stored.email,
        name: stored.name,
        role: stored.role
      };
      const token = signToken(user, config);
      res.status(200).json({ token, user });
    })
  );

  router.get(
    "/auth/me",
    limitByIp("me", meLimit, "Too many auth profile requests from this IP. Please try again later."),
    requireAuth(config),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const authUser = req.authUser!;
      const user = (await store.findUserById(authUser.id)) ?? authUser;
      res.status(200).json({ user });
    })
  );

  return router;
}
