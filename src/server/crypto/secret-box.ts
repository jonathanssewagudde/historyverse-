import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Secrets at rest (OAuth tokens, upload session URIs) are sealed with AES-256-GCM. The key is
 * derived from AUTH_SECRET with HKDF, separately for each purpose, so one sealed value can never
 * be opened as another. Rotating AUTH_SECRET makes sealed values unreadable: the YouTube channel
 * must then be connected again.
 */

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

type Purpose = "youtube-token" | "youtube-upload-session" | "oauth-state";

function key(secret: string | undefined, purpose: Purpose): Buffer {
  if (!secret || secret.length < 32) throw new SecretBoxError("AUTH_SECRET is not configured.");
  return Buffer.from(hkdfSync("sha256", secret, "historyverse", `historyverse/${purpose}/v1`, 32));
}

const b64 = (b: Buffer) => b.toString("base64url");

export function seal(secret: string | undefined, purpose: Purpose, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, purpose), iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${b64(iv)}.${b64(cipher.getAuthTag())}.${b64(body)}`;
}

export function open(secret: string | undefined, purpose: Purpose, sealed: string): string {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) {
    throw new SecretBoxError("Unreadable sealed value.");
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key(secret, purpose),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(body, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretBoxError("The sealed value cannot be opened (was AUTH_SECRET changed?).");
  }
}

/** A tamper-evident value (not secret), e.g. the OAuth state cookie. */
export function sign(secret: string | undefined, value: string): string {
  const mac = createHmac("sha256", key(secret, "oauth-state")).update(value).digest();
  return `${value}.${b64(mac)}`;
}

export function verifySigned(secret: string | undefined, signed: string): string | null {
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = signed.slice(0, dot);
  const given = Buffer.from(signed.slice(dot + 1), "base64url");
  const expected = createHmac("sha256", key(secret, "oauth-state")).update(value).digest();
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}
