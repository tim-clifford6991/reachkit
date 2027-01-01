// BUILD §12 · §4.7 — the kind-scoped unsubscribe token: one mail off, the other two untouched,
// nothing outside the three reachable. Signed over `(userId, kind)` for `/unsubscribe/{token}`, a
// separate format from the lead opt-out's address-signed token. No expiry, so a link never stops
// working. Reading is pure, so a scanner's prefetch switches nothing off; `applyUnsubscribeToken`,
// reached by the page's button and RFC 8058's POST, is the only writer and is idempotent. The key
// is `keyFor` a label no other token uses.
import { readToken, signToken } from "@/lib/crypto/keys";
import { TOGGLE_KINDS, type NotifyKind } from "../kinds";
import { setNotifyPref } from "./index";

const HKDF_INFO = "reachkit/unsubscribe-token/v1";

function payloadOf(a: { userId: string; kind: NotifyKind }): string {
  // A uuid and a fixed word cannot contain the separator, so no escaping is needed.
  return `${a.userId}:${a.kind}`;
}

export function unsubscribeTokenFor(a: { userId: string; kind: NotifyKind }): string {
  return signToken(HKDF_INFO, payloadOf(a));
}

function isNotifyKind(value: string): value is NotifyKind {
  return (TOGGLE_KINDS as readonly string[]).includes(value);
}

/** Pure: verifies the signature and returns what the token names, or invalid. */
export function readUnsubscribeToken(
  token: string
): { userId: string; kind: NotifyKind } | { error: "invalid" } {
  const payload = readToken(HKDF_INFO, token);
  if (payload === null) return { error: "invalid" };

  const separator = payload.lastIndexOf(":");
  if (separator <= 0) return { error: "invalid" };
  const userId = payload.slice(0, separator);
  const kind = payload.slice(separator + 1);
  if (userId === "" || !isNotifyKind(kind)) return { error: "invalid" };
  return { userId, kind };
}

/** The only writer: switches off exactly the signed kind. Idempotent. */
export async function applyUnsubscribeToken(
  token: string
): Promise<{ switchedOff: NotifyKind } | { error: "invalid" } | { error: "unavailable" }> {
  const read = readUnsubscribeToken(token);
  if ("error" in read) return read;
  try {
    await setNotifyPref({ userId: read.userId, kind: read.kind, on: false });
  } catch {
    // Our store failed, so not "invalid": the link is not what is broken.
    return { error: "unavailable" };
  }
  return { switchedOff: read.kind };
}
