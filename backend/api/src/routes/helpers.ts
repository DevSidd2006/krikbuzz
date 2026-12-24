import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { AppError } from "../domain/types.js";

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

export function parseSchema<T>(schema: ZodType<T, ZodTypeDef, unknown>, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (err) {
    if (err instanceof ZodError) {
      const detail = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      throw new AppError({
        status: 400,
        code: "VALIDATION_ERROR",
        message: detail || "Invalid request payload."
      });
    }
    throw err;
  }
}

export function getMatchIdParam(req: Request): string {
  const id = req.params.id;
  if (!id || id.trim().length === 0) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Match id parameter is required."
    });
  }
  return id.trim();
}
