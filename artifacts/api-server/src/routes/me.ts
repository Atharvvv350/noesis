import { Router } from "express";
import OpenAI from "openai";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";
import { encrypt, decryptWithMetadata } from "../lib/encrypt.js";
import { getOllamaStatus } from "../lib/ai-service.js";

const router = Router();
const VALID_AI_PROVIDERS = ["auto", "gemini", "openai", "claude", "ollama", "webllm"] as const;

function inspectStoredKeyStatus(
  ciphertext: unknown,
): { decryptError: boolean; migratedCiphertext?: string } {
  if (typeof ciphertext !== "string" || !ciphertext) {
    return { decryptError: false };
  }
  try {
    const { plaintext, usedFallbackSecret } = decryptWithMetadata(ciphertext);
    if (!plaintext.trim()) {
      return { decryptError: true };
    }
    return {
      decryptError: false,
      ...(usedFallbackSecret ? { migratedCiphertext: encrypt(plaintext.trim()) } : {}),
    };
  } catch {
    return { decryptError: true };
  }
}

function formatProfileResponse(
  data: Record<string, any>,
  db?: ReturnType<typeof getDb>,
  userId?: string,
) {
  const pref = data.preferred_ai_provider;
  const geminiStatus = inspectStoredKeyStatus(data.byok_gemini_key);
  const openaiStatus = inspectStoredKeyStatus(data.byok_openai_key);
  const claudeStatus = inspectStoredKeyStatus(data.byok_claude_key);

  if (db && userId) {
    const migrated: Record<string, string> = {};
    if (geminiStatus.migratedCiphertext) migrated.byok_gemini_key = geminiStatus.migratedCiphertext;
    if (openaiStatus.migratedCiphertext) migrated.byok_openai_key = openaiStatus.migratedCiphertext;
    if (claudeStatus.migratedCiphertext) migrated.byok_claude_key = claudeStatus.migratedCiphertext;
    if (Object.keys(migrated).length > 0) {
      void db.from("profiles").update(migrated).eq("id", userId);
    }
  }

  return {
    id: data.id,
    email: data.email,
    has_byok_gemini: !!data.byok_gemini_key,
    has_byok_openai: !!data.byok_openai_key,
    has_byok_claude: !!data.byok_claude_key,
    byok_gemini_decrypt_error: geminiStatus.decryptError,
    byok_openai_decrypt_error: openaiStatus.decryptError,
    byok_claude_decrypt_error: claudeStatus.decryptError,
    preferred_ai_provider: VALID_AI_PROVIDERS.includes(pref) ? pref : "auto",
    created_at: data.created_at,
  };
}

/** GET /api/me — get current user profile */
router.get("/me", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId, userEmail } = authReq;
  const db = getDb(authReq);

  try {
    let { data, error } = await db
      .from("profiles")
      .select(
        "id, email, byok_gemini_key, byok_openai_key, byok_claude_key, preferred_ai_provider, created_at",
      )
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      // Graceful fallback if optional columns haven't been migrated yet
      const fallback = await db
        .from("profiles")
        .select("id, email, byok_gemini_key, byok_openai_key, created_at")
        .eq("id", userId)
        .maybeSingle();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    if (!data) {
      const { data: created, error: createErr } = await db
        .from("profiles")
        .insert({ id: userId, email: userEmail })
        .select()
        .single();
      if (createErr) {
        res.status(500).json({ error: createErr.message });
        return;
      }
      res.json(formatProfileResponse(created));
      return;
    }

    res.json(formatProfileResponse(data, db, userId));
  } catch {
    res.status(500).json({ error: "Failed to fetch profile" });
  }
});

/** PATCH /api/me — update BYOK keys & preferences */
router.patch("/me", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const db = getDb(authReq);
  const {
    byok_gemini_key,
    byok_openai_key,
    byok_claude_key,
    preferred_ai_provider,
  } = req.body as {
    byok_gemini_key?: string | null;
    byok_openai_key?: string | null;
    byok_claude_key?: string | null;
    preferred_ai_provider?: string;
  };

  const updates: Record<string, string | null> = {};

  if (byok_gemini_key !== undefined) {
    updates["byok_gemini_key"] = byok_gemini_key?.trim()
      ? encrypt(byok_gemini_key.trim())
      : null;
  }
  if (byok_openai_key !== undefined) {
    updates["byok_openai_key"] = byok_openai_key?.trim()
      ? encrypt(byok_openai_key.trim())
      : null;
  }
  if (byok_claude_key !== undefined) {
    updates["byok_claude_key"] = byok_claude_key?.trim()
      ? encrypt(byok_claude_key.trim())
      : null;
  }
  if (preferred_ai_provider !== undefined) {
    if (!VALID_AI_PROVIDERS.includes(preferred_ai_provider as (typeof VALID_AI_PROVIDERS)[number])) {
      res.status(400).json({ error: "Invalid preferred_ai_provider" });
      return;
    }
    updates["preferred_ai_provider"] = preferred_ai_provider;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No valid fields to update" });
    return;
  }

  try {
    let { data, error } = await db
      .from("profiles")
      .update(updates)
      .eq("id", userId)
      .select(
        "id, email, byok_gemini_key, byok_openai_key, byok_claude_key, preferred_ai_provider, created_at",
      )
      .single();

    if (error && ("byok_claude_key" in updates || "preferred_ai_provider" in updates)) {
      const legacyUpdates: Record<string, string | null> = {};
      if ("byok_gemini_key" in updates) legacyUpdates["byok_gemini_key"] = updates["byok_gemini_key"];
      if ("byok_openai_key" in updates) legacyUpdates["byok_openai_key"] = updates["byok_openai_key"];

      if (Object.keys(legacyUpdates).length === 0) {
        res.status(400).json({
          error:
            "Database migration required for Claude BYOK & provider preferences. Please run 001_noesis_enhancements.sql in Supabase SQL Editor.",
        });
        return;
      }

      const fallback = await db
        .from("profiles")
        .update(legacyUpdates)
        .eq("id", userId)
        .select("id, email, byok_gemini_key, byok_openai_key, created_at")
        .single();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error || !data) {
      res.status(error ? 500 : 404).json({ error: error?.message ?? "Profile not found" });
      return;
    }

    res.json(formatProfileResponse(data, db, userId));
  } catch {
    res.status(500).json({ error: "Failed to update profile" });
  }
});

/** GET /api/me/ollama/status — inspect local/configured Ollama instance & installed models */
router.get("/me/ollama/status", requireAuth, async (req, res) => {
  const baseUrl = typeof req.query.baseUrl === "string" ? req.query.baseUrl : undefined;
  const status = await getOllamaStatus(baseUrl);
  res.json(status);
});

/** POST /api/me/verify-key — test custom API key (or stored key when apiKey === '__SAVED__') */
router.post("/me/verify-key", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { provider, apiKey, key } = req.body as {
    provider: "gemini" | "openai" | "claude" | "ollama";
    apiKey?: string;
    key?: string;
  };

  if (provider === "ollama") {
    const status = await getOllamaStatus(apiKey ?? key);
    if (!status.available) {
      res.status(503).json({
        valid: false,
        code: "SERVICE_UNAVAILABLE",
        error: status.error || `Could not reach Ollama at ${status.baseUrl}`,
        models: [],
      });
      return;
    }
    res.json({ valid: true, baseUrl: status.baseUrl, models: status.models });
    return;
  }

  if (!["gemini", "openai", "claude"].includes(provider)) {
    res.status(400).json({ valid: false, code: "INVALID_PROVIDER", error: "Invalid provider" });
    return;
  }

  let resolvedKey = (apiKey ?? key ?? "").trim();
  if (!resolvedKey || resolvedKey === "__SAVED__") {
    const col =
      provider === "gemini"
        ? "byok_gemini_key"
        : provider === "openai"
          ? "byok_openai_key"
          : "byok_claude_key";
    const { data, error } = await getDb(authReq)
      .from("profiles")
      .select(col)
      .eq("id", authReq.userId)
      .maybeSingle();

    const encryptedVal = (data as Record<string, string | null> | null)?.[col];
    if (error || !encryptedVal) {
      res.status(400).json({
        valid: false,
        code: "MISSING_PROVIDER_KEY",
        error: `No saved ${provider} key found`,
      });
      return;
    }
    try {
      const decrypted = decryptWithMetadata(encryptedVal);
      resolvedKey = decrypted.plaintext.trim();
      if (decrypted.usedFallbackSecret && resolvedKey) {
        void getDb(authReq)
          .from("profiles")
          .update({ [col]: encrypt(resolvedKey) })
          .eq("id", authReq.userId);
      }
    } catch {
      res.status(400).json({
        valid: false,
        code: "KEY_DECRYPT_ERROR",
        error: `Saved ${provider} key could not be decrypted. Paste your key below and click Save (no need to remove it first).`,
      });
      return;
    }
  }

  const mapVerifyFailure = (
    rawStatus: number | undefined,
    rawMessage: string,
  ): { status: number; code: string; error: string } => {
    const lower = rawMessage.toLowerCase();
    if (
      rawStatus === 401 ||
      lower.includes("api_key_invalid") ||
      lower.includes("api key not valid") ||
      lower.includes("invalid_api_key") ||
      lower.includes("incorrect api key") ||
      lower.includes("authentication_error")
    ) {
      return { status: 401, code: "INVALID_API_KEY", error: rawMessage };
    }
    if (
      rawStatus === 429 ||
      lower.includes("rate limit") ||
      lower.includes("rate_limit") ||
      lower.includes("quota") ||
      lower.includes("resource_exhausted")
    ) {
      return { status: 429, code: "RATE_LIMIT_EXCEEDED", error: rawMessage };
    }
    if (rawStatus === 403 || lower.includes("permission")) {
      return { status: 403, code: "PERMISSION_DENIED", error: rawMessage };
    }
    if (rawStatus === 503 || lower.includes("unavailable")) {
      return { status: 503, code: "SERVICE_UNAVAILABLE", error: rawMessage };
    }
    if (rawStatus && rawStatus >= 500) {
      return { status: 502, code: "UPSTREAM_ERROR", error: rawMessage };
    }
    return { status: rawStatus && rawStatus >= 400 && rawStatus < 500 ? rawStatus : 401, code: "INVALID_API_KEY", error: rawMessage };
  };

  try {
    if (provider === "gemini") {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(resolvedKey)}`,
      );
      if (!resp.ok) {
        const errPayload = (await resp.json().catch(() => null)) as any;
        const mapped = mapVerifyFailure(
          resp.status,
          errPayload?.error?.message || "Invalid Gemini API key",
        );
        res.status(mapped.status).json({
          valid: false,
          code: mapped.code,
          error: mapped.error,
        });
        return;
      }
      res.json({ valid: true });
    } else if (provider === "openai") {
      const client = new OpenAI({ apiKey: resolvedKey });
      await client.models.list();
      res.json({ valid: true });
    } else if (provider === "claude") {
      const resp = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": resolvedKey,
          "anthropic-version": "2023-06-01",
        },
      });
      if (!resp.ok) {
        const errPayload = (await resp.json().catch(() => null)) as any;
        const mapped = mapVerifyFailure(
          resp.status,
          errPayload?.error?.message || "Invalid Claude API key",
        );
        res.status(mapped.status).json({
          valid: false,
          code: mapped.code,
          error: mapped.error,
        });
        return;
      }
      res.json({ valid: true });
    } else {
      res.status(400).json({ valid: false, code: "INVALID_PROVIDER", error: "Invalid provider" });
    }
  } catch (err: unknown) {
    const sdkStatus =
      typeof (err as { status?: unknown })?.status === "number"
        ? (err as { status: number }).status
        : undefined;
    const msg = err instanceof Error ? err.message : "Key verification failed";
    const mapped = mapVerifyFailure(sdkStatus, msg);
    res.status(mapped.status).json({ valid: false, code: mapped.code, error: mapped.error });
  }
});

export default router;
