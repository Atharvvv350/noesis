-- ============================================================================
-- NOESIS — AI Quota Optimization & Feature Enhancements (001_noesis_enhancements.sql)
-- Run this in Supabase Dashboard -> SQL Editor on existing or new databases.
-- Safe to run multiple times (idempotent).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Profiles: BYOK Claude key + preferred AI provider
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS byok_claude_key text,
  ADD COLUMN IF NOT EXISTS preferred_ai_provider text NOT NULL DEFAULT 'auto';

-- 2. Notes: Content hash (skip unchanged embeddings), DB-backed cooldown, and zero-cost FTS
ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS content_hash text,
  ADD COLUMN IF NOT EXISTS last_embedded_at timestamptz,
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (
      to_tsvector('english', coalesce(title, '') || ' ' || coalesce(plain_text, ''))
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_notes_notebook_user_updated
  ON public.notes (notebook_id, user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notes_search_tsv
  ON public.notes USING GIN (search_tsv);

-- 3. Note Embeddings: Chunk-level hash dedup + HNSW vector index
ALTER TABLE public.note_embeddings
  ADD COLUMN IF NOT EXISTS chunk_hash text;

CREATE INDEX IF NOT EXISTS idx_note_embeddings_note_hash
  ON public.note_embeddings (note_id, chunk_hash);

CREATE INDEX IF NOT EXISTS idx_note_embeddings_notebook_user
  ON public.note_embeddings (notebook_id, user_id);

CREATE INDEX IF NOT EXISTS idx_note_embeddings_hnsw
  ON public.note_embeddings USING hnsw (embedding vector_cosine_ops);

-- 4. Persistent OCR upload records + SHA-256 file_hash cache
CREATE TABLE IF NOT EXISTS public.notebook_ocr_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_id uuid NOT NULL REFERENCES public.notebooks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note_id uuid REFERENCES public.notes(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size integer NOT NULL DEFAULT 0,
  file_hash text,
  status text NOT NULL DEFAULT 'success',
  extracted_text text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notebook_ocr_files
  ADD COLUMN IF NOT EXISTS file_hash text;

CREATE INDEX IF NOT EXISTS idx_notebook_ocr_files_lookup
  ON public.notebook_ocr_files (notebook_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notebook_ocr_files_hash_cache
  ON public.notebook_ocr_files (user_id, file_hash)
  WHERE status = 'success' AND extracted_text IS NOT NULL;

ALTER TABLE public.notebook_ocr_files ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notebook_ocr_files'
      AND policyname = 'Users manage their own OCR file records'
  ) THEN
    CREATE POLICY "Users manage their own OCR file records"
      ON public.notebook_ocr_files
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END
$$;

-- 5. AI Action Response Cache (prevents re-spending tokens on unchanged text)
CREATE TABLE IF NOT EXISTS public.ai_action_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cache_key text NOT NULL,
  action text NOT NULL,
  provider text NOT NULL,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_action_cache_user_key
  ON public.ai_action_cache (user_id, cache_key);

ALTER TABLE public.ai_action_cache ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'ai_action_cache' AND policyname = 'Users manage own AI action cache'
  ) THEN
    CREATE POLICY "Users manage own AI action cache"
      ON public.ai_action_cache
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END
$$;

-- 6. Zero-API-cost Postgres Full-Text Search RPC for hybrid RAG
CREATE OR REPLACE FUNCTION public.search_notes_fts(
  p_notebook_id uuid,
  p_user_id uuid,
  p_query text,
  p_limit integer DEFAULT 6
)
RETURNS TABLE (
  note_id uuid,
  title text,
  plain_text text,
  rank real
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    n.id AS note_id,
    n.title,
    n.plain_text,
    ts_rank(n.search_tsv, websearch_to_tsquery('english', p_query)) AS rank
  FROM public.notes n
  WHERE n.notebook_id = p_notebook_id
    AND n.user_id = p_user_id
    AND auth.uid() = p_user_id
    AND length(trim(coalesce(n.plain_text, ''))) > 0
    AND n.search_tsv @@ websearch_to_tsquery('english', p_query)
  ORDER BY rank DESC, n.updated_at DESC
  LIMIT p_limit;
$$;
