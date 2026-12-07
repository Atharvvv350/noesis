import crypto from "crypto";
import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptWithMetadata, encrypt } from "./encrypt.js";
import { logger } from "./logger.js";
import {
  consumeApiKeyBudget,
  estimateTextTokens,
  hashApiKeyId,
  reconcileApiKeyTokens,
} from "./rateLimit.js";

export type AiProvider = "gemini" | "openai" | "claude" | "ollama";
export type AiProviderPreference = "auto" | AiProvider | "webllm";
export type AutoRoutingMode = "smart_hybrid" | "cloud_first";
export type TaskIntensity = "low" | "high";

export interface ResolvedAiKeys {
  geminiKey: string | null;
  openaiKey: string | null;
  claudeKey: string | null;
  preferredProvider: AiProviderPreference;
  geminiDecryptError?: boolean;
  openaiDecryptError?: boolean;
  claudeDecryptError?: boolean;
}

export interface WebCitation {
  title: string;
  url: string;
}

export interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export interface GeminiMessage {
  role: string;
  parts: GeminiPart[];
}

export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
export const GEMINI_LITE_MODEL = "gemini-2.5-flash-lite";
export const GEMINI_FALLBACK_LITE_MODEL = "gemini-flash-lite-latest";
export const GEMINI_STABLE_FLASH_MODEL = "gemini-2.5-flash";
export const GEMINI_STABLE_LITE_MODEL = "gemini-2.5-flash-lite";
export const GEMINI_FALLBACK_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
  "gemini-flash-lite-latest",
  "gemini-2.0-flash",
  "gemini-2.5-pro",
] as const;
export const OPENAI_DEFAULT_MODEL = "gpt-4o-mini";
export const CLAUDE_DEFAULT_MODEL = "claude-sonnet-4-20250514";
export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";
export const OLLAMA_DEFAULT_MODEL = "llama3.2";

const QUERY_CACHE_TTL_MS = 30 * 60 * 1000;
const QUERY_CACHE_MAX = 250;
const EMBEDDING_BACKOFF_MS = 2 * 60 * 1000;
const MODEL_CATALOG_TTL_MS = 30 * 60 * 1000;
const MAX_GEMINI_FALLBACK_ATTEMPTS = 3;

const queryEmbeddingCache = new Map<string, { embedding: number[]; expiresAt: number }>();
const embeddingCooldownUntil = new Map<string, number>();
const geminiCatalogCache = new Map<string, { models: string[]; expiresAt: number }>();
const modelCooldownUntil = new Map<string, { until: number; hardDisabled?: boolean }>();

export class AiProviderError extends Error {
  readonly status: number;
  readonly code: string;
  readonly provider?: AiProvider;
  readonly model?: string;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    provider?: AiProvider;
    model?: string;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "AiProviderError";
    this.status = params.status;
    this.code = params.code;
    this.provider = params.provider;
    this.model = params.model;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function getFallbackCloudProviders(
  keys: ResolvedAiKeys,
  excludeProvider?: AiProvider | null,
): AiProvider[] {
  const candidates: AiProvider[] = [];
  if (keys.geminiKey && excludeProvider !== "gemini") candidates.push("gemini");
  if (keys.openaiKey && excludeProvider !== "openai") candidates.push("openai");
  if (keys.claudeKey && excludeProvider !== "claude") candidates.push("claude");
  return candidates;
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getEnvKey(name: string): string | null {
  const val = process.env[name]?.trim();
  return val ? val : null;
}

function safeDecrypt(ciphertext: string | null | undefined): {
  plaintext: string | null;
  usedFallbackSecret: boolean;
} {
  if (!ciphertext) return { plaintext: null, usedFallbackSecret: false };
  try {
    const result = decryptWithMetadata(ciphertext);
    const trimmed = result.plaintext.trim();
    return {
      plaintext: trimmed || null,
      usedFallbackSecret: result.usedFallbackSecret,
    };
  } catch {
    return { plaintext: null, usedFallbackSecret: false };
  }
}

function resolveStoredOrEnvKey(
  ciphertext: string | null | undefined,
  envName: string,
  allowEnvFallbackOnDecryptError: boolean,
): { key: string | null; decryptError: boolean; migratedCiphertext?: string } {
  if (ciphertext) {
    const { plaintext, usedFallbackSecret } = safeDecrypt(ciphertext);
    if (plaintext) {
      return {
        key: plaintext,
        decryptError: false,
        ...(usedFallbackSecret ? { migratedCiphertext: encrypt(plaintext) } : {}),
      };
    }
    return {
      key: allowEnvFallbackOnDecryptError ? getEnvKey(envName) : null,
      decryptError: true,
    };
  }
  return { key: getEnvKey(envName), decryptError: false };
}

export function isQuotaErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("quota") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("rate_limit") ||
    lower.includes("429")
  );
}

export function isEmbeddingCoolingDown(apiKey: string): boolean {
  const keyId = sha256(apiKey).slice(0, 16);
  const until = embeddingCooldownUntil.get(keyId) ?? 0;
  return Date.now() < until;
}

function markEmbeddingQuotaHit(apiKey: string): void {
  const keyId = sha256(apiKey).slice(0, 16);
  embeddingCooldownUntil.set(keyId, Date.now() + EMBEDDING_BACKOFF_MS);
}

/**
 * Resolve effective AI keys for the authenticated user (BYOK takes priority over server env keys).
 * Gracefully handles databases where optional migration columns haven't been added yet.
 */
export async function resolveUserAiKeys(
  db: SupabaseClient,
  userId: string,
): Promise<ResolvedAiKeys> {
  let profile: Record<string, any> | null = null;

  const { data, error } = await db
    .from("profiles")
    .select("byok_gemini_key, byok_openai_key, byok_claude_key, preferred_ai_provider")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    const { data: fallbackData } = await db
      .from("profiles")
      .select("byok_gemini_key, byok_openai_key")
      .eq("id", userId)
      .maybeSingle();
    profile = fallbackData;
  } else {
    profile = data;
  }

  const preferredRaw = profile?.preferred_ai_provider;
  const preferredProvider: AiProviderPreference =
    preferredRaw === "gemini" ||
    preferredRaw === "openai" ||
    preferredRaw === "claude" ||
    preferredRaw === "ollama" ||
    preferredRaw === "webllm"
      ? preferredRaw
      : "auto";

  const allowEnvFallback =
    preferredProvider === "auto" || preferredProvider === "webllm";

  const geminiResolved = resolveStoredOrEnvKey(
    profile?.byok_gemini_key,
    "GEMINI_API_KEY",
    allowEnvFallback,
  );
  const openaiResolved = resolveStoredOrEnvKey(
    profile?.byok_openai_key,
    "OPENAI_API_KEY",
    allowEnvFallback,
  );
  const claudeResolved = resolveStoredOrEnvKey(
    profile?.byok_claude_key,
    "CLAUDE_API_KEY",
    allowEnvFallback,
  );

  const migratedUpdates: Record<string, string> = {};
  if (geminiResolved.migratedCiphertext) {
    migratedUpdates.byok_gemini_key = geminiResolved.migratedCiphertext;
  }
  if (openaiResolved.migratedCiphertext) {
    migratedUpdates.byok_openai_key = openaiResolved.migratedCiphertext;
  }
  if (claudeResolved.migratedCiphertext) {
    migratedUpdates.byok_claude_key = claudeResolved.migratedCiphertext;
  }
  if (Object.keys(migratedUpdates).length > 0) {
    void db.from("profiles").update(migratedUpdates).eq("id", userId);
  }

  return {
    geminiKey: geminiResolved.key,
    openaiKey: openaiResolved.key,
    claudeKey: claudeResolved.key,
    preferredProvider,
    geminiDecryptError: geminiResolved.decryptError,
    openaiDecryptError: openaiResolved.decryptError,
    claudeDecryptError: claudeResolved.decryptError,
  };
}

/** Pick the best available configured cloud provider (ignoring local preference overrides). */
export function selectCloudProvider(keys: ResolvedAiKeys): AiProvider | null {
  if (keys.geminiKey) return "gemini";
  if (keys.openaiKey) return "openai";
  if (keys.claudeKey) return "claude";
  return null;
}

/** Pick the active backend provider given resolved keys and user preference */
export function selectAiProvider(keys: ResolvedAiKeys): AiProvider | null {
  if (keys.preferredProvider === "ollama") return "ollama";
  if (keys.preferredProvider === "gemini" && keys.geminiKey) return "gemini";
  if (keys.preferredProvider === "openai" && keys.openaiKey) return "openai";
  if (keys.preferredProvider === "claude" && keys.claudeKey) return "claude";

  return selectCloudProvider(keys);
}

const HEAVY_PROMPT_PATTERN =
  /\b(compare|contrast|across all|all notes|analyze|analyse|synthesize|synthesise|comprehensive|in depth|step[- ]by[- ]step|explain thoroughly|architecture|prove|derive|critique|evaluate|research|multi[- ]note)\b/i;

export function normalizeAutoRoutingMode(raw?: unknown): AutoRoutingMode {
  return raw === "cloud_first" ? "cloud_first" : "smart_hybrid";
}

/** Classify editor AI action intensity for Auto Smart Hybrid routing. */
export function assessAiActionIntensity(params: {
  action: string;
  textLength: number;
  customPrompt?: string;
}): TaskIntensity {
  const { action, textLength, customPrompt } = params;
  if (action === "expand") return "high";
  if (customPrompt && HEAVY_PROMPT_PATTERN.test(customPrompt)) return "high";

  switch (action) {
    case "fix_grammar":
      return textLength <= 3_500 ? "low" : "high";
    case "extract_tasks":
      return textLength <= 3_000 ? "low" : "high";
    case "summarize":
      return textLength <= 2_500 ? "low" : "high";
    case "improve":
      return textLength <= 2_200 ? "low" : "high";
    case "custom":
      return textLength <= 2_000 ? "low" : "high";
    default:
      return "high";
  }
}

/** Classify chat prompt & context intensity for Auto Smart Hybrid routing. */
export function assessChatIntensity(params: {
  message: string;
  mode: "notebook" | "web";
  historyCount: number;
  contextChars?: number;
}): TaskIntensity {
  if (params.mode === "web") return "high";
  const trimmed = params.message.trim();
  if (trimmed.length > 280) return "high";
  if (params.historyCount > 4) return "high";
  if ((params.contextChars ?? 0) > 4_200) return "high";
  if (HEAVY_PROMPT_PATTERN.test(trimmed)) return "high";
  return "low";
}

/** Split text into ~400-word normalized chunks for embedding (max 15 chunks per note to protect API quota) */
export function chunkText(text: string, maxWords = 400): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length && chunks.length < 15; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(" "));
  }
  return chunks;
}

/**
 * Generate 1536-dim embeddings in a SINGLE batched API call (up to 100 chunks per request).
 * Cuts Gemini/OpenAI embedding RPM consumption by up to 15x compared to per-chunk requests.
 */
export async function generateEmbeddingsBatch(
  texts: string[],
  keys?: { openaiKey?: string | null; geminiKey?: string | null; countTowardsRpm?: boolean },
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const activeOpenAiKey = keys?.openaiKey ?? getEnvKey("OPENAI_API_KEY");
  const activeGeminiKey = keys?.geminiKey ?? getEnvKey("GEMINI_API_KEY");

  if (activeOpenAiKey && !isEmbeddingCoolingDown(activeOpenAiKey)) {
    const inputTokens = texts.reduce((sum, t) => sum + estimateTextTokens(t), 0);
    const receipt = consumeApiKeyBudget({
      apiKey: activeOpenAiKey,
      provider: "openai",
      estimatedInputTokens: inputTokens,
      reservedOutputTokens: 0,
      countTowardsRpm: keys?.countTowardsRpm,
    });
    try {
      const client = new OpenAI({ apiKey: activeOpenAiKey });
      const response = await client.embeddings.create({
        model: "text-embedding-3-small",
        input: texts,
        dimensions: 1536,
      });
      if (typeof response.usage?.total_tokens === "number") {
        reconcileApiKeyTokens(receipt.keyId, receipt.reservedTokens, response.usage.total_tokens);
      }
      const ordered = [...response.data].sort((a, b) => a.index - b.index);
      if (ordered.length !== texts.length) {
        throw new AiProviderError({
          status: 502,
          code: "UPSTREAM_ERROR",
          provider: "openai",
          message: "OpenAI returned mismatched embedding count.",
        });
      }
      return ordered.map((d) => d.embedding);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isQuotaErrorMessage(msg)) markEmbeddingQuotaHit(activeOpenAiKey);
      if (!activeGeminiKey) throw err;
    }
  }

  if (activeGeminiKey) {
    if (isEmbeddingCoolingDown(activeGeminiKey)) {
      throw new AiProviderError({
        status: 429,
        code: "QUOTA_EXCEEDED",
        provider: "gemini",
        retryAfterSeconds: Math.ceil(EMBEDDING_BACKOFF_MS / 1000),
        message: "Gemini embedding API is temporarily cooling down after a quota limit.",
      });
    }

    const inputTokens = texts.reduce((sum, t) => sum + estimateTextTokens(t), 0);
    const receipt = consumeApiKeyBudget({
      apiKey: activeGeminiKey,
      provider: "gemini",
      estimatedInputTokens: inputTokens,
      reservedOutputTokens: 0,
      countTowardsRpm: keys?.countTowardsRpm,
    });

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${encodeURIComponent(activeGeminiKey.trim())}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: "models/gemini-embedding-001",
            content: { parts: [{ text }] },
            outputDimensionality: 1536,
          })),
        }),
      },
    );

    const data = (await res.json().catch(() => null)) as any;
    if (!res.ok || data?.error) {
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      const mapped = buildGeminiProviderError({
        status: res.status,
        rawMessage: errMsg,
        model: "gemini-embedding-001",
        retryAfterHeader: res.headers.get("retry-after"),
      });
      if (mapped.status === 429 || mapped.status === 503) {
        markEmbeddingQuotaHit(activeGeminiKey);
      }
      throw mapped;
    }

    const embeddings = data?.embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
      throw new AiProviderError({
        status: 502,
        code: "UPSTREAM_ERROR",
        provider: "gemini",
        model: "gemini-embedding-001",
        message: "Gemini returned invalid batch embedding format.",
      });
    }
    return embeddings.map((item: any) => item.values as number[]);
  }

  throw new Error("No OpenAI or Gemini API key is configured for embeddings.");
}

/** Generate a single cached query embedding (zero API calls on cache hit) */
export async function generateEmbedding(
  text: string,
  keys?: { openaiKey?: string | null; geminiKey?: string | null },
): Promise<number[]> {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
  const cacheKey = sha256(normalized);
  const now = Date.now();

  const cached = queryEmbeddingCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.embedding;
  }

  const [vector] = await generateEmbeddingsBatch([text], {
    ...keys,
    countTowardsRpm: false,
  });
  if (!vector) throw new Error("Empty embedding returned.");

  if (queryEmbeddingCache.size >= QUERY_CACHE_MAX) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (oldestKey) queryEmbeddingCache.delete(oldestKey);
  }
  queryEmbeddingCache.set(cacheKey, { embedding: vector, expiresAt: now + QUERY_CACHE_TTL_MS });
  return vector;
}

type ThinkingConfigMode = "minimal" | "budget0" | "none";

function getPreferredThinkingMode(model: string, _enableGoogleSearch?: boolean): ThinkingConfigMode {
  // Aliases, 2.0, and lite models are safest without custom thinkingConfig overrides
  if (
    model.includes("2.0") ||
    model.includes("lite") ||
    model.endsWith("-latest")
  ) {
    return "none";
  }
  if (model.includes("2.5")) return "budget0";
  if (model.includes("3")) return "minimal";
  return "none";
}

function buildThinkingConfigForMode(mode: ThinkingConfigMode): Record<string, unknown> | undefined {
  if (mode === "budget0") return { thinkingBudget: 0 };
  if (mode === "minimal") return { thinkingLevel: "minimal" };
  return undefined;
}

function parseRetryAfterSeconds(
  retryAfterHeader: string | null | undefined,
  message: string,
): number | undefined {
  if (retryAfterHeader) {
    const numeric = Number.parseInt(retryAfterHeader.trim(), 10);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
  }
  const match = message.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (match?.[1]) {
    const secs = Math.ceil(Number.parseFloat(match[1]));
    if (Number.isFinite(secs) && secs > 0) return secs;
  }
  return undefined;
}

function isGeminiInvalidKeyMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("api key expired") ||
    lower.includes("invalid api key")
  );
}

function isGeminiPermissionMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("permission_denied") ||
    lower.includes("permission denied") ||
    lower.includes("reported as leaked") ||
    lower.includes("billing must be enabled") ||
    lower.includes("requires billing") ||
    lower.includes("has not been used in project") ||
    lower.includes("is disabled")
  );
}

function buildGeminiProviderError(params: {
  status: number;
  rawMessage: string;
  model?: string;
  retryAfterHeader?: string | null;
}): AiProviderError {
  const msg = params.rawMessage.trim() || `Gemini request failed (${params.status})`;
  const lower = msg.toLowerCase();
  const retryAfterSeconds = parseRetryAfterSeconds(params.retryAfterHeader, msg);
  const modelLabel = params.model?.trim() || "Gemini";

  if (params.status === 401 || isGeminiInvalidKeyMessage(msg)) {
    return new AiProviderError({
      status: 401,
      code: "INVALID_API_KEY",
      provider: "gemini",
      model: params.model,
      message: "Gemini API key was rejected or expired. Check your key in Settings.",
    });
  }
  if (params.status === 429 || isQuotaErrorMessage(msg)) {
    const isZeroLimit = lower.includes("limit: 0") || lower.includes("limit:0");
    return new AiProviderError({
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      provider: "gemini",
      model: params.model,
      retryAfterSeconds: retryAfterSeconds ?? 15,
      message: isZeroLimit
        ? `Gemini model "${modelLabel}" has no available free-tier quota on this API key. Retry or switch AI engines.`
        : retryAfterSeconds
          ? `Gemini quota or rate limit reached on ${modelLabel}. Wait about ${retryAfterSeconds}s or switch AI engines.`
          : `Gemini quota or rate limit reached on ${modelLabel}. Wait a moment, check your plan usage, or switch AI engines.`,
    });
  }
  if (params.status === 403 || isGeminiPermissionMessage(msg)) {
    return new AiProviderError({
      status: 403,
      code: "PERMISSION_DENIED",
      provider: "gemini",
      model: params.model,
      message: `Gemini API access denied: ${msg}`,
    });
  }
  if (params.status === 404 || lower.includes("not found") || lower.includes("no longer available")) {
    return new AiProviderError({
      status: 404,
      code: "MODEL_NOT_FOUND",
      provider: "gemini",
      model: params.model,
      message: `Gemini model "${params.model ?? "unknown"}" is unavailable for this API key.`,
    });
  }
  if (params.status === 503 || lower.includes("high demand") || lower.includes("overloaded") || lower.includes("unavailable")) {
    return new AiProviderError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      provider: "gemini",
      model: params.model,
      retryAfterSeconds: retryAfterSeconds ?? 15,
      message: "Google Gemini is temporarily experiencing high demand (503). Please retry or switch AI engines.",
    });
  }
  if (params.status === 408 || params.status === 504 || lower.includes("timed out")) {
    return new AiProviderError({
      status: 504,
      code: "TIMEOUT",
      provider: "gemini",
      model: params.model,
      message: "Gemini took too long to respond. Please retry or switch AI engines.",
    });
  }
  if (params.status >= 500) {
    return new AiProviderError({
      status: 502,
      code: "UPSTREAM_ERROR",
      provider: "gemini",
      model: params.model,
      message: `Gemini service error (${params.status}): ${msg}`,
    });
  }
  return new AiProviderError({
    status: 400,
    code: "INVALID_REQUEST",
    provider: "gemini",
    model: params.model,
    message: msg,
  });
}

function isGeminiModelRetryable400(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("thinking") ||
    lower.includes("google_search") ||
    lower.includes("search grounding") ||
    lower.includes("grounding") ||
    lower.includes("tool") ||
    lower.includes("not supported") ||
    lower.includes("unsupported")
  );
}

function isModelFallbackStatus(status: number, message: string): boolean {
  if (status === 401 || status === 403) return false;
  if (status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (status === 400 && isGeminiModelRetryable400(message)) {
    return true;
  }
  return isQuotaErrorMessage(message);
}

function getModelCooldownKey(apiKey: string, model: string): string {
  return `${hashApiKeyId(apiKey)}:${model}`;
}

function isModelCoolingDown(apiKey: string, model: string): boolean {
  const entry = modelCooldownUntil.get(getModelCooldownKey(apiKey, model));
  return entry ? Date.now() < entry.until : false;
}

function isModelHardDisabled(apiKey: string, model: string): boolean {
  const entry = modelCooldownUntil.get(getModelCooldownKey(apiKey, model));
  return Boolean(entry?.hardDisabled && Date.now() < entry.until);
}

function markModelCooldown(
  apiKey: string,
  model: string,
  status: number,
  retryAfterSeconds?: number,
  rawMessage = "",
): void {
  const lower = rawMessage.toLowerCase();
  const isZeroLimit = lower.includes("limit: 0") || lower.includes("limit:0");
  const hardDisabled = status === 404 || status === 400 || isZeroLimit;
  const durationMs = hardDisabled
    ? 30 * 60 * 1000
    : status === 429
      ? Math.min(retryAfterSeconds ?? 15, 30) * 1000
      : Math.min(retryAfterSeconds ?? 15, 30) * 1000;
  modelCooldownUntil.set(getModelCooldownKey(apiKey, model), {
    until: Date.now() + durationMs,
    hardDisabled,
  });
}

function isSuitableTextChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  if (!lower.startsWith("gemini-")) return false;
  return !(
    lower.includes("embedding") ||
    lower.includes("imagen") ||
    lower.includes("veo") ||
    lower.includes("tts") ||
    lower.includes("audio") ||
    lower.includes("robotics") ||
    lower.includes("computer-use") ||
    lower.includes("aqa")
  );
}

/**
 * Discover live models available for a specific Gemini API key (cached 30 min, 0 tokens).
 * Eliminates 404 errors caused by deprecated or key-restricted model names.
 */
async function resolveGeminiCandidateModels(apiKey: string, requestedModel?: string): Promise<string[]> {
  const trimmedKey = apiKey.trim();
  const keyId = hashApiKeyId(trimmedKey);
  const now = Date.now();

  let availableIds: string[] | null = null;
  const cached = geminiCatalogCache.get(keyId);
  if (cached && cached.expiresAt > now) {
    availableIds = cached.models;
  } else {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`,
        { signal: AbortSignal.timeout(4_000) },
      );
      if (resp.ok) {
        const data = (await resp.json().catch(() => null)) as any;
        const rawModels: any[] = Array.isArray(data?.models) ? data.models : [];
        availableIds = rawModels
          .filter(
            (m) =>
              Array.isArray(m?.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes("generateContent"),
          )
          .map((m) => String(m?.name ?? "").replace(/^models\//, ""))
          .filter(isSuitableTextChatModel);
        if (availableIds.length > 0) {
          geminiCatalogCache.set(keyId, {
            models: availableIds,
            expiresAt: now + MODEL_CATALOG_TTL_MS,
          });
        }
      } else {
        const errPayload = (await resp.json().catch(() => null)) as any;
        const errMsg = String(errPayload?.error?.message ?? "");
        if (resp.status === 401 || resp.status === 403 || isGeminiInvalidKeyMessage(errMsg) || isGeminiPermissionMessage(errMsg)) {
          throw buildGeminiProviderError({
            status: resp.status,
            rawMessage: errMsg,
            retryAfterHeader: resp.headers.get("retry-after"),
          });
        }
      }
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      // Ignore transient discovery errors and fall back to static list
    }
  }

  const baseOrdered = Array.from(
    new Set([
      ...(requestedModel ? [requestedModel] : []),
      ...GEMINI_FALLBACK_MODELS,
    ]),
  );

  let merged: string[];
  if (availableIds && availableIds.length > 0) {
    const availableSet = new Set(availableIds);
    const matchingOrdered = baseOrdered.filter((id) => availableSet.has(id));
    const extraFlash = availableIds.filter(
      (id) => !matchingOrdered.includes(id) && id.includes("flash"),
    );
    const combined = [...matchingOrdered, ...extraFlash];
    merged = combined.length > 0 ? combined : availableIds.slice(0, 4);
  } else {
    merged = [...baseOrdered];
  }

  const hasConcreteFlash = merged.some(
    (m) => m === "gemini-2.5-flash" || m === "gemini-3-flash-preview",
  );
  const deduped = hasConcreteFlash
    ? merged.filter((m) => m !== "gemini-flash-latest" && m !== "gemini-flash-lite-latest")
    : merged;
  const usable = deduped.filter((m) => !isModelHardDisabled(trimmedKey, m));
  const pool = usable.length > 0 ? usable : deduped;
  const healthy = pool.filter((m) => !isModelCoolingDown(trimmedKey, m));
  const softCooling = pool.filter((m) => isModelCoolingDown(trimmedKey, m));
  return [...healthy, ...softCooling].slice(0, MAX_GEMINI_FALLBACK_ATTEMPTS);
}

/**
 * Normalize Gemini conversation turns to prevent 400 BadRequest errors:
 * - Drops empty/whitespace-only parts
 * - Drops leading "model" turns
 * - Merges adjacent turns sharing the same role so roles strictly alternate
 */
function normalizeGeminiContents(contents: GeminiMessage[]): GeminiMessage[] {
  const normalized: GeminiMessage[] = [];

  for (const item of contents) {
    const role = item.role === "assistant" ? "model" : item.role === "model" ? "model" : "user";
    const validParts = (item.parts ?? []).filter(
      (p) => (typeof p.text === "string" && p.text.trim().length > 0) || Boolean(p.inlineData?.data),
    );
    if (validParts.length === 0) continue;

    if (normalized.length === 0 && role === "model") {
      continue;
    }

    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...validParts);
    } else {
      normalized.push({ role, parts: [...validParts] });
    }
  }

  return normalized;
}

function buildGeminiBody(params: {
  model: string;
  systemPrompt?: string;
  contents: GeminiMessage[];
  maxOutputTokens: number;
  thinkingMode?: ThinkingConfigMode;
  enableGoogleSearch?: boolean;
}) {
  const thinkingConfig = params.thinkingMode
    ? buildThinkingConfigForMode(params.thinkingMode)
    : undefined;
  const cleanContents = normalizeGeminiContents(params.contents);
  if (cleanContents.length === 0) {
    throw new AiProviderError({
      status: 400,
      code: "INVALID_REQUEST",
      provider: "gemini",
      model: params.model,
      message: "Prompt content cannot be empty.",
    });
  }
  return {
    ...(params.systemPrompt?.trim()
      ? { systemInstruction: { parts: [{ text: params.systemPrompt.trim() }] } }
      : {}),
    contents: cleanContents,
    ...(params.enableGoogleSearch ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: {
      temperature: params.enableGoogleSearch ? 0.3 : 0.2,
      maxOutputTokens: params.maxOutputTokens,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  };
}

function estimateGeminiInputTokens(params: GeminiRequestParams): number {
  let chars = params.systemPrompt?.length ?? 0;
  for (const msg of params.contents) {
    for (const part of msg.parts) {
      if (part.text) chars += part.text.length;
      if (part.inlineData?.data) chars += 1_024;
    }
  }
  return Math.max(1, Math.ceil(chars / 4));
}

function extractGeminiText(payload: any): string {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part: any) => !part?.thought)
    .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
    .join("");
}

function extractGeminiWebCitations(payload: any): WebCitation[] {
  const chunks = payload?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const citations: WebCitation[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (typeof uri === "string" && uri && !seen.has(uri)) {
      seen.add(uri);
      citations.push({
        url: uri,
        title: typeof title === "string" && title.trim() ? title.trim() : uri,
      });
    }
  }
  return citations;
}

interface GeminiRequestParams {
  apiKey: string;
  model?: string;
  systemPrompt?: string;
  contents: GeminiMessage[];
  maxOutputTokens: number;
  disableThinking?: boolean;
  enableGoogleSearch?: boolean;
  signal?: AbortSignal;
  _skipBudgetCheck?: boolean;
}

const GEMINI_FALLBACK_HEADER_TIMEOUT_MS = 12_000;
const GEMINI_WEB_SEARCH_HEADER_TIMEOUT_MS = 20_000;

/**
 * Send a Gemini generateContent or streamGenerateContent request with automatic
 * thinking-config fallback and lite-model fallback on high-demand (503) / quota errors.
 */
async function fetchGeminiWithModelFallback(
  params: GeminiRequestParams,
  endpointSuffix: "generateContent" | "streamGenerateContent?alt=sse",
): Promise<{
  response: globalThis.Response;
  model: string;
  receipt: ReturnType<typeof consumeApiKeyBudget> | null;
}> {
  const trimmedKey = params.apiKey.trim();
  const receipt = params._skipBudgetCheck
    ? null
    : consumeApiKeyBudget({
        apiKey: trimmedKey,
        provider: "gemini",
        estimatedInputTokens: estimateGeminiInputTokens(params),
        reservedOutputTokens: params.maxOutputTokens,
      });

  const headerTimeoutMs = params.enableGoogleSearch
    ? GEMINI_WEB_SEARCH_HEADER_TIMEOUT_MS
    : GEMINI_FALLBACK_HEADER_TIMEOUT_MS;
  const candidateModels = await resolveGeminiCandidateModels(trimmedKey, params.model);
  let lastError: AiProviderError | null = null;
  const attemptedErrors: AiProviderError[] = [];

  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i]!;
    const hasMoreFallbacks = i < candidateModels.length - 1;
    const separator = endpointSuffix.includes("?") ? "&" : "?";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${endpointSuffix}${separator}key=${encodeURIComponent(trimmedKey)}`;

    const attemptPost = async (
      thinkingMode: ThinkingConfigMode,
      useGoogleSearch = params.enableGoogleSearch,
    ): Promise<globalThis.Response | null> => {
      const headerController = new AbortController();
      let timedOutOnHeaders = false;
      const onParentAbort = () => headerController.abort();
      params.signal?.addEventListener("abort", onParentAbort, { once: true });
      const headerTimer = hasMoreFallbacks
        ? setTimeout(() => {
            timedOutOnHeaders = true;
            headerController.abort();
          }, headerTimeoutMs)
        : null;

      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            buildGeminiBody({
              ...params,
              model,
              thinkingMode,
              enableGoogleSearch: useGoogleSearch,
            }),
          ),
          signal: headerController.signal,
        });
        if (headerTimer) clearTimeout(headerTimer);
        params.signal?.removeEventListener("abort", onParentAbort);
        return resp;
      } catch (err) {
        if (headerTimer) clearTimeout(headerTimer);
        params.signal?.removeEventListener("abort", onParentAbort);
        if (params.signal?.aborted) throw err;
        if (timedOutOnHeaders) {
          lastError = new AiProviderError({
            status: 504,
            code: "TIMEOUT",
            provider: "gemini",
            model,
            message: `Model ${model} timed out while opening stream`,
          });
        } else {
          lastError = new AiProviderError({
            status: 502,
            code: "UPSTREAM_ERROR",
            provider: "gemini",
            model,
            message: err instanceof Error ? err.message : "Gemini request failed",
          });
        }
        markModelCooldown(trimmedKey, model, lastError.status, lastError.retryAfterSeconds);
        return null;
      }
    };

    const preferredMode: ThinkingConfigMode = params.disableThinking
      ? getPreferredThinkingMode(model, params.enableGoogleSearch)
      : "none";

    let response = await attemptPost(preferredMode);
    if (!response) {
      if (lastError) attemptedErrors.push(lastError);
      if (!hasMoreFallbacks && lastError && attemptedErrors.length <= 1) throw lastError;
      continue;
    }

    if (response.ok) {
      return { response, model, receipt };
    }

    let payload = (await response.json().catch(() => null)) as any;
    let errMsg = String(payload?.error?.message ?? "");

    // Retry once without thinkingConfig if the model rejected thinking settings with 400
    if (response.status === 400 && preferredMode !== "none" && isGeminiModelRetryable400(errMsg)) {
      const retryResp = await attemptPost("none");
      if (!retryResp) {
        if (!hasMoreFallbacks && lastError) throw lastError;
        continue;
      }
      response = retryResp;
      if (response.ok) {
        return { response, model, receipt };
      }
      payload = (await response.json().catch(() => null)) as any;
      errMsg = String(payload?.error?.message ?? "");
    }

    // If the final fallback model rejects google_search grounding with 400, retry once without tool search
    if (
      !hasMoreFallbacks &&
      response.status === 400 &&
      params.enableGoogleSearch &&
      isGeminiModelRetryable400(errMsg)
    ) {
      const noSearchResp = await attemptPost("none", false);
      if (noSearchResp?.ok) {
        return { response: noSearchResp, model, receipt };
      }
      if (noSearchResp) {
        response = noSearchResp;
        payload = (await response.json().catch(() => null)) as any;
        errMsg = String(payload?.error?.message ?? "");
      }
    }

    const rawRetryAfter = parseRetryAfterSeconds(response.headers.get("retry-after"), errMsg);
    const mappedError = buildGeminiProviderError({
      status: response.status,
      rawMessage: errMsg,
      model,
      retryAfterHeader: response.headers.get("retry-after"),
    });
    lastError = mappedError;
    attemptedErrors.push(mappedError);

    logger.warn(
      { model, status: response.status, code: mappedError.code, rawMessage: errMsg.slice(0, 240) },
      "Gemini model attempt failed",
    );

    if (!isModelFallbackStatus(response.status, errMsg)) {
      throw mappedError;
    }

    markModelCooldown(trimmedKey, model, mappedError.status, rawRetryAfter, errMsg);
  }

  if (attemptedErrors.length > 1) {
    const preferredError =
      attemptedErrors.find(
        (e) =>
          e.status === 429 &&
          !e.message.toLowerCase().includes("no available free-tier quota"),
      ) ??
      attemptedErrors.find((e) => e.status === 503 || e.status === 504) ??
      lastError;
    const triedModels = attemptedErrors
      .map((e) => e.model)
      .filter((m): m is string => Boolean(m));
    if (preferredError && triedModels.length > 1) {
      throw new AiProviderError({
        status: preferredError.status,
        code: preferredError.code,
        provider: "gemini",
        model: preferredError.model,
        retryAfterSeconds: preferredError.retryAfterSeconds,
        message: `${preferredError.message} (Checked models: ${triedModels.join(", ")}.)`,
      });
    }
  }

  throw (
    lastError ??
    new AiProviderError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      provider: "gemini",
      message: "All Gemini fallback models failed. Please try again in a moment.",
    })
  );
}

export async function callGeminiGenerateContent(
  params: GeminiRequestParams,
): Promise<{ text: string; webCitations: WebCitation[]; model: string }> {
  const { response, model, receipt } = await fetchGeminiWithModelFallback(params, "generateContent");
  const payload = (await response.json().catch(() => null)) as any;
  const totalTokens = Number(payload?.usageMetadata?.totalTokenCount);
  if (receipt && Number.isFinite(totalTokens) && totalTokens > 0) {
    reconcileApiKeyTokens(receipt.keyId, receipt.reservedTokens, totalTokens);
  }
  const resolvedModel =
    model.endsWith("-latest") &&
    typeof payload?.modelVersion === "string" &&
    payload.modelVersion.trim()
      ? payload.modelVersion.trim()
      : model;
  return {
    text: extractGeminiText(payload).trim(),
    webCitations: extractGeminiWebCitations(payload),
    model: resolvedModel,
  };
}

/** Parse an SSE ReadableStream incrementally, normalizing CRLF delimiters and flushing trailing frames at EOF. */
async function readSseEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (dataLines: string[]) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const emitBlock = (block: string) => {
    const dataLines = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line.length > 0 && line !== "[DONE]");
    if (dataLines.length > 0) {
      onEvent(dataLines);
    }
  };

  const processEvents = (flushRemaining: boolean) => {
    let idx = buffer.indexOf("\n\n");
    while (idx !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf("\n\n");
      emitBlock(block);
    }
    if (flushRemaining && buffer.trim()) {
      const trailing = buffer;
      buffer = "";
      emitBlock(trailing);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer = (buffer + decoder.decode()).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        processEvents(true);
        break;
      }
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      processEvents(false);
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

function parseGeminiSsePayloads(dataLines: string[]): unknown[] {
  const joined = dataLines.join("\n");
  try {
    return [JSON.parse(joined)];
  } catch {
    const parsed: unknown[] = [];
    for (const line of dataLines) {
      try {
        parsed.push(JSON.parse(line));
      } catch {
        // Ignore partial or non-JSON control lines
      }
    }
    return parsed;
  }
}

/** Stream Gemini responses incrementally via streamGenerateContent?alt=sse with non-stream fallback */
export async function streamGeminiGenerateContent(
  params: GeminiRequestParams & {
    onToken: (text: string) => void;
    onWebCitations?: (citations: WebCitation[]) => void;
    onModelResolved?: (model: string) => void;
  },
): Promise<void> {
  let emittedText = false;

  try {
    const { response, model, receipt } = await fetchGeminiWithModelFallback(
      params,
      "streamGenerateContent?alt=sse",
    );
    params.onModelResolved?.(model);
    if (!response.body) {
      throw new AiProviderError({
        status: 502,
        code: "UPSTREAM_ERROR",
        provider: "gemini",
        model,
        message: "Gemini streaming failed: empty response body",
      });
    }

    const seenWebUrls = new Set<string>();
    let observedTotalTokens = 0;
    let resolvedModelVersion = model;

    await readSseEvents(
      response.body,
      (dataLines) => {
        for (const parsed of parseGeminiSsePayloads(dataLines)) {
          const errObj = (parsed as { error?: { code?: unknown; message?: unknown } })?.error;
          if (typeof errObj?.message === "string" && errObj.message.trim()) {
            const errStatus = typeof errObj.code === "number" ? errObj.code : 502;
            throw buildGeminiProviderError({
              status: errStatus,
              rawMessage: errObj.message,
              model,
            });
          }

          const modelVersion = (parsed as { modelVersion?: unknown })?.modelVersion;
          if (
            resolvedModelVersion.endsWith("-latest") &&
            typeof modelVersion === "string" &&
            modelVersion.trim() &&
            modelVersion.trim() !== resolvedModelVersion
          ) {
            resolvedModelVersion = modelVersion.trim();
            params.onModelResolved?.(resolvedModelVersion);
          }

          const totalTokens = Number((parsed as any)?.usageMetadata?.totalTokenCount);
          if (Number.isFinite(totalTokens) && totalTokens > observedTotalTokens) {
            observedTotalTokens = totalTokens;
          }

          const token = extractGeminiText(parsed);
          if (token) {
            emittedText = true;
            params.onToken(token);
          }

          if (params.onWebCitations) {
            const newCitations = extractGeminiWebCitations(parsed).filter((c) => {
              if (seenWebUrls.has(c.url)) return false;
              seenWebUrls.add(c.url);
              return true;
            });
            if (newCitations.length > 0) {
              params.onWebCitations(newCitations);
            }
          }
        }
      },
      params.signal,
    );

    if (receipt && observedTotalTokens > 0) {
      reconcileApiKeyTokens(receipt.keyId, receipt.reservedTokens, observedTotalTokens);
    }

    if (!emittedText && !params.signal?.aborted) {
      throw new AiProviderError({
        status: 502,
        code: "UPSTREAM_ERROR",
        provider: "gemini",
        model,
        message: "Gemini returned an empty response. Please try rephrasing or retrying.",
      });
    }
  } catch (streamErr) {
    const isAuthOrRateLimit =
      (streamErr instanceof AiProviderError && [401, 403, 429].includes(streamErr.status)) ||
      (streamErr as { status?: number })?.status === 429;

    if (emittedText || params.signal?.aborted || isAuthOrRateLimit) {
      throw streamErr;
    }

    // If streaming stalled or returned no text, fall back to standard generateContent (which AI Actions use)
    const nonStreamResult = await callGeminiGenerateContent({
      ...params,
      _skipBudgetCheck: true,
    });
    params.onModelResolved?.(nonStreamResult.model);
    if (nonStreamResult.webCitations.length > 0) {
      params.onWebCitations?.(nonStreamResult.webCitations);
    }
    if (!nonStreamResult.text) {
      throw streamErr;
    }
    params.onToken(nonStreamResult.text);
  }
}

const CLAUDE_PROMPT_CACHE_MIN_CHARS = 4_000;

function buildClaudeSystemField(systemPrompt?: string) {
  if (!systemPrompt) return undefined;
  if (systemPrompt.length >= CLAUDE_PROMPT_CACHE_MIN_CHARS) {
    return [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
  }
  return systemPrompt;
}

export async function callClaudeMessages(params: {
  apiKey: string;
  systemPrompt?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<string> {
  const inputChars =
    (params.systemPrompt?.length ?? 0) +
    params.messages.reduce((sum, m) => sum + m.content.length, 0);
  const receipt = consumeApiKeyBudget({
    apiKey: params.apiKey,
    provider: "claude",
    estimatedInputTokens: Math.max(1, Math.ceil(inputChars / 4)),
    reservedOutputTokens: params.maxTokens,
  });

  const systemField = buildClaudeSystemField(params.systemPrompt);
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: CLAUDE_DEFAULT_MODEL,
      max_tokens: params.maxTokens,
      ...(systemField ? { system: systemField } : {}),
      messages: params.messages,
    }),
    signal: params.signal,
  });

  const payload = (await response.json().catch(() => null)) as any;
  if (!response.ok) {
    throw new AiProviderError({
      status: response.status,
      code: response.status === 429 ? "RATE_LIMIT_EXCEEDED" : response.status === 401 ? "INVALID_API_KEY" : "UPSTREAM_ERROR",
      provider: "claude",
      model: CLAUDE_DEFAULT_MODEL,
      retryAfterSeconds: parseRetryAfterSeconds(response.headers.get("retry-after"), ""),
      message: payload?.error?.message ?? `Claude request failed (${response.status})`,
    });
  }

  const totalTokens =
    Number(payload?.usage?.input_tokens ?? 0) + Number(payload?.usage?.output_tokens ?? 0);
  if (totalTokens > 0) {
    reconcileApiKeyTokens(receipt.keyId, receipt.reservedTokens, totalTokens);
  }

  return (payload?.content ?? [])
    .filter((block: any) => block?.type === "text")
    .map((block: any) => block.text ?? "")
    .join("")
    .trim();
}

export async function streamClaudeMessages(params: {
  apiKey: string;
  systemPrompt?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxTokens: number;
  signal?: AbortSignal;
  onToken: (text: string) => void;
  onModelResolved?: (model: string) => void;
}): Promise<void> {
  const inputChars =
    (params.systemPrompt?.length ?? 0) +
    params.messages.reduce((sum, m) => sum + m.content.length, 0);
  consumeApiKeyBudget({
    apiKey: params.apiKey,
    provider: "claude",
    estimatedInputTokens: Math.max(1, Math.ceil(inputChars / 4)),
    reservedOutputTokens: params.maxTokens,
  });

  const systemField = buildClaudeSystemField(params.systemPrompt);
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: CLAUDE_DEFAULT_MODEL,
      max_tokens: params.maxTokens,
      stream: true,
      ...(systemField ? { system: systemField } : {}),
      messages: params.messages,
    }),
    signal: params.signal,
  });

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as any;
    throw new AiProviderError({
      status: response.status,
      code: response.status === 429 ? "RATE_LIMIT_EXCEEDED" : response.status === 401 ? "INVALID_API_KEY" : "UPSTREAM_ERROR",
      provider: "claude",
      model: CLAUDE_DEFAULT_MODEL,
      retryAfterSeconds: parseRetryAfterSeconds(response.headers.get("retry-after"), ""),
      message: payload?.error?.message ?? `Claude streaming failed (${response.status})`,
    });
  }

  await readSseEvents(response.body, (dataLines) => {
    const joined = dataLines.join("\n");
    try {
      const parsed = JSON.parse(joined);
      if (parsed?.type === "message_start" && typeof parsed?.message?.model === "string") {
        params.onModelResolved?.(parsed.message.model);
      } else if (parsed?.type === "content_block_delta" && typeof parsed?.delta?.text === "string") {
        params.onToken(parsed.delta.text);
      }
    } catch {
      // Ignore control frames
    }
  });
}

export async function callOpenAIChat(params: {
  apiKey: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<string> {
  const inputChars = params.messages.reduce((sum, m) => sum + m.content.length, 0);
  const receipt = consumeApiKeyBudget({
    apiKey: params.apiKey,
    provider: "openai",
    estimatedInputTokens: Math.max(1, Math.ceil(inputChars / 4)),
    reservedOutputTokens: params.maxTokens,
  });

  const client = new OpenAI({ apiKey: params.apiKey });
  const resp = await client.chat.completions.create(
    {
      model: OPENAI_DEFAULT_MODEL,
      messages: params.messages,
      max_tokens: params.maxTokens,
      temperature: 0.2,
    },
    { signal: params.signal },
  );
  if (typeof resp.usage?.total_tokens === "number") {
    reconcileApiKeyTokens(receipt.keyId, receipt.reservedTokens, resp.usage.total_tokens);
  }
  return resp.choices[0]?.message?.content?.trim() ?? "";
}

export interface OllamaStatus {
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModels: string[];
  error?: string;
}

export function isDedicatedOcrOllamaModel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower || isEmbeddingOnlyOllamaModel(lower)) return false;
  return (
    lower.includes("lightonocr") ||
    lower.includes("olmocr") ||
    lower.includes("deepseek-ocr") ||
    lower.includes("paddleocr") ||
    lower.includes("got-ocr") ||
    /(?:^|[-_:/])ocr(?:$|[-_:/0-9])/i.test(lower)
  );
}

export function isVisionCapableOllamaModel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower || isEmbeddingOnlyOllamaModel(lower)) return false;

  if (
    isDedicatedOcrOllamaModel(lower) ||
    lower.includes("vision") ||
    lower.includes("llava") ||
    lower.includes("moondream") ||
    lower.includes("minicpm-v") ||
    lower.includes("pixtral") ||
    lower.includes("internvl") ||
    lower.includes("granite-vision") ||
    /(?:^|[-_:/])vl(?:$|[-_:/0-9])/i.test(lower) ||
    /\d+vl(?:$|[:_-])/.test(lower) ||
    lower.startsWith("llama4")
  ) {
    return true;
  }
  if (lower.startsWith("gemma3") && !lower.includes(":1b")) {
    return true;
  }
  if (lower.startsWith("mistral-small3.1") || lower.startsWith("mistral-small3.2")) {
    return true;
  }
  return false;
}

function hasVisionFamily(families: unknown): boolean {
  if (!Array.isArray(families)) return false;
  return families.some((f) => {
    if (typeof f !== "string") return false;
    const lower = f.toLowerCase();
    return (
      lower === "clip" ||
      lower === "mllama" ||
      lower.includes("vision") ||
      lower.includes("vl")
    );
  });
}

async function checkOllamaModelVision(
  baseUrl: string,
  modelName: string,
  tagFamilies?: unknown,
): Promise<boolean> {
  if (hasVisionFamily(tagFamilies)) return true;

  try {
    const res = await fetch(`${baseUrl}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelName }),
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as any;
      if (Array.isArray(data?.capabilities)) {
        return data.capabilities.includes("vision") || isVisionCapableOllamaModel(modelName);
      }
      if (hasVisionFamily(data?.details?.families)) {
        return true;
      }
    }
  } catch {
    // Fall back to model name heuristic if /api/show is slow or unavailable
  }

  return isVisionCapableOllamaModel(modelName);
}

export function normalizeOllamaBaseUrl(raw?: string | null): string {
  const candidate = raw?.trim() || getEnvKey("OLLAMA_BASE_URL") || OLLAMA_DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid Ollama URL: "${candidate}"`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Ollama URL must use http:// or https://");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function isEmbeddingOnlyOllamaModel(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("embed") ||
    lower.includes("minilm") ||
    lower.includes("bge-")
  );
}

/** Probe a local/remote Ollama instance for availability and installed models */
export async function getOllamaStatus(baseUrl?: string | null): Promise<OllamaStatus> {
  let resolvedBaseUrl: string;
  try {
    resolvedBaseUrl = normalizeOllamaBaseUrl(baseUrl);
  } catch (err) {
    return {
      available: false,
      baseUrl: baseUrl?.trim() || OLLAMA_DEFAULT_BASE_URL,
      models: [],
      visionModels: [],
      error: err instanceof Error ? err.message : "Invalid Ollama URL",
    };
  }

  try {
    const res = await fetch(`${resolvedBaseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return {
        available: false,
        baseUrl: resolvedBaseUrl,
        models: [],
        visionModels: [],
        error: `Ollama responded with HTTP ${res.status}`,
      };
    }
    const payload = (await res.json().catch(() => null)) as any;
    const rawModels: any[] = Array.isArray(payload?.models) ? payload.models : [];
    const models: string[] = rawModels
      .map((m) => (typeof m?.name === "string" ? m.name : ""))
      .filter(Boolean);

    const visionChecks = await Promise.all(
      rawModels.slice(0, 12).map(async (entry) => {
        const name = typeof entry?.name === "string" ? entry.name : "";
        if (!name) return null;
        const supportsVision = await checkOllamaModelVision(
          resolvedBaseUrl,
          name,
          entry?.details?.families,
        );
        return supportsVision ? name : null;
      }),
    );
    const visionModels = visionChecks.filter((name): name is string => !!name);

    return { available: true, baseUrl: resolvedBaseUrl, models, visionModels };
  } catch (err) {
    return {
      available: false,
      baseUrl: resolvedBaseUrl,
      models: [],
      visionModels: [],
      error:
        err instanceof Error
          ? err.message
          : `Could not connect to Ollama at ${resolvedBaseUrl}`,
    };
  }
}

export async function resolveOllamaModel(baseUrl: string, requestedModel?: string | null): Promise<string> {
  if (requestedModel?.trim()) return requestedModel.trim();
  const envModel = getEnvKey("OLLAMA_MODEL");
  if (envModel) return envModel;

  const status = await getOllamaStatus(baseUrl);
  if (status.available && status.models.length > 0) {
    const generalChatModel = status.models.find(
      (name) => !isEmbeddingOnlyOllamaModel(name) && !isDedicatedOcrOllamaModel(name),
    );
    if (generalChatModel) return generalChatModel;
    const chatModel = status.models.find((name) => !isEmbeddingOnlyOllamaModel(name));
    return chatModel ?? status.models[0]!;
  }
  return OLLAMA_DEFAULT_MODEL;
}

export async function resolveOllamaOcrModel(
  baseUrl: string,
  requestedOcrModel?: string | null,
  requestedChatModel?: string | null,
): Promise<string> {
  if (requestedOcrModel?.trim()) return requestedOcrModel.trim();

  const status = await getOllamaStatus(baseUrl);
  if (status.available) {
    const dedicatedOcr =
      status.visionModels.find(isDedicatedOcrOllamaModel) ??
      status.models.find(isDedicatedOcrOllamaModel);
    if (dedicatedOcr) return dedicatedOcr;
  }

  const chat = requestedChatModel?.trim();
  if (
    chat &&
    (isVisionCapableOllamaModel(chat) ||
      (status.available && status.visionModels.includes(chat)))
  ) {
    return chat;
  }

  if (status.available && status.visionModels.length > 0) {
    return status.visionModels[0]!;
  }

  return resolveOllamaModel(baseUrl, requestedChatModel);
}

function formatOllamaConnectionError(baseUrl: string, err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  return new Error(
    `Cannot reach Ollama at ${baseUrl} (${msg}). Make sure Ollama is running (ollama serve) and a model is pulled (e.g. ollama pull llama3.2).`,
  );
}

export async function callOllamaChat(params: {
  baseUrl?: string | null;
  model?: string | null;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string; images?: string[] }>;
  signal?: AbortSignal;
}): Promise<string> {
  const baseUrl = normalizeOllamaBaseUrl(params.baseUrl);
  const model = await resolveOllamaModel(baseUrl, params.model);

  let response: globalThis.Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: params.messages,
        stream: false,
        options: { temperature: 0.2 },
      }),
      signal: params.signal,
    });
  } catch (err) {
    throw formatOllamaConnectionError(baseUrl, err);
  }

  const payload = (await response.json().catch(() => null)) as any;
  if (!response.ok || payload?.error) {
    const errMsg = payload?.error ?? `Ollama request failed (${response.status})`;
    throw new Error(
      errMsg.includes("not found")
        ? `Ollama model "${model}" is not installed. Run: ollama pull ${model}`
        : errMsg,
    );
  }

  return String(payload?.message?.content ?? "").trim();
}

export async function streamOllamaChat(params: {
  baseUrl?: string | null;
  model?: string | null;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  signal?: AbortSignal;
  onToken: (text: string) => void;
}): Promise<void> {
  const baseUrl = normalizeOllamaBaseUrl(params.baseUrl);
  const model = await resolveOllamaModel(baseUrl, params.model);

  let response: globalThis.Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: params.messages,
        stream: true,
        options: { temperature: 0.2 },
      }),
      signal: params.signal,
    });
  } catch (err) {
    throw formatOllamaConnectionError(baseUrl, err);
  }

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as any;
    const errMsg = payload?.error ?? `Ollama streaming failed (${response.status})`;
    throw new Error(
      errMsg.includes("not found")
        ? `Ollama model "${model}" is not installed. Run: ollama pull ${model}`
        : errMsg,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf("\n");

      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed?.error) {
          throw new Error(String(parsed.error));
        }
        const token = parsed?.message?.content;
        if (typeof token === "string" && token.length > 0) {
          params.onToken(token);
        }
      } catch (err) {
        if (err instanceof SyntaxError) continue;
        throw err;
      }
    }
  }
}
