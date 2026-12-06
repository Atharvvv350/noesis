import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import OpenAI from "openai";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";
import {
  assessAiActionIntensity,
  assessChatIntensity,
  callClaudeMessages,
  callGeminiGenerateContent,
  callOllamaChat,
  callOpenAIChat,
  CLAUDE_DEFAULT_MODEL,
  generateEmbedding,
  getOllamaStatus,
  isEmbeddingCoolingDown,
  isVisionCapableOllamaModel,
  normalizeAutoRoutingMode,
  normalizeOllamaBaseUrl,
  OPENAI_DEFAULT_MODEL,
  resolveOllamaModel,
  resolveUserAiKeys,
  selectCloudProvider,
  sha256,
  streamClaudeMessages,
  streamGeminiGenerateContent,
  streamOllamaChat,
  type AiProvider,
  type AutoRoutingMode,
  type ResolvedAiKeys,
  type TaskIntensity,
  type WebCitation,
} from "../lib/ai-service.js";
import { syncNoteEmbeddings } from "../lib/embedding-sync.js";
import { rateLimit } from "../lib/rateLimit.js";

const router = Router();
const upload = multer({
  limits: {
    fieldSize: 16 * 1024 * 1024,
    fileSize: 16 * 1024 * 1024,
  },
});

const aiRateLimit = rateLimit(20, 60_000);

// In-memory LRU caches to eliminate repeat API calls even before SQL migration is run
const MAX_MEM_CACHE = 200;
const CHAT_RESPONSE_CACHE_TTL_MS = 5 * 60 * 1000;
const ocrTextMemoryCache = new Map<string, string>();
const actionMemoryCache = new Map<string, { result: string; provider: string; model?: string }>();
const chatResponseCache = new Map<
  string,
  {
    answer: string;
    provider: AiProvider;
    model?: string;
    citations: Array<{ note_id: string; title: string; similarity: number }>;
    expiresAt: number;
  }
>();

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_MEM_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, value);
}

function optionalMultipartNone(req: Request, res: Response, next: NextFunction) {
  const contentType = req.headers["content-type"] ?? "";
  if (contentType.includes("multipart/form-data")) {
    upload.none()(req, res, next);
    return;
  }
  next();
}

function classifyAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : "AI service encountered an error.";
  const lower = raw.toLowerCase();

  if (
    lower.includes("api key") ||
    lower.includes("invalid_api_key") ||
    lower.includes("authentication") ||
    lower.includes("unauthorized") ||
    lower.includes("permission denied") ||
    lower.includes("401")
  ) {
    return {
      status: 401,
      message: `API key rejected by provider: ${raw}. Please check your key in Settings.`,
    };
  }
  if (
    lower.includes("quota") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate") ||
    lower.includes("billing") ||
    lower.includes("429")
  ) {
    return {
      status: 429,
      message: "API quota or rate limit exceeded. Please add or update your BYOK key in Settings.",
    };
  }
  if (
    lower.includes("high demand") ||
    lower.includes("unavailable") ||
    lower.includes("overloaded") ||
    lower.includes("503")
  ) {
    return {
      status: 503,
      message:
        "Google Gemini is temporarily experiencing high demand (503). Please retry in a moment or switch AI engines.",
    };
  }
  if (lower.includes("cannot reach ollama") || lower.includes("econnrefused")) {
    return { status: 503, message: raw };
  }
  if (lower.includes("ollama model") && lower.includes("not installed")) {
    return { status: 400, message: raw };
  }
  return { status: 500, message: raw };
}

interface EffectiveProviderResolution {
  provider: AiProvider | null;
  isAutoMode: boolean;
  autoSwitchedToLocal: boolean;
}

function resolveExplicitLockedProvider(
  candidate: string | undefined,
  keys: ResolvedAiKeys,
): AiProvider | null {
  if (candidate === "ollama") return "ollama";
  if (candidate === "gemini") {
    if (keys.geminiDecryptError) {
      throw new Error(
        "Your saved Gemini API key could not be decrypted. Please re-enter and save your Gemini key in Settings.",
      );
    }
    if (!keys.geminiKey) {
      throw new Error(
        "No Gemini API key is configured. Add a Gemini key in Settings or switch AI engines.",
      );
    }
    return "gemini";
  }
  if (candidate === "openai") {
    if (keys.openaiDecryptError) {
      throw new Error(
        "Your saved OpenAI API key could not be decrypted. Please re-enter and save your OpenAI key in Settings.",
      );
    }
    if (!keys.openaiKey) {
      throw new Error(
        "No OpenAI API key is configured. Add an OpenAI key in Settings or switch AI engines.",
      );
    }
    return "openai";
  }
  if (candidate === "claude") {
    if (keys.claudeDecryptError) {
      throw new Error(
        "Your saved Claude API key could not be decrypted. Please re-enter and save your Claude key in Settings.",
      );
    }
    if (!keys.claudeKey) {
      throw new Error(
        "No Claude API key is configured. Add a Claude key in Settings or switch AI engines.",
      );
    }
    return "claude";
  }
  return null;
}

async function resolveEffectiveProvider(
  keys: ResolvedAiKeys,
  requestedProvider?: string,
  ollamaBaseUrl?: string,
  options?: {
    routingMode?: AutoRoutingMode;
    intensity?: TaskIntensity;
  },
): Promise<EffectiveProviderResolution> {
  // Explicit user selection strictly locks the provider with zero auto switching
  const explicitlyRequested = resolveExplicitLockedProvider(requestedProvider, keys);
  if (explicitlyRequested) {
    return { provider: explicitlyRequested, isAutoMode: false, autoSwitchedToLocal: false };
  }

  // Respect saved explicit DB preference only when request did not explicitly select "auto"
  const dbCandidate = requestedProvider === "auto" ? "auto" : keys.preferredProvider;
  const dbLocked = resolveExplicitLockedProvider(dbCandidate, keys);
  if (dbLocked) {
    return { provider: dbLocked, isAutoMode: false, autoSwitchedToLocal: false };
  }

  const routingMode = options?.routingMode ?? "cloud_first";
  const intensity = options?.intensity ?? "high";
  const cloudProvider = selectCloudProvider(keys);

  if (keys.geminiDecryptError && !cloudProvider && intensity === "high") {
    throw new Error(
      "Your saved Gemini API key could not be decrypted. Please re-enter and save your Gemini key in Settings.",
    );
  }

  // Under Auto: Smart Hybrid, route low-intensity tasks to running local Ollama first
  if (routingMode === "smart_hybrid" && intensity === "low") {
    const ollamaStatus = await getOllamaStatus(ollamaBaseUrl);
    if (ollamaStatus.available) {
      return { provider: "ollama", isAutoMode: true, autoSwitchedToLocal: true };
    }
    return { provider: cloudProvider, isAutoMode: true, autoSwitchedToLocal: false };
  }

  if (cloudProvider) {
    return { provider: cloudProvider, isAutoMode: true, autoSwitchedToLocal: false };
  }

  const ollamaStatus = await getOllamaStatus(ollamaBaseUrl);
  return {
    provider: ollamaStatus.available ? "ollama" : null,
    isAutoMode: true,
    autoSwitchedToLocal: false,
  };
}

async function runEditorActionWithProvider(params: {
  provider: AiProvider;
  keys: ResolvedAiKeys;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  const { provider, keys, ollamaBaseUrl, ollamaModel, systemPrompt, userPrompt } = params;
  if (provider === "ollama") {
    return callOllamaChat({
      baseUrl: ollamaBaseUrl,
      model: ollamaModel,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
  }
  if (provider === "gemini" && keys.geminiKey) {
    const resp = await callGeminiGenerateContent({
      apiKey: keys.geminiKey,
      systemPrompt,
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      maxOutputTokens: 1500,
      disableThinking: true,
    });
    return resp.text;
  }
  if (provider === "openai" && keys.openaiKey) {
    return callOpenAIChat({
      apiKey: keys.openaiKey,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      maxTokens: 1500,
    });
  }
  if (provider === "claude" && keys.claudeKey) {
    return callClaudeMessages({
      apiKey: keys.claudeKey,
      systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      maxTokens: 1500,
    });
  }
  throw new Error(`Provider ${provider} is not configured`);
}

async function runChatStreamWithProvider(params: {
  provider: AiProvider;
  keys: ResolvedAiKeys;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  systemPrompt: string;
  recentHistory: { role: "user" | "assistant"; content: string }[];
  message: string;
  mode: "notebook" | "web";
  signal: AbortSignal;
  onToken: (text: string) => void;
  onWebCitations: (citations: WebCitation[]) => void;
}): Promise<void> {
  const {
    provider,
    keys,
    ollamaBaseUrl,
    ollamaModel,
    systemPrompt,
    recentHistory,
    message,
    mode,
    signal,
    onToken,
    onWebCitations,
  } = params;

  if (provider === "ollama") {
    await streamOllamaChat({
      baseUrl: ollamaBaseUrl,
      model: ollamaModel,
      messages: [
        { role: "system", content: systemPrompt },
        ...recentHistory,
        { role: "user", content: message },
      ],
      signal,
      onToken,
    });
    return;
  }

  if (provider === "gemini" && keys.geminiKey) {
    await streamGeminiGenerateContent({
      apiKey: keys.geminiKey,
      systemPrompt,
      contents: [
        ...recentHistory.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        { role: "user", parts: [{ text: message }] },
      ],
      maxOutputTokens: mode === "notebook" ? 1200 : 1500,
      disableThinking: true,
      enableGoogleSearch: mode === "web",
      signal,
      onToken,
      onWebCitations,
    });
    return;
  }

  if (provider === "claude" && keys.claudeKey) {
    await streamClaudeMessages({
      apiKey: keys.claudeKey,
      systemPrompt,
      messages: [...recentHistory, { role: "user", content: message }],
      maxTokens: mode === "notebook" ? 1200 : 1500,
      signal,
      onToken,
    });
    return;
  }

  if (keys.openaiKey) {
    const client = new OpenAI({ apiKey: keys.openaiKey });
    const stream = await client.chat.completions.create(
      {
        model: OPENAI_DEFAULT_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          ...recentHistory,
          { role: "user", content: message },
        ],
        stream: true,
        max_tokens: mode === "notebook" ? 1200 : 1500,
      },
      { signal },
    );

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        onToken(content);
      }
    }
  }
}

// ── Embed Note (Batch + Chunk-Hash Diffing) ─────────────────────────────────

/** POST /api/notes/:noteId/embed — generate/refresh vector embeddings */
router.post("/notes/:noteId/embed", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);
  const db = getDb(authReq);

  const { data: note, error } = await db
    .from("notes")
    .select("id, notebook_id, plain_text")
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !note) {
    res.status(404).json({ error: "Note not found" });
    return;
  }

  try {
    const result = await syncNoteEmbeddings({
      db,
      noteId,
      notebookId: note.notebook_id,
      userId,
      plainText: note.plain_text ?? "",
      force: true,
    });
    res.json(result);
  } catch (err: unknown) {
    const { status, message } = classifyAiError(err);
    res.status(status).json({ error: `Embedding failed: ${message}` });
  }
});

// ── OCR (With SHA-256 Deduplication Cache) ──────────────────────────────────

const OCR_PROMPT =
  "Transcribe ALL text visible in this image or document verbatim from start to finish. " +
  "Do not summarize, skip lines, or truncate. Preserve logical paragraphs separated by blank lines. " +
  "Return only the extracted text without extra commentary.";

/** POST /api/ocr — extract text from a base64 image or PDF */
router.post("/ocr", requireAuth, aiRateLimit, optionalMultipartNone, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const db = getDb(authReq);
  const { image_base64, mime_type } = req.body as {
    image_base64?: string;
    mime_type?: string;
  };

  if (!image_base64 || !mime_type) {
    res.status(400).json({ error: "image_base64 and mime_type are required" });
    return;
  }

  const allowed = [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
  ];
  if (!allowed.includes(mime_type)) {
    res.status(400).json({
      error: "Unsupported file type. Please upload an image (JPEG, PNG, WebP, GIF) or PDF file.",
    });
    return;
  }

  if (image_base64.length > 13_500_000) {
    res.status(413).json({ error: "File exceeds maximum size limit of 10MB." });
    return;
  }

  const fileHash = sha256(image_base64);
  const memKey = `${authReq.userId}:${fileHash}`;

  // 1. Zero-API-cost OCR cache check (in-memory -> Supabase)
  const memCached = ocrTextMemoryCache.get(memKey);
  if (memCached) {
    res.json({ text: memCached, file_hash: fileHash, cached: true });
    return;
  }

  const { data: dbCached } = await db
    .from("notebook_ocr_files")
    .select("extracted_text")
    .eq("user_id", authReq.userId)
    .eq("file_hash", fileHash)
    .eq("status", "success")
    .not("extracted_text", "is", null)
    .limit(1)
    .maybeSingle();

  if (dbCached?.extracted_text?.trim()) {
    const cachedText = dbCached.extracted_text.trim();
    setBoundedCache(ocrTextMemoryCache, memKey, cachedText);
    res.json({ text: cachedText, file_hash: fileHash, cached: true });
    return;
  }

  try {
    const keys = await resolveUserAiKeys(db, authReq.userId);
    const bodyOpts = req.body as {
      provider?: string;
      ollama_base_url?: string;
      ollama_model?: string;
    };

    if (bodyOpts.provider === "webllm") {
      res.status(400).json({
        error:
          "WebLLM runs text-only models in your browser and does not support image or PDF OCR. Switch to Auto, a cloud provider, or a vision-capable Ollama model.",
      });
      return;
    }

    const { provider: effectiveProvider, isAutoMode } = await resolveEffectiveProvider(
      keys,
      bodyOpts.provider,
      bodyOpts.ollama_base_url,
      { routingMode: "cloud_first", intensity: "high" },
    );

    if (!effectiveProvider) {
      res.status(400).json({
        error:
          "No AI provider configured. Add a Gemini, OpenAI, or Claude key, start local Ollama, or switch to WebLLM in Settings.",
      });
      return;
    }

    let ocrProvider: AiProvider = effectiveProvider;
    if (ocrProvider === "openai" && mime_type === "application/pdf") {
      if (isAutoMode && keys.geminiKey) {
        ocrProvider = "gemini";
      } else if (isAutoMode && keys.claudeKey) {
        ocrProvider = "claude";
      } else {
        res.status(400).json({
          error:
            "OpenAI does not support direct PDF OCR. Switch to Google Gemini, Claude, or Auto.",
        });
        return;
      }
    }

    let text = "";

    if (ocrProvider === "ollama") {
      if (mime_type === "application/pdf") {
        res.status(400).json({
          error:
            "Local Ollama does not support PDF OCR. Upload an image (PNG, JPG, WebP) with a vision model, or switch to Gemini or Claude.",
        });
        return;
      }

      const ollamaStatus = await getOllamaStatus(bodyOpts.ollama_base_url);
      if (!ollamaStatus.available) {
        res.status(503).json({
          error:
            ollamaStatus.error ||
            "Cannot reach local Ollama. Start Ollama with a vision model or switch AI engines in Settings.",
        });
        return;
      }

      const resolvedBaseUrl = normalizeOllamaBaseUrl(bodyOpts.ollama_base_url);
      const activeOllamaModel = await resolveOllamaModel(resolvedBaseUrl, bodyOpts.ollama_model);
      const modelSupportsVision =
        ollamaStatus.visionModels.includes(activeOllamaModel) ||
        isVisionCapableOllamaModel(activeOllamaModel);

      if (!modelSupportsVision) {
        res.status(400).json({
          error: `Ollama model "${activeOllamaModel}" does not support image parsing. Pull a vision model (such as llama3.2-vision, llava, or qwen2.5vl) or switch AI engine in Settings.`,
        });
        return;
      }

      text = await callOllamaChat({
        baseUrl: bodyOpts.ollama_base_url,
        model: activeOllamaModel,
        messages: [
          {
            role: "user",
            content: OCR_PROMPT,
            images: [image_base64],
          },
        ],
      });
    } else if (ocrProvider === "gemini" && keys.geminiKey) {
      const result = await callGeminiGenerateContent({
        apiKey: keys.geminiKey,
        contents: [
          {
            role: "user",
            parts: [
              { text: OCR_PROMPT },
              {
                inlineData: {
                  mimeType: mime_type,
                  data: image_base64,
                },
              },
            ],
          },
        ],
        maxOutputTokens: 4096,
        disableThinking: true,
      });
      text = result.text;
    } else if (ocrProvider === "openai" && keys.openaiKey) {
      const client = new OpenAI({ apiKey: keys.openaiKey });
      const resp = await client.chat.completions.create({
        model: OPENAI_DEFAULT_MODEL,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: OCR_PROMPT },
              {
                type: "image_url",
                image_url: { url: `data:${mime_type};base64,${image_base64}` },
              },
            ],
          },
        ],
        max_tokens: 4096,
      });
      text = resp.choices[0]?.message?.content ?? "";
    } else if (ocrProvider === "claude" && keys.claudeKey) {
      const mediaBlock =
        mime_type === "application/pdf"
          ? {
              type: "document",
              source: {
                type: "base64",
                media_type: "application/pdf",
                data: image_base64,
              },
            }
          : {
              type: "image",
              source: {
                type: "base64",
                media_type: mime_type === "image/jpg" ? "image/jpeg" : mime_type,
                data: image_base64,
              },
            };

      const resp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": keys.claudeKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: CLAUDE_DEFAULT_MODEL,
          max_tokens: 4096,
          messages: [
            {
              role: "user",
              content: [mediaBlock, { type: "text", text: OCR_PROMPT }],
            },
          ],
        }),
      });
      const payload = (await resp.json().catch(() => null)) as any;
      if (!resp.ok) {
        throw new Error(payload?.error?.message ?? `Claude OCR failed (${resp.status})`);
      }
      text = (payload?.content ?? [])
        .filter((b: any) => b?.type === "text")
        .map((b: any) => b.text ?? "")
        .join("");
    } else {
      res.status(400).json({
        error: "PDF OCR requires a Gemini or Claude API key. Please add one in Settings.",
      });
      return;
    }

    const trimmedText = text.trim();
    if (trimmedText) {
      setBoundedCache(ocrTextMemoryCache, memKey, trimmedText);
    }

    res.json({ text: trimmedText, file_hash: fileHash, cached: false });
  } catch (err: unknown) {
    req.log?.error({ err }, "OCR error");
    const { status, message } = classifyAiError(err);
    res.status(status).json({ error: message });
  }
});

// ── Persisted OCR Files per Notebook ────────────────────────────────────────

function isMissingOcrTableError(err: any): boolean {
  const msg = String(err?.message ?? "").toLowerCase();
  return (
    err?.code === "42P01" ||
    err?.code === "PGRST205" ||
    msg.includes("notebook_ocr_files")
  );
}

/** GET /api/notebooks/:notebookId/ocr-files */
router.get("/notebooks/:notebookId/ocr-files", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const db = getDb(authReq);
  const { notebookId } = req.params;

  const { data, error } = await db
    .from("notebook_ocr_files")
    .select(
      "id, notebook_id, note_id, file_name, mime_type, file_size, status, extracted_text, error_message, created_at",
    )
    .eq("notebook_id", notebookId)
    .eq("user_id", authReq.userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    if (isMissingOcrTableError(error)) {
      res.setHeader("X-Ocr-Storage", "fallback");
      res.json([]);
      return;
    }
    res.status(500).json({ error: error.message });
    return;
  }

  res.json(data ?? []);
});

/** POST /api/notebooks/:notebookId/ocr-files */
router.post("/notebooks/:notebookId/ocr-files", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const db = getDb(authReq);
  const notebookId = String(req.params.notebookId);
  const {
    note_id = null,
    file_name,
    mime_type,
    file_size = 0,
    file_hash = null,
    status = "success",
    extracted_text = null,
    error_message = null,
  } = req.body as {
    note_id?: string | null;
    file_name?: string;
    mime_type?: string;
    file_size?: number;
    file_hash?: string | null;
    status?: "success" | "error";
    extracted_text?: string | null;
    error_message?: string | null;
  };

  if (!file_name || !mime_type) {
    res.status(400).json({ error: "file_name and mime_type are required" });
    return;
  }

  const baseRecord = {
    notebook_id: notebookId,
    user_id: authReq.userId,
    note_id,
    file_name,
    mime_type,
    file_size,
    status,
    extracted_text,
    error_message,
  };

  let { data, error } = await db
    .from("notebook_ocr_files")
    .insert({ ...baseRecord, ...(file_hash ? { file_hash } : {}) })
    .select(
      "id, notebook_id, note_id, file_name, mime_type, file_size, status, extracted_text, error_message, created_at",
    )
    .single();

  if (error && file_hash && String(error.message ?? "").includes("file_hash")) {
    const retry = await db
      .from("notebook_ocr_files")
      .insert(baseRecord)
      .select(
        "id, notebook_id, note_id, file_name, mime_type, file_size, status, extracted_text, error_message, created_at",
      )
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    if (isMissingOcrTableError(error)) {
      res.status(201).json({
        id: `local-${Date.now()}`,
        notebook_id: notebookId,
        note_id,
        file_name,
        mime_type,
        file_size,
        status,
        extracted_text,
        error_message,
        created_at: new Date().toISOString(),
      });
      return;
    }
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(201).json(data);
});

/** DELETE /api/ocr-files/:ocrFileId */
router.delete("/ocr-files/:ocrFileId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const db = getDb(authReq);
  const ocrFileId = String(req.params.ocrFileId);

  if (ocrFileId.startsWith("local-")) {
    res.status(204).send();
    return;
  }

  const { error } = await db
    .from("notebook_ocr_files")
    .delete()
    .eq("id", ocrFileId)
    .eq("user_id", authReq.userId);

  if (error && !isMissingOcrTableError(error)) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(204).send();
});

// ── Editor AI Actions (With Response Cache) ─────────────────────────────────

const ACTION_PROMPTS: Record<string, string> = {
  summarize:
    "Summarize the following note text concisely with clear key takeaways and bullet points.",
  improve:
    "Rewrite and polish the following text for clarity, flow, and precision while preserving the original meaning.",
  fix_grammar:
    "Fix grammar, spelling, and punctuation in the following text without changing its tone or structure.",
  extract_tasks:
    "Extract all concrete action items, follow-ups, and open questions from the following text as a clean checklist.",
  expand:
    "Expand on the key ideas in the following text with helpful structure, examples, and supporting detail.",
};

/** POST /api/ai/action — run a structured AI action on editor content */
router.post("/ai/action", requireAuth, aiRateLimit, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const db = getDb(authReq);
  const {
    action,
    text,
    custom_prompt,
    provider: requestedProvider,
    routing_mode,
    ollama_base_url,
    ollama_model,
  } = req.body as {
    action?: string;
    text?: string;
    custom_prompt?: string;
    provider?: string;
    routing_mode?: string;
    ollama_base_url?: string;
    ollama_model?: string;
  };

  if (!action || !text?.trim()) {
    res.status(400).json({ error: "action and non-empty text are required" });
    return;
  }

  const instruction =
    action === "custom" && custom_prompt?.trim()
      ? custom_prompt.trim()
      : ACTION_PROMPTS[action];

  if (!instruction) {
    res.status(400).json({ error: "Unsupported AI action" });
    return;
  }

  const routingMode = normalizeAutoRoutingMode(routing_mode);
  const trimmedInput = text
    .trim()
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, 16_000);
  const intensity = assessAiActionIntensity({
    action,
    textLength: trimmedInput.length,
    customPrompt: custom_prompt,
  });
  const cacheScope =
    requestedProvider && requestedProvider !== "auto" ? requestedProvider : `auto:${routingMode}`;
  const cacheKey = sha256(`${cacheScope}:${action}:${custom_prompt ?? ""}:${trimmedInput}`);
  const memCacheKey = `${authReq.userId}:${cacheKey}`;

  // 1. Check in-memory and DB AI Action Cache (0 tokens on repeat clicks)
  const memHit = actionMemoryCache.get(memCacheKey);
  if (memHit) {
    res.json({ ...memHit, cached: true });
    return;
  }

  const { data: dbHit } = await db
    .from("ai_action_cache")
    .select("result, provider")
    .eq("user_id", authReq.userId)
    .eq("cache_key", cacheKey)
    .maybeSingle();

  if (dbHit?.result) {
    const cachedPayload = { result: dbHit.result, provider: dbHit.provider };
    setBoundedCache(actionMemoryCache, memCacheKey, cachedPayload);
    res.json({ ...cachedPayload, cached: true });
    return;
  }

  try {
    const keys = await resolveUserAiKeys(db, authReq.userId);
    const resolution = await resolveEffectiveProvider(keys, requestedProvider, ollama_base_url, {
      routingMode,
      intensity,
    });
    let provider = resolution.provider;

    if (!provider) {
      res.status(400).json({
        error:
          "No AI provider configured. Add a Gemini, OpenAI, or Claude key, start local Ollama, or switch to WebLLM in Settings.",
      });
      return;
    }

    const systemPrompt =
      "You are an intelligent writing assistant inside a notebook editor. Return clean, directly usable text without conversational filler.";
    const userPrompt = `${instruction}\n\n---\n\n${trimmedInput}`;
    let model: string | undefined =
      provider === "ollama"
        ? await resolveOllamaModel(normalizeOllamaBaseUrl(ollama_base_url), ollama_model)
        : undefined;
    let result = "";

    try {
      result = await runEditorActionWithProvider({
        provider,
        keys,
        ollamaBaseUrl: ollama_base_url,
        ollamaModel: model ?? ollama_model,
        systemPrompt,
        userPrompt,
      });
    } catch (primaryErr) {
      const cloudFallback =
        resolution.isAutoMode && provider === "ollama" ? selectCloudProvider(keys) : null;
      if (!cloudFallback) {
        throw primaryErr;
      }
      req.log?.warn(
        { err: primaryErr, cloudFallback },
        "Smart Hybrid Ollama action failed; falling back to cloud provider",
      );
      provider = cloudFallback;
      model = undefined;
      result = await runEditorActionWithProvider({
        provider,
        keys,
        ollamaBaseUrl: ollama_base_url,
        ollamaModel: ollama_model,
        systemPrompt,
        userPrompt,
      });
    }

    if (result) {
      setBoundedCache(actionMemoryCache, memCacheKey, {
        result,
        provider,
        ...(model ? { model } : {}),
      });
      // Best-effort DB cache persistence (ignored if migration hasn't run yet)
      void db
        .from("ai_action_cache")
        .upsert(
          {
            user_id: authReq.userId,
            cache_key: cacheKey,
            action,
            provider,
            result,
          },
          { onConflict: "user_id,cache_key" },
        );
    }

    res.json({ result, provider, ...(model ? { model } : {}), cached: false });
  } catch (err: unknown) {
    const { status, message } = classifyAiError(err);
    res.status(status).json({ error: message });
  }
});

// ── Chat (Quota-Optimal Hybrid RAG + Web Streaming) ─────────────────────────

const MAX_DIRECT_NOTEBOOK_NOTES = 8;
const MAX_DIRECT_NOTEBOOK_CHARS = 16_000;
const MAX_CONTEXT_CHARS = 6_500;
const NOTEBOOK_WIDE_QUERY_PATTERN =
  /\b(all|every|entire|whole|notebook|summarize|summary|overview|compare|topics|themes|key ideas|action items)\b/i;

function compactPromptText(raw: string): string {
  return raw
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function scoreNoteRelevance(note: { title: string; text: string }, queryTerms: string[]): number {
  if (queryTerms.length === 0) return 0;
  const titleLower = note.title.toLowerCase();
  const bodyLower = note.text.toLowerCase();
  let score = 0;
  for (const term of queryTerms) {
    if (titleLower.includes(term)) score += 4;
    if (bodyLower.includes(term)) score += 1;
  }
  return score;
}

function trimContextChunks(
  chunks: Array<{ note_id: string; similarity: number; chunk_content: string }>,
  noteTitleMap: Record<string, string>,
  maxContextChars = MAX_CONTEXT_CHARS,
): string {
  const parts: string[] = [];
  let totalChars = 0;

  for (const chunk of chunks) {
    const title = noteTitleMap[chunk.note_id] ?? "Note";
    const block = `[Note: "${title}"]\n${compactPromptText(chunk.chunk_content)}`;
    if (totalChars + block.length > maxContextChars && parts.length > 0) {
      break;
    }
    parts.push(block.slice(0, maxContextChars));
    totalChars += block.length;
  }

  return parts.join("\n\n---\n\n");
}

async function buildNotebookChatContext(params: {
  db: ReturnType<typeof getDb>;
  userId: string;
  notebookId: string;
  message: string;
  mode: "notebook" | "web";
  history: { role: "user" | "assistant"; content: string }[];
  keys?: ResolvedAiKeys;
  log?: Request["log"];
  maxContextChars?: number;
  maxHistoryTurns?: number;
  maxHistoryChars?: number;
  allowCloudEmbeddings?: boolean;
}) {
  const {
    db,
    userId,
    notebookId,
    message,
    mode,
    history,
    keys,
    log,
    maxContextChars = MAX_CONTEXT_CHARS,
    maxHistoryTurns = 4,
    maxHistoryChars = 700,
    allowCloudEmbeddings = true,
  } = params;
  let contextChunks: Array<{ note_id: string; similarity: number; chunk_content: string }> = [];
  const noteTitleMap: Record<string, string> = {};
  let latestUpdatedAt = "";
  let omittedTitles: string[] = [];

  if (mode === "notebook") {
    // Step 1: Inspect notebook size first. Small notebooks skip embedding API calls completely!
    const { data: notebookNotes } = await db
      .from("notes")
      .select("id, title, plain_text, content, updated_at")
      .eq("notebook_id", notebookId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(12);

    const nonEmptyNotes = (notebookNotes ?? []).filter(
      (n: any) => (n.plain_text || n.content || "").trim().length > 0,
    );
    latestUpdatedAt = String((notebookNotes?.[0] as any)?.updated_at ?? "");
    const totalChars = nonEmptyNotes.reduce(
      (sum: number, n: any) => sum + String(n.plain_text || n.content).length,
      0,
    );

    for (const n of nonEmptyNotes) {
      noteTitleMap[n.id] = n.title;
    }

    if (
      nonEmptyNotes.length > 0 &&
      nonEmptyNotes.length <= MAX_DIRECT_NOTEBOOK_NOTES &&
      totalChars <= MAX_DIRECT_NOTEBOOK_CHARS
    ) {
      // Zero-embedding fast path: rank notes locally so targeted prompts only pay for relevant notes
      const queryTerms = message
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);
      const isBroadNotebookQuery = NOTEBOOK_WIDE_QUERY_PATTERN.test(message);

      if (!isBroadNotebookQuery && nonEmptyNotes.length > 2 && queryTerms.length > 0) {
        const ranked = nonEmptyNotes
          .map((n: any) => {
            const text = String(n.plain_text || n.content);
            return {
              note: n,
              text,
              score: scoreNoteRelevance({ title: String(n.title ?? ""), text }, queryTerms),
            };
          })
          .sort((a, b) => b.score - a.score);

        const matched = ranked.filter((r) => r.score > 0);
        const chosen = matched.length > 0 ? matched.slice(0, 3) : ranked.slice(0, 3);
        const chosenIds = new Set(chosen.map((c) => c.note.id));
        omittedTitles = nonEmptyNotes
          .filter((n: any) => !chosenIds.has(n.id))
          .map((n: any) => String(n.title || "Untitled"));

        contextChunks = chosen.map((r) => ({
          note_id: r.note.id,
          similarity: r.score > 0 ? 0.95 : 0.85,
          chunk_content: r.text,
        }));
      } else {
        contextChunks = nonEmptyNotes.map((n: any) => ({
          note_id: n.id,
          similarity: 0.95,
          chunk_content: String(n.plain_text || n.content),
        }));
      }
    } else if (nonEmptyNotes.length > 0) {
      // Step 2: Try free Postgres Full-Text Search (0 API calls)
      const { data: ftsRows, error: ftsErr } = await db.rpc("search_notes_fts", {
        p_notebook_id: notebookId,
        p_user_id: userId,
        p_query: message,
        p_limit: 4,
      });

      if (!ftsErr && Array.isArray(ftsRows) && ftsRows.length > 0) {
        contextChunks = ftsRows.map((row: any) => {
          noteTitleMap[row.note_id] = row.title;
          return {
            note_id: row.note_id,
            similarity: Math.min(0.95, 0.7 + Number(row.rank ?? 0)),
            chunk_content: String(row.plain_text ?? "").slice(0, 2_200),
          };
        });
      }

      // Step 3: Only spend an embedding API call if FTS returned < 2 matches, cloud embeddings are allowed, and cooldown is inactive
      const embeddingKey = keys?.openaiKey ?? keys?.geminiKey;
      if (
        allowCloudEmbeddings &&
        contextChunks.length < 2 &&
        embeddingKey &&
        !isEmbeddingCoolingDown(embeddingKey)
      ) {
        try {
          const queryEmbedding = await generateEmbedding(message, keys);
          const { data: vecChunks, error: rpcError } = await db.rpc("match_note_chunks", {
            query_embedding: queryEmbedding,
            match_threshold: 0.3,
            match_count: 5,
            p_notebook_id: notebookId,
            p_user_id: userId,
          });
          if (!rpcError && Array.isArray(vecChunks) && vecChunks.length > 0) {
            const seenContent = new Set(contextChunks.map((c) => c.chunk_content.slice(0, 120)));
            for (const vc of vecChunks) {
              if (!seenContent.has(String(vc.chunk_content ?? "").slice(0, 120))) {
                contextChunks.push(vc);
              }
            }
          }
        } catch (embedErr) {
          log?.warn({ embedErr }, "Query embedding skipped/failed; continuing with FTS/direct notes");
        }
      }

      // Step 4: Final fallback to most recent notes if neither FTS nor vector matched
      if (contextChunks.length === 0) {
        contextChunks = nonEmptyNotes.slice(0, 4).map((n: any) => ({
          note_id: n.id,
          similarity: 0.75,
          chunk_content: String(n.plain_text || n.content).slice(0, 1_800),
        }));
      }
    }

    // Resolve any missing titles from vector chunks
    const missingTitleIds = contextChunks
      .map((c) => c.note_id)
      .filter((id) => !noteTitleMap[id]);
    if (missingTitleIds.length > 0) {
      const { data: extraMeta } = await db
        .from("notes")
        .select("id, title")
        .in("id", [...new Set(missingTitleIds)]);
      for (const n of extraMeta ?? []) {
        noteTitleMap[n.id] = n.title;
      }
    }
  }

  const context = contextChunks.length
    ? trimContextChunks(contextChunks, noteTitleMap, maxContextChars)
    : "";
  const omittedLine =
    omittedTitles.length > 0 ? `\nOther notebook notes: ${omittedTitles.join(", ")}.` : "";

  const systemPrompt =
    mode === "web"
      ? "You are Noesis AI with live web search (when supported). Give concise, direct, accurate answers."
      : context
        ? `Answer concisely based strictly on the provided notes. Cite inline as [source: "Note Title"]. If absent, say so briefly and suggest Web & General mode.${omittedLine}\n\n${context}`
        : "The notebook has little content yet. Tell the user briefly and suggest adding notes or switching to Web & General mode.";

  // Prune & compact chat history to minimize TPM consumption and local WebGPU prefill latency
  const recentHistory = history.slice(-maxHistoryTurns).map((m) => ({
    role: m.role,
    content: compactPromptText(m.content).slice(0, maxHistoryChars),
  }));

  const seenNoteIds = new Set<string>();
  const citations =
    mode === "notebook" && contextChunks.length > 0
      ? contextChunks
          .filter((c) => {
            if (seenNoteIds.has(c.note_id)) return false;
            seenNoteIds.add(c.note_id);
            return true;
          })
          .map((c) => ({
            note_id: c.note_id,
            title: noteTitleMap[c.note_id] ?? "Note",
            similarity: Math.round(c.similarity * 100),
          }))
      : [];

  return { systemPrompt, recentHistory, citations, latestUpdatedAt };
}

/** POST /api/chat/context — retrieve grounded notebook context & citations for browser-local inference (WebLLM or browser-direct Ollama) */
router.post("/chat/context", requireAuth, aiRateLimit, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const db = getDb(authReq);
  const {
    notebook_id,
    message,
    mode = "notebook",
    history = [],
    target = "webllm",
  } = req.body as {
    notebook_id?: string;
    message?: string;
    mode?: "notebook" | "web";
    history?: { role: "user" | "assistant"; content: string }[];
    target?: "webllm" | "ollama";
  };

  if (!notebook_id || !message?.trim()) {
    res.status(400).json({ error: "notebook_id and message are required" });
    return;
  }

  if (mode === "web") {
    const engineName = target === "ollama" ? "Ollama" : "WebLLM";
    res.status(400).json({
      error: `Internet chat (Web & General) is disabled for local ${engineName} models because they do not support internet browsing. Switch to Notebook mode or a cloud engine.`,
    });
    return;
  }

  const isOllamaTarget = target === "ollama";

  try {
    const keys = await resolveUserAiKeys(db, userId);
    const { systemPrompt, recentHistory, citations } = await buildNotebookChatContext({
      db,
      userId,
      notebookId: notebook_id,
      message,
      mode,
      history,
      keys,
      log: req.log,
      maxContextChars: isOllamaTarget ? MAX_CONTEXT_CHARS : 3_600,
      maxHistoryTurns: isOllamaTarget ? 4 : 2,
      maxHistoryChars: isOllamaTarget ? 700 : 600,
      allowCloudEmbeddings: isOllamaTarget,
    });
    res.json({ systemPrompt, recentHistory, citations });
  } catch (err: unknown) {
    req.log?.error({ err }, "Chat context error");
    res.status(500).json({ error: "Failed to build notebook context" });
  }
});

const CHAT_THINKING_TIMEOUT_MS = 45_000;
const CHAT_STREAM_IDLE_TIMEOUT_MS = 30_000;

/** POST /api/chat — stream AI response grounded in notebook notes or web/general AI */
router.post("/chat", requireAuth, aiRateLimit, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const db = getDb(authReq);
  const {
    notebook_id,
    message,
    mode = "notebook",
    history = [],
    provider: requestedProvider,
    routing_mode,
    ollama_base_url,
    ollama_model,
  } = req.body as {
    notebook_id?: string;
    message?: string;
    mode?: "notebook" | "web";
    history?: { role: "user" | "assistant"; content: string }[];
    provider?: string;
    routing_mode?: string;
    ollama_base_url?: string;
    ollama_model?: string;
  };

  if (!notebook_id || !message?.trim()) {
    res.status(400).json({ error: "notebook_id and message are required" });
    return;
  }

  const abortController = new AbortController();
  let timedOut = false;
  let hasEmittedToken = false;
  let streamTimer: ReturnType<typeof setTimeout> | null = null;

  const clearStreamTimer = () => {
    if (streamTimer !== null) {
      clearTimeout(streamTimer);
      streamTimer = null;
    }
  };

  const armStreamTimer = (timeoutMs: number) => {
    clearStreamTimer();
    streamTimer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);
  };

  const emitToken = (content: string) => {
    if (!content) return;
    hasEmittedToken = true;
    armStreamTimer(CHAT_STREAM_IDLE_TIMEOUT_MS);
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: "token", content })}\n\n`);
    }
  };

  res.on("close", () => {
    clearStreamTimer();
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    if (mode === "web" && requestedProvider === "webllm") {
      res.status(400).json({
        error:
          "Internet chat (Web & General) is disabled for local WebLLM models because they do not support internet browsing. Switch to Notebook mode or a cloud engine.",
      });
      return;
    }

    if (mode === "web" && requestedProvider === "ollama") {
      res.status(400).json({
        error:
          "Internet chat (Web & General) is disabled for local Ollama models because they do not support internet browsing. Switch to Notebook mode or choose Auto / a cloud provider.",
      });
      return;
    }

    const keys = await resolveUserAiKeys(db, userId);
    const routingMode = normalizeAutoRoutingMode(routing_mode);
    const isLocalEngineLocked =
      requestedProvider === "ollama" ||
      requestedProvider === "webllm" ||
      (!requestedProvider &&
        (keys.preferredProvider === "ollama" || keys.preferredProvider === "webllm"));

    armStreamTimer(CHAT_THINKING_TIMEOUT_MS);

    const { systemPrompt, recentHistory, citations, latestUpdatedAt } = await buildNotebookChatContext({
      db,
      userId,
      notebookId: notebook_id,
      message,
      mode,
      history,
      keys,
      log: req.log,
      allowCloudEmbeddings: !isLocalEngineLocked,
    });

    const intensity = assessChatIntensity({
      message,
      mode,
      historyCount: recentHistory.length,
      contextChars: systemPrompt.length,
    });
    const resolution = await resolveEffectiveProvider(keys, requestedProvider, ollama_base_url, {
      routingMode,
      intensity,
    });
    let provider = resolution.provider;

    if (!provider) {
      clearStreamTimer();
      res.status(400).json({
        error:
          "No AI provider configured. Add a Gemini, OpenAI, or Claude key, start local Ollama, or switch to WebLLM (Browser) in Settings.",
      });
      return;
    }

    if (mode === "web" && provider === "ollama") {
      clearStreamTimer();
      res.status(400).json({
        error:
          "Internet chat (Web & General) is disabled for local Ollama models because they do not support internet browsing. Switch to Notebook mode or choose Auto / a cloud provider.",
      });
      return;
    }

    let model: string | undefined =
      provider === "ollama"
        ? await resolveOllamaModel(normalizeOllamaBaseUrl(ollama_base_url), ollama_model)
        : undefined;

    const chatCacheKey =
      mode === "notebook"
        ? sha256(
            `${userId}:${notebook_id}:${provider}:${model ?? ""}:${latestUpdatedAt}:${recentHistory.map((m) => `${m.role}:${m.content}`).join("|")}:${message.trim().toLowerCase()}`,
          )
        : null;
    const cachedChat = chatCacheKey ? chatResponseCache.get(chatCacheKey) : undefined;
    if (cachedChat && cachedChat.expiresAt > Date.now()) {
      clearStreamTimer();
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
      res.write(
        `data: ${JSON.stringify({
          type: "meta",
          provider: cachedChat.provider,
          ...(cachedChat.model ? { model: cachedChat.model } : {}),
          autoSwitchedToLocal: false,
          cached: true,
        })}\n\n`,
      );
      if (cachedChat.citations.length > 0) {
        res.write(`data: ${JSON.stringify({ type: "citations", citations: cachedChat.citations })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ type: "token", content: cachedChat.answer })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
      res.end();
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    res.write(
      `data: ${JSON.stringify({
        type: "meta",
        provider,
        ...(model ? { model } : {}),
        autoSwitchedToLocal: resolution.autoSwitchedToLocal,
      })}\n\n`,
    );

    if (citations.length > 0) {
      res.write(`data: ${JSON.stringify({ type: "citations", citations })}\n\n`);
    }

    const emitWebCitations = (webCitations: WebCitation[]) => {
      if (!res.writableEnded && webCitations.length > 0) {
        res.write(`data: ${JSON.stringify({ type: "web_citations", citations: webCitations })}\n\n`);
      }
    };

    let streamedAnswer = "";
    const collectAndEmitToken = (chunk: string) => {
      streamedAnswer += chunk;
      emitToken(chunk);
    };

    try {
      await runChatStreamWithProvider({
        provider,
        keys,
        ollamaBaseUrl: ollama_base_url,
        ollamaModel: model ?? ollama_model,
        systemPrompt,
        recentHistory,
        message,
        mode,
        signal: abortController.signal,
        onToken: collectAndEmitToken,
        onWebCitations: emitWebCitations,
      });
    } catch (primaryErr) {
      const cloudFallback =
        !hasEmittedToken &&
        !timedOut &&
        !abortController.signal.aborted &&
        resolution.isAutoMode &&
        provider === "ollama"
          ? selectCloudProvider(keys)
          : null;
      if (!cloudFallback) {
        throw primaryErr;
      }
      req.log?.warn(
        { err: primaryErr, cloudFallback },
        "Smart Hybrid Ollama chat failed before first token; falling back to cloud provider",
      );
      provider = cloudFallback;
      model = undefined;
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({
            type: "meta",
            provider,
            autoSwitchedToLocal: false,
          })}\n\n`,
        );
      }
      await runChatStreamWithProvider({
        provider,
        keys,
        ollamaBaseUrl: ollama_base_url,
        ollamaModel: ollama_model,
        systemPrompt,
        recentHistory,
        message,
        mode,
        signal: abortController.signal,
        onToken: collectAndEmitToken,
        onWebCitations: emitWebCitations,
      });
    }

    clearStreamTimer();

    if (chatCacheKey && streamedAnswer.trim() && !timedOut && !abortController.signal.aborted) {
      setBoundedCache(chatResponseCache, chatCacheKey, {
        answer: streamedAnswer,
        provider,
        ...(model ? { model } : {}),
        citations,
        expiresAt: Date.now() + CHAT_RESPONSE_CACHE_TTL_MS,
      });
    }

    if (!res.writableEnded) {
      if (!hasEmittedToken && !timedOut && !abortController.signal.aborted) {
        res.write(
          `data: ${JSON.stringify({ type: "error", error: "No response was received from the AI. Please try again." })}\n\n`,
        );
      } else {
        res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
      }
      res.end();
    }
  } catch (err: unknown) {
    clearStreamTimer();
    if (timedOut) {
      const timeoutError = "AI response timed out. Please try again.";
      req.log?.warn({ err }, "Chat streaming timed out");
      if (!res.headersSent) {
        res.status(408).json({ error: timeoutError });
      } else if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: "error", error: timeoutError })}\n\n`);
        res.end();
      }
      return;
    }
    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }
    req.log?.error({ err }, "Chat streaming error");
    const { status, message: friendlyError } = classifyAiError(err);
    if (!res.headersSent) {
      res.status(status).json({ error: friendlyError });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: "error", error: friendlyError })}\n\n`);
      res.end();
    }
  }
});

export default router;
