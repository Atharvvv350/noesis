import { Request, Response, NextFunction } from "express";

interface TokenBucket {
  tokens: number;
  lastRefill: number;
}

const buckets = new Map<string, TokenBucket>();

/**
 * Simple in-memory token bucket rate limiter.
 * @param maxTokens  Max requests in the window
 * @param refillMs   Window in milliseconds
 */
export function rateLimit(maxTokens: number, refillMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const userId = (req as Request & { userId?: string }).userId ?? req.ip ?? "anon";
    const now = Date.now();
    let bucket = buckets.get(userId);

    if (!bucket || now - bucket.lastRefill > refillMs) {
      bucket = { tokens: maxTokens, lastRefill: now };
      buckets.set(userId, bucket);
    }

    if (bucket.tokens <= 0) {
      res.status(429).json({ error: "Rate limit exceeded. Please wait before retrying." });
      return;
    }

    bucket.tokens -= 1;
    next();
  };
}
