// SPEC §4 — the Server Functions behind Overview's stops. Each answers a boolean: the written lines are the screen's. The
// screen is read again on a stop, so the card leaves.
"use server";

import { revalidatePath } from "next/cache";
import { requireSetUpAccount } from "../_session/account";
import { stopDraft } from "../calendar/publishing-actions";

export async function stopPage(draftId: string): Promise<boolean> {
  try {
    if ((await stopDraft(draftId)) !== null) return false;
  } catch {
    return false;
  }
  revalidatePath("/app");
  return true;
}

/** Stops one changed fact's waiting pages. `false` only where the change still waits; one already out is drawn as it now stands. */
export async function stopFact(setKey: string): Promise<boolean> {
  const account = await requireSetUpAccount("write");
  try {
    const { stopFactSet } = await import("@/lib/fact-changes/stop");
    return !(await stopFactSet(account.siteId, setKey)).ok;
  } catch {
    return false;
  } finally {
    revalidatePath("/app");
  }
}
