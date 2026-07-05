import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: "Ошибка валидации", details: err.flatten() });
    return;
  }
  if (err instanceof Error) {
    console.error(err);
    res.status(500).json({
      error: process.env.NODE_ENV === "production" ? "Внутренняя ошибка сервера" : err.message,
    });
    return;
  }
  res.status(500).json({ error: "Внутренняя ошибка сервера" });
}
