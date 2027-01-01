// AES-256-GCM at rest, whose tag makes a tampered ciphertext an error rather than a plausible value.
// Each caller's key is `keyFor` its own label, so one purpose's key never opens another's.
// Nothing here logs, throws with or returns any part of the plaintext: every failure is the caller's fixed error.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { keyFor, keysFor } from "./keys";

const IV_BYTES = 12;
const TAG_BYTES = 16;

/** `v1.{iv}.{tag}.{ciphertext}`, base64url; versioned so a key or cipher change can tell the two apart. */
const VERSION = "v1";

export interface Sealer {
  seal(value: unknown): string;
  unseal(sealed: string): unknown;
  /** The same value under the current key, where only the previous one still opens it; else `null`. */
  reseal(sealed: string): string | null;
}

/** `label` is a literal, never composed: changing it makes every value sealed under it undecryptable. */
export function sealer(label: string, fail: (operation: "seal" | "unseal") => Error): Sealer {
  function seal(value: unknown): string {
    try {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", keyFor(label), iv);
      const body = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value), "utf8")), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [VERSION, iv.toString("base64url"), tag.toString("base64url"), body.toString("base64url")].join(".");
    } catch {
      // Dropped, not wrapped: the caught error may carry the plaintext.
      throw fail("seal");
    }
  }
  function opened(sealed: string, key: Buffer): unknown {
    try {
      const [version, iv, tag, body] = sealed.split(".");
      if (version !== VERSION || iv === undefined || tag === undefined || body === undefined) return undefined;
      const tagBuf = Buffer.from(tag, "base64url");
      if (tagBuf.length !== TAG_BYTES) return undefined;
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      decipher.setAuthTag(tagBuf);
      const plain = Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]);
      return JSON.parse(plain.toString("utf8"));
    } catch {
      return undefined;
    }
  }
  // `JSON.stringify` never yields the text `undefined`, so `undefined` here only ever means "this key did not open it".
  function unseal(sealed: string): unknown {
    for (const key of keysFor(label)) {
      const value = opened(sealed, key);
      if (value !== undefined) return value;
    }
    throw fail("unseal");
  }
  function reseal(sealed: string): string | null {
    const [current, ...older] = keysFor(label);
    if (older.length === 0 || opened(sealed, current!) !== undefined) return null;
    const value = older.map((key) => opened(sealed, key)).find((one) => one !== undefined);
    return value === undefined ? null : seal(value);
  }
  return { seal, unseal, reseal };
}
