import crypto from "crypto";

const FALLBACK_DEV_SECRET = "fallback-dev-key-32chars!!!!!!!!";

function getPrimaryEncryptionSecret(): string {
  return (
    process.env["ENCRYPTION_SECRET_KEY"]?.trim() ||
    process.env["SESSION_SECRET"]?.trim() ||
    FALLBACK_DEV_SECRET
  );
}

function getDecryptionCandidateSecrets(): string[] {
  const candidates: string[] = [];
  const pushUnique = (val: string | undefined) => {
    const trimmed = val?.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  pushUnique(getPrimaryEncryptionSecret());
  pushUnique(process.env["ENCRYPTION_SECRET_KEY"]);
  pushUnique(process.env["SESSION_SECRET"]);

  const extraFallbacks = process.env["ENCRYPTION_FALLBACK_KEYS"];
  if (extraFallbacks) {
    for (const part of extraFallbacks.split(",")) {
      pushUnique(part);
    }
  }

  pushUnique(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
  pushUnique(FALLBACK_DEV_SECRET);
  return candidates;
}

/** Derive a 32-byte key from a secret string using SHA-256 */
function getDerivedKey(secret = getPrimaryEncryptionSecret()): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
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

function decryptWithSecret(buf: Buffer, secret: string): string {
  const key = getDerivedKey(secret);
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

/**
 * AES-256-GCM decrypt a base64 ciphertext, falling back across legacy/environment
 * secrets when keys were encrypted before ENCRYPTION_SECRET_KEY was configured or rotated.
 */
export function decryptWithMetadata(ciphertext: string): {
  plaintext: string;
  usedFallbackSecret: boolean;
} {
  const buf = Buffer.from(ciphertext, "base64");
  if (buf.length < 28) {
    throw new Error("Invalid encrypted payload");
  }

  const secrets = getDecryptionCandidateSecrets();
  let firstErr: unknown;

  for (let i = 0; i < secrets.length; i++) {
    try {
      const plaintext = decryptWithSecret(buf, secrets[i]!);
      return { plaintext, usedFallbackSecret: i > 0 };
    } catch (err) {
      if (i === 0) firstErr = err;
    }
  }

  throw firstErr instanceof Error ? firstErr : new Error("Decryption failed");
}

/** AES-256-GCM decrypt a base64 ciphertext → plaintext */
export function decrypt(ciphertext: string): string {
  return decryptWithMetadata(ciphertext).plaintext;
}
