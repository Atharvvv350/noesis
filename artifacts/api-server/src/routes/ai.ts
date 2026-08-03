import { Router } from "express";
import multer from "multer";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";
import { openai, generateEmbedding, chunkText } from "../lib/ai-service.js";
import { decrypt } from "../lib/encrypt.js";
import { rateLimit } from "../lib/rateLimit.js";

const router = Router();
const upload = multer();
const GEMINI_TEXT_MODEL = "gemini-flash-latest";
const GEMINI_VISION_MODEL = "gemini-flash-latest";

// Rate limit: 20 requests per minute for AI routes
const aiRateLimit = rateLimit(20, 60_000);

function getGeminiApiKey(): string | null {
  return process.env["GEMINI_API_KEY"] ?? null;
}

async function callGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  systemPrompt?: string;
  contents: Array<{ role: string; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }>;
  maxOutputTokens: number;
}): Promise<string> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${params.model}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(params.systemPrompt
          ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } }
          : {}),
        contents: params.contents.map((c) => ({
          role: c.role === "assistant" ? "model" : c.role,
          parts: c.parts,
        })),
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: params.maxOutputTokens,
        },
      }),
    }
  );

  const payload = await response.json().catch(() => null) as any;
  if (!response.ok) {
    const message = payload?.error?.message ?? `Gemini request failed (${response.status})`;
    throw new Error(message);
  }

  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((part: any) => part?.text ?? "")
    .join("")
    .trim();

  return text;
}

// ── Embed Note ──────────────────────────────────────────────────────────────

/** POST /api/notes/:noteId/embed — generate/refresh vector embeddings */
router.post("/notes/:noteId/embed", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);

  const { data: note, error } = await getDb(authReq)
    .from("notes")
    .select("id, notebook_id, plain_text")
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !note) {
    res.status(404).json({ error: "Note not found" });
    return;
  }

  const wordCount = (note.plain_text ?? "").split(/\s+/).filter(Boolean).length;
  if (wordCount < 20) {
    res.json({ note_id: noteId, chunks_created: 0, skipped: true, reason: "Too short (< 20 words)" });
    return;
  }

  try {
    const chunks = chunkText(note.plain_text ?? "");
    const embedRows = await Promise.all(
      chunks.map(async (chunk, i) => ({
        note_id: noteId,
        notebook_id: note.notebook_id,
        user_id: userId,
        chunk_content: chunk,
        embedding: await generateEmbedding(chunk),
        chunk_index: i,
      }))
    );

    await getDb(authReq).from("note_embeddings").delete().eq("note_id", noteId);
    await getDb(authReq).from("note_embeddings").insert(embedRows);

    res.json({ note_id: noteId, chunks_created: embedRows.length, skipped: false, reason: null });
  } catch (err: any) {
    res.status(500).json({ error: `Embedding failed: ${err?.message ?? "unknown error"}` });
  }
});

// ── OCR ─────────────────────────────────────────────────────────────────────

/** POST /api/ocr — extract text from a base64 image */
router.post("/ocr", requireAuth, aiRateLimit, upload.none(), async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { image_base64, mime_type } = req.body as {
    image_base64: string;
    mime_type: string;
  };

  if (!image_base64 || !mime_type) {
    res.status(400).json({ error: "image_base64 and mime_type are required" });
    return;
  }

  // Validate mime type
  const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "application/pdf"];
  if (!allowed.includes(mime_type)) {
    res.status(400).json({ error: "Unsupported file type. Please upload a popular image (JPEG, PNG, WebP) or PDF file." });
    return;
  }

  // Check 4 & 5.4: Validate maximum file size (limit to 10MB -> ~13.5MB base64 characters)
  if (image_base64.length > 13_500_000) {
    res.status(413).json({ error: "File exceeds maximum size limit of 10MB." });
    return;
  }

  try {
    const { data: profile } = await getDb(authReq)
      .from("profiles")
      .select("byok_gemini_key")
      .eq("id", authReq.userId)
      .maybeSingle();

    const activeGeminiKey = profile?.byok_gemini_key ? decrypt(profile.byok_gemini_key) : getGeminiApiKey();

    let text = "";

    if (activeGeminiKey) {
      text = await callGeminiGenerateContent({
        apiKey: activeGeminiKey,
        model: GEMINI_VISION_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: "Extract all text from this file (image or document). Return only the extracted text without commentary.",
              },
              {
                inlineData: {
                  mimeType: mime_type,
                  data: image_base64,
                },
              },
            ],
          },
        ],
        maxOutputTokens: 1000,
      });
    } else {
      const resp = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Extract all text from this image. Return only the extracted text without commentary.",
              },
              {
                type: "image_url",
                image_url: {
                  url: `data:${mime_type};base64,${image_base64}`,
                },
              },
            ],
          },
        ],
        max_tokens: 1000,
      });

      text = resp.choices[0]?.message?.content ?? "";
    }

    res.json({ text: text.trim() });
  } catch (err: any) {
    console.error("[POST /api/ocr] Error:", err);
    res.status(500).json({
      error: "Could not extract clear text from image. Please try uploading a higher resolution image.",
    });
  }
});

// ── Chat (RAG streaming) ─────────────────────────────────────────────────────

/** POST /api/chat — stream AI response grounded in notebook notes */
router.post("/chat", requireAuth, aiRateLimit, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebook_id, message, history = [] } = req.body as {
    notebook_id: string;
    message: string;
    history?: { role: "user" | "assistant"; content: string }[];
  };

  if (!notebook_id || !message) {
    res.status(400).json({ error: "notebook_id and message are required" });
    return;
  }

  try {
    // 1. Determine which generation provider to use for the response text.
    const { data: profile } = await getDb(authReq)
      .from("profiles")
      .select("byok_openai_key, byok_gemini_key")
      .eq("id", userId)
      .maybeSingle();

    const activeGeminiKey = profile?.byok_gemini_key ? decrypt(profile.byok_gemini_key) : getGeminiApiKey();
    let activeOpenAI = openai;

    if (profile?.byok_openai_key) {
      try {
        const decrypted = decrypt(profile.byok_openai_key);
        const { default: OpenAI } = await import("openai");
        activeOpenAI = new OpenAI({ apiKey: decrypted });
      } catch {
        // Fall back to default key
      }
    }

    // 2. Embed the query
    const queryEmbedding = await generateEmbedding(message);

    // 3. Retrieve relevant note chunks via vector similarity search
    const { data: chunks, error: rpcError } = await getDb(authReq).rpc("match_note_chunks", {
      query_embedding: queryEmbedding,
      match_threshold: 0.3,
      match_count: 10,
      p_notebook_id: notebook_id,
      p_user_id: userId,
    });

    if (rpcError) {
      req.log?.warn({ rpcError }, "Vector search failed, continuing without context");
    }

    let contextChunks = (chunks ?? []).slice(0, 10);

    // Fallback: If vector search found no chunks (e.g. embeddings not generated or similarity missed),
    // fetch up to 10 notes directly from the database for this notebook so chat is always grounded!
    if (contextChunks.length === 0) {
      const { data: recentNotes } = await getDb(authReq)
        .from("notes")
        .select("id, title, plain_text, content")
        .eq("notebook_id", notebook_id)
        .eq("user_id", userId)
        .limit(10);

      if (recentNotes && recentNotes.length > 0) {
        contextChunks = recentNotes
          .filter((n: any) => (n.plain_text || n.content || "").trim().length > 0)
          .map((n: any) => ({
            note_id: n.id,
            similarity: 0.8,
            chunk_content: n.plain_text || n.content,
          }));
      }
    }

    // 4. Fetch note titles for citations
    const noteIds = [...new Set(contextChunks.map((c: any) => c.note_id as string))];
    const { data: notesMeta } = noteIds.length
      ? await getDb(authReq).from("notes").select("id, title").in("id", noteIds)
      : { data: [] };

    const noteTitleMap = Object.fromEntries(
      (notesMeta ?? []).map((n: any) => [n.id, n.title])
    );

    // 5. Build context string
    const context = contextChunks.length
      ? contextChunks
          .map((c: any) => {
            const title = noteTitleMap[c.note_id] ?? "Note";
            return `[Note: "${title}"]\n${c.chunk_content}`;
          })
          .join("\n\n---\n\n")
      : "";

    // 6. Build messages
    const systemPrompt = context
      ? `You are an AI assistant that helps users understand their notes. Answer questions strictly based on the provided note context. When you reference information from a specific note, cite it inline like this: [source: "Note Title"]. If the answer is not in the notes, say you don't have that information in the current notebook.\n\nNote context:\n\n${context}`
      : `You are an AI assistant. The user's notebook doesn't have enough indexed notes yet to answer grounded questions. Let them know they can add notes and the AI will be able to reference them. Be helpful and brief.`;

    const chatMessages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: systemPrompt },
      ...history.slice(-4).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: message },
    ];

    // 7. Stream the response via SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    // Send citations metadata upfront
    if (contextChunks.length > 0) {
      const citations = contextChunks.map((c: any) => ({
        note_id: c.note_id,
        title: noteTitleMap[c.note_id] ?? "Note",
        similarity: Math.round(c.similarity * 100),
      }));
      res.write(`data: ${JSON.stringify({ type: "citations", citations })}\n\n`);
    }

    if (activeGeminiKey) {
      const geminiText = await callGeminiGenerateContent({
        apiKey: activeGeminiKey,
        model: GEMINI_TEXT_MODEL,
        systemPrompt,
        contents: [
          ...history.slice(-4).map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          { role: "user", parts: [{ text: message }] },
        ],
        maxOutputTokens: 800,
      });

      if (geminiText) {
        res.write(`data: ${JSON.stringify({ type: "token", content: geminiText })}\n\n`);
      }
    } else {
      const stream = await activeOpenAI.chat.completions.create({
        model: "gpt-4o-mini",
        messages: chatMessages,
        stream: true,
        max_tokens: 800,
      });

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          res.write(`data: ${JSON.stringify({ type: "token", content })}\n\n`);
        }
      }
    }

    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch (err: any) {
    console.error("[POST /api/chat] Error:", err);
    const message = err?.message ?? "AI service error";
    const isQuota = message.includes("quota") || message.includes("billing") || message.includes("rate");
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    } else {
      res.write(
        `data: ${JSON.stringify({
          type: "error",
          error: isQuota
            ? "API quota exceeded. Please check your API key settings."
            : "AI service encountered an error.",
        })}\n\n`
      );
      res.end();
    }
  }
});

export default router;
