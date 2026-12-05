import { Request, Response, NextFunction } from "express";

interface TokenBucket {
  tokens: number;
  lastRefill: number;
}

const MAX_TRACKED_BUCKETS = 5_000;
const buckets = new Map<string, TokenBucket>();

function pruneExpiredBuckets(now: number, refillMs: number): void {
  if (buckets.size < MAX_TRACKED_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (now - bucket.lastRefill > refillMs) {
      buckets.delete(key);
    }
  }
}

/**
 * In-memory token bucket rate limiter with bounded bucket eviction.
 * @param maxTokens  Max requests in the window
 * @param refillMs   Window in milliseconds
 */
export function rateLimit(maxTokens: number, refillMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const userId = (req as Request & { userId?: string }).userId ?? req.ip ?? "anon";
    const now = Date.now();
    pruneExpiredBuckets(now, refillMs);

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
    res.setHeader("X-RateLimit-Remaining", String(bucket.tokens));
    next();
  };
}
