import crypto from "node:crypto";
import { promisify } from "node:util";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, UserRoleSchema, type PublicUser, type UserRole } from "../domain/types.js";
import type { ApiStore } from "../store/types.js";

const scryptAsync = promisify(crypto.scrypt);

const JwtClaimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  role: UserRoleSchema
});

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function signToken(user: PublicUser, config: AppConfig): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"] }
  );
}

export function verifyToken(token: string, config: AppConfig): PublicUser {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    const claims = JwtClaimsSchema.parse(decoded);
    return {
      id: claims.sub,
      email: claims.email,
      name: claims.name,
      role: claims.role
    };
  } catch {
    throw new AppError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid or expired bearer token."
    });
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export function optionalAuth(config: AppConfig) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      next();
      return;
    }
    try {
      req.authUser = verifyToken(token, config);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(config: AppConfig) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      next(
        new AppError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Authorization bearer token is required."
        })
      );
      return;
    }
    try {
      req.authUser = verifyToken(token, config);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(role: UserRole) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      next(
        new AppError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Authorization bearer token is required."
        })
      );
      return;
    }
    if (req.authUser.role !== role) {
      next(
        new AppError({
          status: 403,
          code: "FORBIDDEN",
          message: `This endpoint requires the ${role} role.`
        })
      );
      return;
    }
    next();
  };
}

export function requireCurrentRole(store: ApiStore, role: UserRole) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const authUser = req.authUser;
    if (!authUser) {
      next(
        new AppError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Authorization bearer token is required."
        })
      );
      return;
    }
    store
      .findUserById(authUser.id)
      .then((user) => {
        if (!user) {
          next(
            new AppError({
              status: 401,
              code: "UNAUTHORIZED",
              message: "Account no longer exists."
            })
          );
          return;
        }
        if (user.role !== role) {
          next(
            new AppError({
              status: 403,
              code: "FORBIDDEN",
              message: `This endpoint requires the ${role} role.`
            })
          );
          return;
        }
        next();
      })
      .catch(next);
  };
}
