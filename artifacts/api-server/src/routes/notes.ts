import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";

const router = Router();

const lastEmbeddedMap = new Map<string, number>();
const EMBEDDING_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

/** GET /api/notebooks/:notebookId/notes */
router.get("/notebooks/:notebookId/notes", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;

  const { data, error } = await getDb(authReq)
    .from("notes")
    .select("id, notebook_id, user_id, title, content, plain_text, created_at, updated_at")
    .eq("notebook_id", notebookId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  // Check which notes have embeddings
  const noteIds = (data ?? []).map((n: any) => n.id);
  const { data: embedded } = noteIds.length
    ? await getDb(authReq)
      .from("note_embeddings")
      .select("note_id")
      .in("note_id", noteIds)
    : { data: [] };

  const embeddedSet = new Set((embedded ?? []).map((e: any) => e.note_id));

  res.json(
    (data ?? []).map((n: any) => ({
      ...n,
      is_embedded: embeddedSet.has(n.id),
    }))
  );
});

/** POST /api/notebooks/:notebookId/notes */
router.post("/notebooks/:notebookId/notes", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;
  const { title = "Untitled Note", content = "", plain_text = "" } = req.body as {
    title?: string;
    content?: string;
    plain_text?: string;
  };

  const { data, error } = await getDb(authReq)
    .from("notes")
    .insert({
      notebook_id: notebookId,
      user_id: userId,
      title,
      content,
      plain_text,
    })
    .select()
    .single();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  // Also update notebook updated_at
  await getDb(authReq)
    .from("notebooks")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", notebookId)
    .eq("user_id", userId);

  if (plain_text && plain_text.trim().length > 0) {
    setImmediate(async () => {
      try {
        const { generateEmbedding, chunkText } = await import("../lib/ai-service.js");
        const chunks = chunkText(plain_text);
        const embeddings = await Promise.all(
          chunks.map(async (chunk, i) => ({
            note_id: data.id,
            notebook_id: notebookId,
            user_id: userId,
            chunk_content: chunk,
            embedding: await generateEmbedding(chunk),
            chunk_index: i,
          }))
        );
        await getDb(authReq).from("note_embeddings").delete().eq("note_id", data.id);
        await getDb(authReq).from("note_embeddings").insert(embeddings);
      } catch {
        // Silently fail — embeddings are best-effort
      }
    });
  }

  res.status(201).json({ ...data, is_embedded: false });
});

/** GET /api/notes/:noteId */
router.get("/notes/:noteId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);

  const { data, error } = await getDb(authReq)
    .from("notes")
    .select()
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Note not found" });
    return;
  }

  const { count } = await getDb(authReq)
    .from("note_embeddings")
    .select("*", { count: "exact", head: true })
    .eq("note_id", noteId);

  res.json({ ...data, is_embedded: (count ?? 0) > 0 });
});

/** PATCH /api/notes/:noteId */
router.patch("/notes/:noteId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);
  const { title, content, plain_text } = req.body as {
    title?: string;
    content?: string;
    plain_text?: string;
  };

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (title !== undefined) updates["title"] = title;
  if (content !== undefined) updates["content"] = content;
  if (plain_text !== undefined) updates["plain_text"] = plain_text;

  const { data: existingNote } = await getDb(authReq)
    .from("notes")
    .select("plain_text")
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();

  const { data, error } = await getDb(authReq)
    .from("notes")
    .update(updates)
    .eq("id", noteId)
    .eq("user_id", userId)
    .select()
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Note not found" });
    return;
  }

  // Update notebook's updated_at and check embeddings count in parallel
  const db = getDb(authReq);
  const [, { count }] = await Promise.all([
    db
      .from("notebooks")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", data.notebook_id)
      .eq("user_id", userId),
    db
      .from("note_embeddings")
      .select("*", { count: "exact", head: true })
      .eq("note_id", noteId),
  ]);

  // Only trigger background re-embedding if plain_text actually changed, has enough words, and is not on cooldown
  const plainTextChanged =
    plain_text !== undefined && plain_text !== (existingNote?.plain_text ?? "");

  if (plainTextChanged) {
    const wordCount = plain_text.split(/\s+/).filter(Boolean).length;
    const now = Date.now();
    const lastTime = lastEmbeddedMap.get(noteId) ?? 0;

    if (wordCount >= 1 && now - lastTime > EMBEDDING_COOLDOWN_MS) {
      lastEmbeddedMap.set(noteId, now);
      // Fire and forget — don't await so the save responds immediately
      setImmediate(async () => {
        try {
          const { generateEmbedding, chunkText } = await import("../lib/ai-service.js");
          const chunks = chunkText(plain_text);
          const embeddings = await Promise.all(
            chunks.map(async (chunk, i) => ({
              note_id: noteId,
              notebook_id: data.notebook_id,
              user_id: userId,
              chunk_content: chunk,
              embedding: await generateEmbedding(chunk),
              chunk_index: i,
            }))
          );
          // Delete old embeddings and insert new ones
          await getDb(authReq).from("note_embeddings").delete().eq("note_id", noteId);
          await getDb(authReq).from("note_embeddings").insert(embeddings);
        } catch {
          // Silently fail — embeddings are best-effort
        }
      });
    }
  }

  res.json({ ...data, is_embedded: (count ?? 0) > 0 });
});

/** DELETE /api/notes/:noteId */
router.delete("/notes/:noteId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);

  const { error } = await getDb(authReq)
    .from("notes")
    .delete()
    .eq("id", noteId)
    .eq("user_id", userId);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  lastEmbeddedMap.delete(noteId);
  res.status(204).send();
});

export default router;

