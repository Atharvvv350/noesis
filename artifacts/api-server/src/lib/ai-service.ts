import crypto from "crypto";
import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt } from "./encrypt.js";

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

export const GEMINI_DEFAULT_MODEL = "gemini-flash-latest";
export const GEMINI_LITE_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_FALLBACK_LITE_MODEL = "gemini-flash-lite-latest";
export const GEMINI_STABLE_FLASH_MODEL = "gemini-2.5-flash";
export const GEMINI_STABLE_LITE_MODEL = "gemini-2.5-flash-lite";
export const OPENAI_DEFAULT_MODEL = "gpt-4o-mini";
export const CLAUDE_DEFAULT_MODEL = "claude-sonnet-4-20250514";
export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";
export const OLLAMA_DEFAULT_MODEL = "llama3.2";

const QUERY_CACHE_TTL_MS = 30 * 60 * 1000;
const QUERY_CACHE_MAX = 250;
const EMBEDDING_BACKOFF_MS = 2 * 60 * 1000;

const queryEmbeddingCache = new Map<string, { embedding: number[]; expiresAt: number }>();
const embeddingCooldownUntil = new Map<string, number>();

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getEnvKey(name: string): string | null {
  const val = process.env[name]?.trim();
  return val ? val : null;
}

function safeDecrypt(ciphertext: string | null | undefined): string | null {
  if (!ciphertext) return null;
  try {
    const decrypted = decrypt(ciphertext).trim();
    return decrypted || null;
  } catch {
    return null;
  }
}

function resolveStoredOrEnvKey(
  ciphertext: string | null | undefined,
  envName: string,
): { key: string | null; decryptError: boolean } {
  if (ciphertext) {
    const decrypted = safeDecrypt(ciphertext);
    if (decrypted) {
      return { key: decrypted, decryptError: false };
    }
    // Saved BYOK key exists but failed decryption; do not silently substitute a stale .env key
    return { key: null, decryptError: true };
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

  const geminiResolved = resolveStoredOrEnvKey(profile?.byok_gemini_key, "GEMINI_API_KEY");
  const openaiResolved = resolveStoredOrEnvKey(profile?.byok_openai_key, "OPENAI_API_KEY");
  const claudeResolved = resolveStoredOrEnvKey(profile?.byok_claude_key, "CLAUDE_API_KEY");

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
  keys?: { openaiKey?: string | null; geminiKey?: string | null },
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const activeOpenAiKey = keys?.openaiKey ?? getEnvKey("OPENAI_API_KEY");
  const activeGeminiKey = keys?.geminiKey ?? getEnvKey("GEMINI_API_KEY");

  if (activeOpenAiKey && !isEmbeddingCoolingDown(activeOpenAiKey)) {
    try {
      const client = new OpenAI({ apiKey: activeOpenAiKey });
      const response = await client.embeddings.create({
        model: "text-embedding-3-small",
        input: texts,
        dimensions: 1536,
      });
      const ordered = [...response.data].sort((a, b) => a.index - b.index);
      if (ordered.length !== texts.length) {
        throw new Error("OpenAI returned mismatched embedding count.");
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
      throw new Error("Gemini embedding API is temporarily cooling down after a quota limit.");
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${encodeURIComponent(activeGeminiKey)}`,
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
      if (res.status === 429 || res.status === 503 || isQuotaErrorMessage(errMsg)) {
        markEmbeddingQuotaHit(activeGeminiKey);
      }
      throw new Error(`Gemini Embedding Error: ${errMsg}`);
    }

    const embeddings = data?.embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
      throw new Error("Gemini returned invalid batch embedding format.");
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

  const [vector] = await generateEmbeddingsBatch([text], keys);
  if (!vector) throw new Error("Empty embedding returned.");

  if (queryEmbeddingCache.size >= QUERY_CACHE_MAX) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (oldestKey) queryEmbeddingCache.delete(oldestKey);
  }
  queryEmbeddingCache.set(cacheKey, { embedding: vector, expiresAt: now + QUERY_CACHE_TTL_MS });
  return vector;
}

type ThinkingConfigMode = "minimal" | "budget0" | "none";

function getPreferredThinkingMode(model: string): ThinkingConfigMode {
  if (model.includes("2.5")) return "budget0";
  return "minimal";
}

function buildThinkingConfigForMode(mode: ThinkingConfigMode): Record<string, unknown> | undefined {
  if (mode === "budget0") return { thinkingBudget: 0 };
  if (mode === "minimal") return { thinkingLevel: "minimal" };
  return undefined;
}

function isModelFallbackError(status: number, message: string): boolean {
  if (
    status === 429 ||
    status === 404 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    isQuotaErrorMessage(message)
  ) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes("no longer available") ||
    lower.includes("not found") ||
    lower.includes("high demand") ||
    lower.includes("unavailable") ||
    lower.includes("overloaded")
  );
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
  return {
    ...(params.systemPrompt
      ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } }
      : {}),
    contents: params.contents.map((c) => ({
      role: c.role === "assistant" ? "model" : c.role,
      parts: c.parts,
    })),
    ...(params.enableGoogleSearch ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: {
      temperature: params.enableGoogleSearch ? 0.3 : 0.2,
      maxOutputTokens: params.maxOutputTokens,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  };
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
}

const GEMINI_FALLBACK_HEADER_TIMEOUT_MS = 8_000;

/**
 * Send a Gemini generateContent or streamGenerateContent request with automatic
 * thinking-config fallback and lite-model fallback on high-demand (503) / quota errors.
 */
async function fetchGeminiWithModelFallback(
  params: GeminiRequestParams,
  endpointSuffix: "generateContent" | "streamGenerateContent?alt=sse",
): Promise<globalThis.Response> {
  const primaryModel = params.model ?? GEMINI_DEFAULT_MODEL;
  const candidateModels = Array.from(
    new Set([
      primaryModel,
      GEMINI_LITE_MODEL,
      GEMINI_STABLE_FLASH_MODEL,
      GEMINI_STABLE_LITE_MODEL,
      GEMINI_FALLBACK_LITE_MODEL,
    ]),
  );

  let lastErrorMessage = "Gemini request failed";

  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i]!;
    const hasMoreFallbacks = i < candidateModels.length - 1;
    const separator = endpointSuffix.includes("?") ? "&" : "?";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${endpointSuffix}${separator}key=${encodeURIComponent(params.apiKey)}`;

    const post = async (thinkingMode: ThinkingConfigMode) => {
      // Bound header wait when another fallback model is available so a hung primary swaps fast
      const headerController = new AbortController();
      let timedOutOnHeaders = false;
      const onParentAbort = () => headerController.abort();
      params.signal?.addEventListener("abort", onParentAbort, { once: true });
      const headerTimer = hasMoreFallbacks
        ? setTimeout(() => {
            timedOutOnHeaders = true;
            headerController.abort();
          }, GEMINI_FALLBACK_HEADER_TIMEOUT_MS)
        : null;

      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildGeminiBody({ ...params, model, thinkingMode })),
          signal: headerController.signal,
        });
        if (headerTimer) clearTimeout(headerTimer);
        params.signal?.removeEventListener("abort", onParentAbort);
        return resp;
      } catch (err) {
        if (headerTimer) clearTimeout(headerTimer);
        params.signal?.removeEventListener("abort", onParentAbort);
        if (timedOutOnHeaders && !params.signal?.aborted) {
          throw new Error(`Model ${model} timed out while opening stream (503 fallback eligible)`);
        }
        throw err;
      }
    };

    const preferredMode: ThinkingConfigMode = params.disableThinking
      ? getPreferredThinkingMode(model)
      : "none";
    const alternateMode: ThinkingConfigMode | null = params.disableThinking
      ? preferredMode === "minimal"
        ? "budget0"
        : "minimal"
      : null;

    let response: globalThis.Response;
    try {
      response = await post(preferredMode);
    } catch (err) {
      if (params.signal?.aborted || !hasMoreFallbacks) throw err;
      lastErrorMessage = err instanceof Error ? err.message : "Gemini request timed out";
      continue;
    }

    if (response.ok) return response;

    let payload = (await response.json().catch(() => null)) as any;
    let errMsg = String(payload?.error?.message ?? "");

    if (params.disableThinking && errMsg.toLowerCase().includes("thinking")) {
      const retryModes: ThinkingConfigMode[] = [
        ...(alternateMode ? [alternateMode] : []),
        "none",
      ];
      for (const mode of retryModes) {
        response = await post(mode);
        if (response.ok) return response;
        payload = (await response.json().catch(() => null)) as any;
        errMsg = String(payload?.error?.message ?? "");
        if (!errMsg.toLowerCase().includes("thinking")) break;
      }
    }

    lastErrorMessage = errMsg || `Gemini request failed (${response.status})`;
    if (!isModelFallbackError(response.status, lastErrorMessage)) {
      throw new Error(lastErrorMessage);
    }
  }

  throw new Error(lastErrorMessage);
}

export async function callGeminiGenerateContent(
  params: GeminiRequestParams,
): Promise<{ text: string; webCitations: WebCitation[] }> {
  const response = await fetchGeminiWithModelFallback(params, "generateContent");
  const payload = (await response.json().catch(() => null)) as any;
  return {
    text: extractGeminiText(payload).trim(),
    webCitations: extractGeminiWebCitations(payload),
  };
}

/** Parse an SSE ReadableStream incrementally, normalizing CRLF delimiters and flushing trailing frames at EOF. */
async function readSseEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (dataLines: string[]) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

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

/** Stream Gemini responses incrementally via streamGenerateContent?alt=sse with lite fallback */
export async function streamGeminiGenerateContent(
  params: GeminiRequestParams & {
    onToken: (text: string) => void;
    onWebCitations?: (citations: WebCitation[]) => void;
  },
): Promise<void> {
  const response = await fetchGeminiWithModelFallback(params, "streamGenerateContent?alt=sse");
  if (!response.body) {
    throw new Error("Gemini streaming failed: empty response body");
  }

  const seenWebUrls = new Set<string>();
  let emittedText = false;

  await readSseEvents(response.body, (dataLines) => {
    for (const parsed of parseGeminiSsePayloads(dataLines)) {
      const errorMessage = (parsed as { error?: { message?: unknown } })?.error?.message;
      if (typeof errorMessage === "string" && errorMessage.trim()) {
        throw new Error(`Gemini streaming failed: ${errorMessage}`);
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
  });

  if (!emittedText && !params.signal?.aborted) {
    throw new Error("Gemini streaming failed: empty response from model");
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
    throw new Error(payload?.error?.message ?? `Claude request failed (${response.status})`);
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
}): Promise<void> {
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
    throw new Error(payload?.error?.message ?? `Claude streaming failed (${response.status})`);
  }

  await readSseEvents(response.body, (dataLines) => {
    const joined = dataLines.join("\n");
    try {
      const parsed = JSON.parse(joined);
      if (parsed?.type === "content_block_delta" && typeof parsed?.delta?.text === "string") {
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
  return resp.choices[0]?.message?.content?.trim() ?? "";
}

export interface OllamaStatus {
  available: boolean;
  baseUrl: string;
  models: string[];
  visionModels: string[];
  error?: string;
}

export function isVisionCapableOllamaModel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower || isEmbeddingOnlyOllamaModel(lower)) return false;

  if (
    lower.includes("vision") ||
    lower.includes("llava") ||
    lower.includes("moondream") ||
    lower.includes("minicpm-v") ||
    lower.includes("pixtral") ||
    lower.includes("internvl") ||
    lower.includes("olmocr") ||
    lower.includes("deepseek-ocr") ||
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
        return data.capabilities.includes("vision");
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
    const chatModel = status.models.find((name) => !isEmbeddingOnlyOllamaModel(name));
    return chatModel ?? status.models[0]!;
  }
  return OLLAMA_DEFAULT_MODEL;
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
