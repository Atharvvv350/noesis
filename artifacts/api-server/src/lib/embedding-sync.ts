import type { SupabaseClient } from "@supabase/supabase-js";
import {
  chunkText,
  generateEmbeddingsBatch,
  resolveUserAiKeys,
  sha256,
} from "./ai-service.js";

export const MIN_EMBED_WORDS = 20;
export const EMBEDDING_COOLDOWN_MS = 5 * 60 * 1000;

export interface SyncEmbeddingResult {
  note_id: string;
  chunks_created: number;
  skipped: boolean;
  reason: string | null;
}

const inMemoryCooldown = new Map<string, number>();

/**
 * Quota-optimal note embedding sync:
 * 1. Enforces >= 20 words across create/update/manual re-index.
 * 2. Skips immediately if note content_hash matches stored hash.
 * 3. Enforces 5-minute cooldown via DB last_embedded_at (with in-memory fallback).
 * 4. Diffs chunk_hash against existing note_embeddings so unchanged chunks are reused (0 API calls).
 * 5. Sends all new/changed chunks in a single batched embedding request (1 RPM instead of up to 15 RPM).
 */
export async function syncNoteEmbeddings(params: {
  db: SupabaseClient;
  noteId: string;
  notebookId: string;
  userId: string;
  plainText: string;
  force?: boolean;
}): Promise<SyncEmbeddingResult> {
  const trimmed = params.plainText.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  if (wordCount < MIN_EMBED_WORDS) {
    return {
      note_id: params.noteId,
      chunks_created: 0,
      skipped: true,
      reason: `Too short (< ${MIN_EMBED_WORDS} words)`,
    };
  }

  const contentHash = sha256(trimmed);
  const nowMs = Date.now();

  // Check DB-persisted hash & cooldown (gracefully falls back if migration columns aren't added yet)
  let supportsHashColumns = true;
  const { data: noteMeta, error: metaErr } = await params.db
    .from("notes")
    .select("content_hash, last_embedded_at")
    .eq("id", params.noteId)
    .eq("user_id", params.userId)
    .maybeSingle();

  if (metaErr) {
    supportsHashColumns = false;
  } else if (!params.force && noteMeta) {
    if (noteMeta.content_hash === contentHash) {
      return {
        note_id: params.noteId,
        chunks_created: 0,
        skipped: true,
        reason: "Content unchanged",
      };
    }
    if (noteMeta.last_embedded_at) {
      const elapsed = nowMs - new Date(noteMeta.last_embedded_at).getTime();
      if (elapsed < EMBEDDING_COOLDOWN_MS) {
        return {
          note_id: params.noteId,
          chunks_created: 0,
          skipped: true,
          reason: "Embedding cooldown active",
        };
      }
    }
  }

  if (!params.force) {
    const lastMem = inMemoryCooldown.get(params.noteId) ?? 0;
    if (nowMs - lastMem < EMBEDDING_COOLDOWN_MS) {
      return {
        note_id: params.noteId,
        chunks_created: 0,
        skipped: true,
        reason: "Embedding cooldown active",
      };
    }
  }

  const keys = await resolveUserAiKeys(params.db, params.userId);
  if (!keys.openaiKey && !keys.geminiKey) {
    return {
      note_id: params.noteId,
      chunks_created: 0,
      skipped: true,
      reason: "No embedding API key configured",
    };
  }

  const chunks = chunkText(trimmed);
  if (chunks.length === 0) {
    return {
      note_id: params.noteId,
      chunks_created: 0,
      skipped: true,
      reason: "No indexable text",
    };
  }

  const chunkHashes = chunks.map((chunk) => sha256(chunk));

  // Fetch existing chunks to reuse unchanged embeddings
  const existingByHash = new Map<string, number[] | string>();
  let supportsChunkHash = true;

  const { data: existingRows, error: existingErr } = await params.db
    .from("note_embeddings")
    .select("chunk_hash, embedding")
    .eq("note_id", params.noteId);

  if (existingErr) {
    supportsChunkHash = false;
  } else {
    for (const row of existingRows ?? []) {
      if (row.chunk_hash && row.embedding) {
        existingByHash.set(row.chunk_hash, row.embedding);
      }
    }
  }

  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const hash = chunkHashes[i]!;
    if (!existingByHash.has(hash)) {
      missingIndices.push(i);
      missingTexts.push(chunks[i]!);
    }
  }

  if (missingTexts.length === 0 && supportsChunkHash && (existingRows?.length ?? 0) === chunks.length) {
    if (inMemoryCooldown.size > 5_000) inMemoryCooldown.clear();
    inMemoryCooldown.set(params.noteId, nowMs);

    if (supportsHashColumns) {
      await params.db
        .from("notes")
        .update({
          content_hash: contentHash,
          last_embedded_at: new Date(nowMs).toISOString(),
        })
        .eq("id", params.noteId)
        .eq("user_id", params.userId);
    }

    return {
      note_id: params.noteId,
      chunks_created: 0,
      skipped: false,
      reason: "Reused cached chunk vectors",
    };
  }

  // Only call the embedding API if at least one chunk is new/modified, and do it in ONE batch request
  const newlyEmbedded =
    missingTexts.length > 0 ? await generateEmbeddingsBatch(missingTexts, keys) : [];

  const missingVectorByIndex = new Map<number, number[]>();
  missingIndices.forEach((origIdx, batchIdx) => {
    const vec = newlyEmbedded[batchIdx];
    if (vec) missingVectorByIndex.set(origIdx, vec);
  });

  const rowsToInsert = chunks.map((chunk, i) => {
    const hash = chunkHashes[i]!;
    const embedding = existingByHash.get(hash) ?? missingVectorByIndex.get(i);
    return {
      note_id: params.noteId,
      notebook_id: params.notebookId,
      user_id: params.userId,
      chunk_content: chunk,
      embedding,
      chunk_index: i,
      ...(supportsChunkHash ? { chunk_hash: hash } : {}),
    };
  });

  await params.db.from("note_embeddings").delete().eq("note_id", params.noteId);
  const { error: insertErr } = await params.db.from("note_embeddings").insert(rowsToInsert);
  if (insertErr) {
    throw new Error(insertErr.message);
  }

  if (inMemoryCooldown.size > 5_000) inMemoryCooldown.clear();
  inMemoryCooldown.set(params.noteId, nowMs);

  if (supportsHashColumns) {
    await params.db
      .from("notes")
      .update({
        content_hash: contentHash,
        last_embedded_at: new Date(nowMs).toISOString(),
      })
      .eq("id", params.noteId)
      .eq("user_id", params.userId);
  }

  return {
    note_id: params.noteId,
    chunks_created: missingTexts.length,
    skipped: false,
    reason: missingTexts.length === 0 ? "Reused cached chunk vectors" : null,
  };
}

export function clearInMemoryEmbeddingCooldown(noteId: string): void {
  inMemoryCooldown.delete(noteId);
}
