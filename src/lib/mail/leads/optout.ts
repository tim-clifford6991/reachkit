// BUILD §4.2 — the opt-out token: one capability, no expiry, idempotent. Signed over an email address, it only suppresses that address's follow-up.
// It is ADR-042's second format, apart from the kind-scoped unsubscribe; HKDF labels separate the keys so neither token passes as the other.
// No expiry, so a mail found a year later can still be switched off.
// Applied on arrival, not by a button: a prefetch that over-stops follow-up costs nothing (`first-page` is unstoppable), a button can cost the only way out.
// The key is `keyFor` a label no other token uses.
import { readToken, signToken } from "@/lib/crypto/keys";
import { normaliseAddress, suppressAddress } from "./suppress";

const HKDF_INFO = "reachkit/opt-out-token/v1";

/** Signed on the normalised address, so a mixed-case address is the same person. */
export function optOutTokenFor(email: string): string {
  return signToken(HKDF_INFO, normaliseAddress(email));
}

/** Pure: verifies the signature and returns the address, so the format is assertable without a database. */
export function readOptOutToken(token: string): { email: string } | { error: "invalid" } {
  const email = readToken(HKDF_INFO, token);
  return email === null ? { error: "invalid" } : { email };
}

/** The only writer, idempotent on the suppression's primary key. `'unavailable'` is not "invalid link": our store being down is not the reader's fault. */
export async function applyOptOutToken(
  token: string
): Promise<{ email: string } | { error: "invalid" } | { error: "unavailable" }> {
  const read = readOptOutToken(token);
  if ("error" in read) return read;

  const suppressed = await suppressAddress(read.email);
  if (!suppressed.suppressed) return { error: "unavailable" };
  return { email: read.email };
}
