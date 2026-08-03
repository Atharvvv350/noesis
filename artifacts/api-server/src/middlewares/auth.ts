import { Request, Response, NextFunction } from "express";
import { supabaseAdmin } from "../lib/supabase.js";

export interface AuthenticatedRequest extends Request {
  userId: string;
  userEmail: string;
  accessToken: string;
}

/**
 * Validates the Supabase JWT from the Authorization header.
 * Sets req.userId, req.userEmail, and req.accessToken on success.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers["authorization"];
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid Authorization header" });
    return;
  }

  const token = authHeader.slice(7);

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    const r = req as AuthenticatedRequest;
    r.userId = data.user.id;
    r.userEmail = data.user.email ?? "";
    r.accessToken = token;
    next();
  } catch {
    res.status(401).json({ error: "Token validation failed" });
  }
}
