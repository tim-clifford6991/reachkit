// SPEC §5 *Google connections*: a founder's own Business Profile, read when Your Business opens. What it says is handed to the
// screen and kept nowhere: the row holds the access, Google's id of the profile and the day it was last read.
import { profileClient, type ProfileFacts, type ProfileName } from "@/lib/vendors/gbp";
import type { GscRefusal, GscSend } from "@/lib/vendors/gsc";
import { heldAccess, log } from "./connection";

interface Asked {
  siteId: string;
  now: Date;
  send?: GscSend;
}

const KIND = "business_profile";

/** Google's word that the access or the profile is gone, and not that it could not answer. */
const isGone = (refusal: GscRefusal | undefined): boolean =>
  refusal !== undefined && (refusal.step === "token" ? refusal.googleReason === "invalid_grant" : refusal.step === "profile" && (refusal.status === 404 || (refusal.status === 403 && refusal.googleReason === "PERMISSION_DENIED")));

/** What the profile says now; `null` where there is none to read, `unread` where Google did not answer. Never throws. */
export async function readProfile(a: Asked): Promise<ProfileFacts | "unread" | null> {
  try {
    const connection = await heldAccess({ ...a, kind: KIND }), id = connection?.properties[0];
    if (connection === null || id === undefined) return null;
    let refusal: GscRefusal | undefined;
    const facts = await profileClient(connection.access, a.send, (last) => (refusal = last)).facts(id);
    if (facts === null && isGone(refusal)) return (await connection.end("ended", refusal?.step !== "token"), null);
    const checked_at = a.now.toISOString();
    await connection.write(facts === null ? { checked_at } : { checked_at, read_at: checked_at });
    log("google_connection_read", { siteId: a.siteId, kind: KIND, outcome: facts === null ? "unread" : "read", ...(facts === null ? refusal : {}) });
    return facts ?? "unread";
  } catch (error) {
    log("google_connection_failed", { siteId: a.siteId, kind: KIND, message: String(error) });
    return "unread";
  }
}

/** The profiles the founder chooses from, asked of Google each time; `null` where it did not answer. Never throws. */
export async function profilesToChoose(a: Asked): Promise<ProfileName[] | null> {
  try {
    const connection = await heldAccess({ ...a, kind: KIND });
    return connection === null ? null : await profileClient(connection.access, a.send).profiles();
  } catch (error) {
    log("google_connection_failed", { siteId: a.siteId, kind: KIND, message: String(error) });
    return null;
  }
}

/** Keeps the profile the founder chose; `false` where their Google account does not hold it, or nothing was kept. */
export async function chooseProfile(a: Asked & { id: string }): Promise<boolean> {
  const connection = await heldAccess({ ...a, kind: KIND });
  const held = connection === null ? null : await profileClient(connection.access, a.send).profiles();
  if (connection === null || held?.some((profile) => profile.id === a.id) !== true) return false;
  await connection.write({ properties: [a.id], checked_at: null, read_at: null });
  return true;
}
