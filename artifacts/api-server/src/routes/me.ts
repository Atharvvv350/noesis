import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";
import { encrypt, decrypt } from "../lib/encrypt.js";
import OpenAI from "openai";

const router = Router();

/** GET /api/me — get current user profile */
router.get("/me", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId, userEmail } = authReq;

  try {
    const { data, error } = await getDb(authReq)
      .from("profiles")
      .select("id, email, byok_gemini_key, byok_openai_key, created_at")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    if (!data) {
      // Profile not found — create it
      const { data: created, error: createErr } = await getDb(authReq)
        .from("profiles")
        .insert({ id: userId, email: userEmail })
        .select()
        .single();
      if (createErr) {
        res.status(500).json({ error: createErr.message });
        return;
      }
      res.json({
        id: created.id,
        email: created.email,
        has_byok_gemini: false,
        has_byok_openai: false,
        created_at: created.created_at,
      });
      return;
    }

    res.json({
      id: data.id,
      email: data.email,
      has_byok_gemini: !!data.byok_gemini_key,
      has_byok_openai: !!data.byok_openai_key,
      created_at: data.created_at,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch profile" });
  }
});

/** PATCH /api/me — update BYOK keys */
router.patch("/me", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { byok_gemini_key, byok_openai_key } = req.body as {
    byok_gemini_key?: string | null;
    byok_openai_key?: string | null;
  };

  const updates: Record<string, string | null> = {};

  if (byok_gemini_key !== undefined) {
    updates["byok_gemini_key"] = byok_gemini_key ? encrypt(byok_gemini_key) : null;
  }
  if (byok_openai_key !== undefined) {
    updates["byok_openai_key"] = byok_openai_key ? encrypt(byok_openai_key) : null;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No valid fields to update" });
    return;
  }

  try {
    const { data, error } = await getDb(authReq)
      .from("profiles")
      .update(updates)
      .eq("id", userId)
      .select("id, email, byok_gemini_key, byok_openai_key, created_at")
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      id: data.id,
      email: data.email,
      has_byok_gemini: !!data.byok_gemini_key,
      has_byok_openai: !!data.byok_openai_key,
      created_at: data.created_at,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to update profile" });
  }
});

/** POST /api/me/verify-key — test custom API key */
router.post("/me/verify-key", requireAuth, async (req, res) => {
  const { provider, apiKey } = req.body as {
    provider: "gemini" | "openai" | "claude";
    apiKey: string;
  };

  if (!apiKey?.trim()) {
    res.status(400).json({ error: "API key is required" });
    return;
  }

  try {
    if (provider === "gemini") {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey.trim()}`
      );
      if (!resp.ok) {
        res.status(400).json({ valid: false, error: "Invalid Gemini API key" });
        return;
      }
      res.json({ valid: true });
    } else if (provider === "openai") {
      const client = new OpenAI({ apiKey: apiKey.trim() });
      await client.models.list();
      res.json({ valid: true });
    } else if (provider === "claude") {
      const resp = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": apiKey.trim(),
          "anthropic-version": "2023-06-01",
        },
      });
      if (!resp.ok && resp.status === 401) {
        res.status(400).json({ valid: false, error: "Invalid Claude API key" });
        return;
      }
      res.json({ valid: true });
    } else {
      res.status(400).json({ error: "Invalid provider" });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Key verification failed";
    res.status(400).json({ valid: false, error: msg });
  }
});

export default router;
