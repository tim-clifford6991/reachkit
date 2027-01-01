// Every server key comes from the one root secret here, each under its own HKDF label, so a rotation has one place to change.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/config/env";

const KEY_BYTES = 32;

/** Whether the root was changed and the one before it still opens what it sealed. */
export const isRotating = (): boolean => env.IP_HASH_SALT_PREVIOUS !== undefined;

/** `label`'s key under each root, current first: the previous root only opens and verifies, it never signs or seals. */
export function keysFor(label: string): Buffer[] {
  const roots = env.IP_HASH_SALT_PREVIOUS === undefined ? [env.IP_HASH_SALT] : [env.IP_HASH_SALT, env.IP_HASH_SALT_PREVIOUS];
  return roots.map((root) => Buffer.from(hkdfSync("sha256", root, "", label, KEY_BYTES)));
}

/** `label` is a literal, never composed: changing it changes every value derived under it. */
export function keyFor(label: string): Buffer {
  return keysFor(label)[0]!;
}

/** HMAC-SHA256 of `data` under `label`'s key. */
export function macFor(label: string, data: string): Buffer {
  return createHmac("sha256", keyFor(label)).update(data).digest();
}

/** Whether `given` is `data`'s MAC under `label` and either root, so a link mailed before a rotation still works. */
export function macMatches(label: string, data: string, given: Buffer): boolean {
  return keysFor(label).some((key) => {
    const expected = createHmac("sha256", key).update(data).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

interface TokenFormat {
  readonly separator?: string;
  /** What the MAC covers, where a link signs more than it carries. */
  readonly signs?: (payload: string) => string;
}

const asIs = (payload: string): string => payload;

/** A mailed link's token, `base64url(payload)<separator>base64url(mac)`: each link keeps its label and separator, so one already mailed still verifies. */
export function signToken(label: string, payload: string, { separator = ".", signs = asIs }: TokenFormat = {}): string {
  return `${Buffer.from(payload).toString("base64url")}${separator}${macFor(label, signs(payload)).toString("base64url")}`;
}

/** The payload `signToken` signed under `label` and either root, or `null`. */
export function readToken(label: string, token: string, { separator = ".", signs = asIs }: TokenFormat = {}): string | null {
  const [encoded, mac, ...rest] = token.split(separator);
  if (encoded === undefined || mac === undefined || rest.length > 0) return null;
  const payload = Buffer.from(encoded, "base64url").toString("utf8");
  return payload !== "" && macMatches(label, signs(payload), Buffer.from(mac, "base64url")) ? payload : null;
}

/** Keyed by the root itself, not a label: stored `scans.network_hash` rows were written that way and must keep matching. */
export function rootMac(data: string): Buffer {
  return createHmac("sha256", env.IP_HASH_SALT).update(data).digest();
}

/** Twelve characters that stand for an address, a site or an id in a log or at a vendor, and never lead back to it. */
export const digestOf = (subject: string): string => createHash("sha256").update(subject.trim().toLowerCase()).digest("hex").slice(0, 12);
