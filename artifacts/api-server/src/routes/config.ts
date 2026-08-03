import { Router } from "express";
import { supabaseUrl, supabaseAnonKey } from "../lib/supabase.js";

const router = Router();

/**
 * GET /api/config
 * Returns public Supabase config for the frontend.
 * The anon key is safe to expose — it's subject to Supabase RLS.
 */
router.get("/config", (_req, res) => {
  res.json({
    supabaseUrl,
    supabaseAnonKey,
  });
});

export default router;
