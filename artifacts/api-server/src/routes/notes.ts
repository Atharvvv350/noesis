import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";
import {
  clearInMemoryEmbeddingCooldown,
  MIN_EMBED_WORDS,
  syncNoteEmbeddings,
} from "../lib/embedding-sync.js";
import type { SupabaseClient } from "@supabase/supabase-js";

const router = Router();

function scheduleBackgroundEmbed(params: {
  db: SupabaseClient;
  noteId: string;
  notebookId: string;
  userId: string;
  plainText: string;
}) {
  const wordCount = params.plainText.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount < MIN_EMBED_WORDS) return;

  setImmediate(async () => {
    try {
      await syncNoteEmbeddings({
        db: params.db,
        noteId: params.noteId,
        notebookId: params.notebookId,
        userId: params.userId,
        plainText: params.plainText,
        force: false,
      });
    } catch {
      // Best-effort background indexing
    }
  });
}

/** GET /api/notebooks/:notebookId/notes */
router.get("/notebooks/:notebookId/notes", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;
  const db = getDb(authReq);

  const { data, error } = await db
    .from("notes")
    .select("id, notebook_id, user_id, title, content, plain_text, created_at, updated_at")
    .eq("notebook_id", notebookId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const noteIds = (data ?? []).map((n: any) => n.id);
  const { data: embedded } = noteIds.length
    ? await db.from("note_embeddings").select("note_id").in("note_id", noteIds)
    : { data: [] };

  const embeddedSet = new Set((embedded ?? []).map((e: any) => e.note_id));

  res.json(
    (data ?? []).map((n: any) => ({
      ...n,
      is_embedded: embeddedSet.has(n.id),
    })),
  );
});

/** POST /api/notebooks/:notebookId/notes */
router.post("/notebooks/:notebookId/notes", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const notebookId = String(req.params.notebookId);
  const db = getDb(authReq);
  const { title = "Untitled Note", content = "", plain_text = "" } = req.body as {
    title?: string;
    content?: string;
    plain_text?: string;
  };

  const { data, error } = await db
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

  await db
    .from("notebooks")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", notebookId)
    .eq("user_id", userId);

  if (plain_text && plain_text.trim().length > 0) {
    scheduleBackgroundEmbed({
      db,
      noteId: data.id,
      notebookId,
      userId,
      plainText: plain_text,
    });
  }

  res.status(201).json({ ...data, is_embedded: false });
});

/** GET /api/notes/:noteId */
router.get("/notes/:noteId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const noteId = String(req.params.noteId);
  const db = getDb(authReq);

  const { data, error } = await db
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

  const { count } = await db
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
  const db = getDb(authReq);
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

  const { data: existingNote } = await db
    .from("notes")
    .select("plain_text")
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();

  const { data, error } = await db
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

  const plainTextChanged =
    plain_text !== undefined && plain_text !== (existingNote?.plain_text ?? "");

  if (plainTextChanged) {
    scheduleBackgroundEmbed({
      db,
      noteId,
      notebookId: data.notebook_id,
      userId,
      plainText: plain_text,
    });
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

  clearInMemoryEmbeddingCooldown(noteId);
  res.status(204).send();
});

export default router;
