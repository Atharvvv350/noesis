import crypto from "crypto";

const ENCRYPTION_SECRET = process.env["ENCRYPTION_SECRET_KEY"] ?? process.env["SESSION_SECRET"] ?? "fallback-dev-key-32chars!!!!!!!!";

/** Derive a 32-byte key from the ENCRYPTION_SECRET using SHA-256 */
function getDerivedKey(): Buffer {
  return crypto.createHash("sha256").update(ENCRYPTION_SECRET).digest();
}

/** AES-256-GCM encrypt a plaintext string → base64 ciphertext */
export function encrypt(plaintext: string): string {
  const key = getDerivedKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Pack iv + tag + ciphertext as base64
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

/** AES-256-GCM decrypt a base64 ciphertext → plaintext */
export function decrypt(ciphertext: string): string {
  const key = getDerivedKey();
  const buf = Buffer.from(ciphertext, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(encrypted) + decipher.final("utf8");
}
