// SPEC §5 *Google connections*: a founder's own Business Profile, read when Your Business opens. What it says is handed to the
// screen and kept nowhere: the row holds the access, Google's id of the profile and the day it was last read.
import { profileClient, type ProfileFacts } from "@/lib/vendors/gbp";
import type { GscRefusal, GscSend } from "@/lib/vendors/gsc";
import { accessEnded, heldAccess, log, UNCHOSEN } from "./connection";

interface Asked {
  siteId: string;
  now: Date;
  send?: GscSend;
}

const KIND = "business_profile";

/** Google's word that the profile is gone from the account, and not that it could not answer. */
const isGone = (refusal: GscRefusal | undefined): boolean =>
  refusal?.step === "profile" && (refusal.status === 404 || (refusal.status === 403 && refusal.googleReason === "PERMISSION_DENIED"));

/** What the profile says now; `null` where there is none to read, `unread` where Google did not answer. Never throws. */
export async function readProfile(a: Asked): Promise<ProfileFacts | "unread" | null> {
  try {
    const connection = await heldAccess({ ...a, kind: KIND }), id = connection?.chosen ?? null;
    if (connection === null || id === null) return null;
    let refusal: GscRefusal | undefined;
    const facts = await profileClient(connection.access, a.send, (last) => (refusal = last)).facts(id);
    const checked_at = a.now.toISOString();
    if (facts === null && accessEnded(refusal)) return (await connection.end("ended", false), null);
    if (facts === null && isGone(refusal)) return (await connection.write({ ...UNCHOSEN, checked_at }), null);
    await connection.write(facts === null ? { checked_at } : { checked_at, read_at: checked_at });
    log("google_connection_read", { siteId: a.siteId, kind: KIND, outcome: facts === null ? "unread" : "read", ...(facts === null ? refusal : {}) });
    return facts ?? "unread";
  } catch (error) {
    log("google_connection_failed", { siteId: a.siteId, kind: KIND, message: String(error) });
    return "unread";
  }
}
