import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.js";
import { getDb } from "../lib/supabase.js";

const router = Router();

/** GET /api/notebooks — list notebooks for current user */
router.get("/notebooks", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;

  const { data, error } = await getDb(authReq)
    .from("notebooks")
    .select(`
      id, user_id, title, description, created_at, updated_at,
      notes(count)
    `)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const notebooks = (data ?? []).map((nb: any) => ({
    id: nb.id,
    user_id: nb.user_id,
    title: nb.title,
    description: nb.description ?? null,
    note_count: nb.notes?.[0]?.count ?? 0,
    created_at: nb.created_at,
    updated_at: nb.updated_at,
  }));

  res.json(notebooks);
});

/** POST /api/notebooks — create notebook */
router.post("/notebooks", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { title, description } = req.body as { title: string; description?: string };

  if (!title?.trim()) {
    res.status(400).json({ error: "Title is required" });
    return;
  }

  console.log(`[POST /api/notebooks] Creating notebook for user=${userId}, title="${title}"`);

  const { data, error } = await getDb(authReq)
    .from("notebooks")
    .insert({ user_id: userId, title: title.trim(), description: description ?? null })
    .select()
    .single();

  if (error) {
    console.error(`[POST /api/notebooks] Supabase INSERT error:`, error);
    res.status(500).json({ error: error.message || "Failed to create notebook" });
    return;
  }

  console.log(`[POST /api/notebooks] Successfully created notebook id=${data?.id}`);
  res.status(201).json({ ...data, note_count: 0 });
});

/** GET /api/notebooks/:notebookId */
router.get("/notebooks/:notebookId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;

  const { data, error } = await getDb(authReq)
    .from("notebooks")
    .select(`id, user_id, title, description, created_at, updated_at, notes(count)`)
    .eq("id", notebookId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Notebook not found" });
    return;
  }

  res.json({
    id: data.id,
    user_id: data.user_id,
    title: data.title,
    description: data.description ?? null,
    note_count: (data as any).notes?.[0]?.count ?? 0,
    created_at: data.created_at,
    updated_at: data.updated_at,
  });
});

/** PATCH /api/notebooks/:notebookId */
router.patch("/notebooks/:notebookId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;
  const { title, description } = req.body as { title?: string; description?: string | null };

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (title !== undefined) updates["title"] = title.trim();
  if (description !== undefined) updates["description"] = description;

  const { data, error } = await getDb(authReq)
    .from("notebooks")
    .update(updates)
    .eq("id", notebookId)
    .eq("user_id", userId)
    .select(`id, user_id, title, description, created_at, updated_at, notes(count)`)
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Notebook not found" });
    return;
  }

  res.json({
    id: data.id,
    user_id: data.user_id,
    title: data.title,
    description: data.description ?? null,
    note_count: (data as any).notes?.[0]?.count ?? 0,
    created_at: data.created_at,
    updated_at: data.updated_at,
  });
});

/** DELETE /api/notebooks/:notebookId */
router.delete("/notebooks/:notebookId", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;

  const { error } = await getDb(authReq)
    .from("notebooks")
    .delete()
    .eq("id", notebookId)
    .eq("user_id", userId);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.status(204).send();
});

/** GET /api/notebooks/:notebookId/stats */
router.get("/notebooks/:notebookId/stats", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const { userId } = authReq;
  const { notebookId } = req.params;

  const { data: notes, error } = await getDb(authReq)
    .from("notes")
    .select("id, plain_text, updated_at")
    .eq("notebook_id", notebookId)
    .eq("user_id", userId);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const wordCount = (notes ?? []).reduce((acc: number, n: any) => {
    return acc + (n.plain_text?.split(/\s+/).filter(Boolean).length ?? 0);
  }, 0);

  const lastEditedAt =
    (notes ?? [])
      .map((n: any) => n.updated_at)
      .sort()
      .reverse()[0] ?? null;

  // Count notes with embeddings
  const { count: embeddedCount } = await getDb(authReq)
    .from("note_embeddings")
    .select("note_id", { count: "exact", head: true })
    .eq("notebook_id", notebookId)
    .eq("user_id", userId);

  res.json({
    notebook_id: notebookId,
    note_count: notes?.length ?? 0,
    word_count: wordCount,
    last_edited_at: lastEditedAt,
    embedded_count: embeddedCount ?? 0,
  });
});

export default router;

