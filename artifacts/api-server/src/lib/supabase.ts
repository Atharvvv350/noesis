import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatedRequest } from "../middlewares/auth.js";

const supabaseUrl =
  process.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"] || "";
const supabaseAnonKey =
  process.env["VITE_SUPABASE_ANON_KEY"] || process.env["SUPABASE_ANON_KEY"] || "";
const supabaseServiceRoleKey =
  process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";

if (!supabaseUrl) {
  throw new Error("SUPABASE_URL (or VITE_SUPABASE_URL) is required");
}
if (!supabaseAnonKey) {
  throw new Error("SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY) is required");
}
if (process.env["NODE_ENV"] === "production" && !supabaseServiceRoleKey) {
  console.warn(
    "WARNING: SUPABASE_SERVICE_ROLE_KEY is not set in production. supabaseAdmin will operate with anonymous RLS privileges."
  );
}

/**
 * Admin client — uses the service role key if available (bypassing RLS).
 * Falls back to the anon key in local dev environments where only public keys are configured.
 */
export const supabaseAdmin: SupabaseClient = createClient(
  supabaseUrl,
  supabaseServiceRoleKey || supabaseAnonKey,
  {
    auth: { autoRefreshToken: false, persistSession: false },
  }
);

/**
 * Create a user-scoped Supabase client that enforces RLS via the user's JWT.
 *
 * Note: We pass the Authorization header directly in `global.headers` instead of
 * using `accessToken: async () => ...` so that the `.auth` namespace remains enabled.
 */
export function createUserClient(accessToken: string): SupabaseClient {
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** Return user-scoped Supabase client for an authenticated request */
export function getDb(req: AuthenticatedRequest): SupabaseClient {
  return createUserClient(req.accessToken);
}

export { supabaseUrl, supabaseAnonKey };

