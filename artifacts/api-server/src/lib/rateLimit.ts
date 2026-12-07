import crypto from "crypto";
import { Request, Response, NextFunction } from "express";

interface TokenBucket {
  tokens: number;
  lastRefill: number;
}

interface ApiKeyWindow {
  requests: number;
  tokensUsed: number;
  windowStart: number;
}

const MAX_TRACKED_BUCKETS = 5_000;
const buckets = new Map<string, TokenBucket>();
const apiKeyWindows = new Map<string, ApiKeyWindow>();

const DEFAULT_API_KEY_RPM_LIMIT = parsePositiveIntEnv("AI_KEY_RPM_LIMIT", 12);
const DEFAULT_API_KEY_TPM_LIMIT = parsePositiveIntEnv("AI_KEY_TPM_LIMIT", 100_000);
const API_KEY_WINDOW_MS = 60_000;

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function pruneExpiredBuckets<T extends { lastRefill?: number; windowStart?: number }>(
  map: Map<string, T>,
  now: number,
  windowMs: number,
): void {
  if (map.size < MAX_TRACKED_BUCKETS) return;
  for (const [key, entry] of map) {
    const stamp = entry.lastRefill ?? entry.windowStart ?? 0;
    if (now - stamp > windowMs) {
      map.delete(key);
    }
  }
}

export class ApiKeyRateLimitError extends Error {
  readonly status = 429;
  readonly code: "RATE_LIMIT_EXCEEDED" | "TOKEN_LIMIT_EXCEEDED";
  readonly retryAfterSeconds: number;
  readonly limitType: "rpm" | "tpm";

  constructor(params: {
    limitType: "rpm" | "tpm";
    retryAfterSeconds: number;
    message: string;
  }) {
    super(params.message);
    this.name = "ApiKeyRateLimitError";
    this.limitType = params.limitType;
    this.code = params.limitType === "tpm" ? "TOKEN_LIMIT_EXCEEDED" : "RATE_LIMIT_EXCEEDED";
    this.retryAfterSeconds = Math.max(1, params.retryAfterSeconds);
  }
}

export function hashApiKeyId(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey.trim()).digest("hex").slice(0, 24);
}

/** Rough token estimate (~4 chars per token) for pre-flight TPM enforcement. */
export function estimateTextTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export interface ApiKeyBudgetReceipt {
  keyId: string;
  reservedTokens: number;
  limitRpm: number;
  remainingRpm: number;
  limitTpm: number;
  remainingTpm: number;
  resetInSeconds: number;
}

/**
 * Enforce per-API-key request-per-minute (RPM) and token-per-minute (TPM) limits
 * before sending a request to an external LLM provider.
 */
export function consumeApiKeyBudget(params: {
  apiKey: string;
  provider: string;
  estimatedInputTokens: number;
  reservedOutputTokens: number;
  countTowardsRpm?: boolean;
}): ApiKeyBudgetReceipt {
  const now = Date.now();
  pruneExpiredBuckets(apiKeyWindows, now, API_KEY_WINDOW_MS);

  const keyId = `${params.provider}:${hashApiKeyId(params.apiKey)}`;
  const limitRpm = DEFAULT_API_KEY_RPM_LIMIT;
  const limitTpm = DEFAULT_API_KEY_TPM_LIMIT;
  const countRpm = params.countTowardsRpm !== false;

  let windowEntry = apiKeyWindows.get(keyId);
  if (!windowEntry || now - windowEntry.windowStart >= API_KEY_WINDOW_MS) {
    windowEntry = { requests: 0, tokensUsed: 0, windowStart: now };
    apiKeyWindows.set(keyId, windowEntry);
  }

  const resetInSeconds = Math.max(
    1,
    Math.ceil((windowEntry.windowStart + API_KEY_WINDOW_MS - now) / 1000),
  );

  if (countRpm && windowEntry.requests + 1 > limitRpm) {
    throw new ApiKeyRateLimitError({
      limitType: "rpm",
      retryAfterSeconds: resetInSeconds,
      message: `API key request rate limit reached (${limitRpm} requests/min). Wait ${resetInSeconds}s before retrying.`,
    });
  }

  const reservedTokens = Math.max(
    1,
    params.estimatedInputTokens + Math.min(Math.max(0, params.reservedOutputTokens), 1_500),
  );

  if (reservedTokens > limitTpm) {
    throw new ApiKeyRateLimitError({
      limitType: "tpm",
      retryAfterSeconds: resetInSeconds,
      message: `Request exceeds the ${limitTpm.toLocaleString()} tokens/min limit for this API key. Shorten your prompt or notebook context.`,
    });
  }

  if (windowEntry.tokensUsed + reservedTokens > limitTpm) {
    throw new ApiKeyRateLimitError({
      limitType: "tpm",
      retryAfterSeconds: resetInSeconds,
      message: `API key token rate limit reached (${limitTpm.toLocaleString()} tokens/min). Wait ${resetInSeconds}s before retrying.`,
    });
  }

  if (countRpm) {
    windowEntry.requests += 1;
  }
  windowEntry.tokensUsed += reservedTokens;

  return {
    keyId,
    reservedTokens,
    limitRpm,
    remainingRpm: Math.max(0, limitRpm - windowEntry.requests),
    limitTpm,
    remainingTpm: Math.max(0, limitTpm - windowEntry.tokensUsed),
    resetInSeconds,
  };
}

/**
 * Reconcile the reserved pre-flight token count with the actual token count
 * reported by the provider (e.g. Gemini `usageMetadata.totalTokenCount`).
 */
export function reconcileApiKeyTokens(
  keyId: string,
  reservedTokens: number,
  actualTotalTokens: number,
): void {
  if (!Number.isFinite(actualTotalTokens) || actualTotalTokens < 0) return;
  const entry = apiKeyWindows.get(keyId);
  if (!entry) return;
  const delta = actualTotalTokens - reservedTokens;
  entry.tokensUsed = Math.max(0, entry.tokensUsed + delta);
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
    pruneExpiredBuckets(buckets, now, refillMs);

    let bucket = buckets.get(userId);
    if (!bucket || now - bucket.lastRefill > refillMs) {
      bucket = { tokens: maxTokens, lastRefill: now };
      buckets.set(userId, bucket);
    }

    if (bucket.tokens <= 0) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.lastRefill + refillMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: `Rate limit exceeded. Please wait ${retryAfterSeconds}s before retrying.`,
        code: "RATE_LIMIT_EXCEEDED",
        retryAfterSeconds,
      });
      return;
    }

    bucket.tokens -= 1;
    res.setHeader("X-RateLimit-Remaining", String(bucket.tokens));
    next();
  };
}
