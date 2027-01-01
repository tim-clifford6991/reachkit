// SPEC §3 *Delete* — the Server Function behind the danger zone's two irreversible actions.
// The engine is imported inside the call: it reaches `@/lib/db`, and a client component imports this module statically.
"use server";

import { revalidatePath } from "next/cache";
import { SIGNIN_PATH } from "@/lib/account/identity/addresses";
import { copy } from "@/lib/presentation/copy";
import { CONFIRM_WORD_KEY, matchesConfirmWord, type DangerActionKey, type DangerOutcome } from "./danger-state";
import { SETTINGS_TAB_HREF } from "./tabs";

const NOT_FINISHED = { ran: false, lineKey: "danger.not-finished" } as const;
/** A full navigation, so the middleware reads the cookies as they now are. */
const SIGNED_OUT = { ran: true, action: "signed_out", href: SIGNIN_PATH } as const;

/** Runs the action whose words were typed, for the signed-in account alone. Both actions repeat safely, so a run that
 *  stopped part way is finished by pressing again. */
export async function runDangerAction(action: DangerActionKey, typedWord: string): Promise<DangerOutcome> {
  if (!matchesConfirmWord(typedWord, copy(CONFIRM_WORD_KEY[action]))) return NOT_FINISHED;

  const { currentSession } = await import("@/lib/account/identity");
  const session = await currentSession();
  if (session === null) return SIGNED_OUT;
  if (session.siteId === null) return NOT_FINISHED;

  const { deleteAccount, unpublishEverything } = await import("@/lib/account/lifecycle");
  if (action === "delete_account") {
    const deleted = await deleteAccount({ siteId: session.siteId });
    return deleted.ok || deleted.reason === "already_deleted" ? SIGNED_OUT : NOT_FINISHED;
  }

  const run = await unpublishEverything({ siteId: session.siteId, userId: session.userId });
  if (!run.ok) return NOT_FINISHED;
  revalidatePath(SETTINGS_TAB_HREF.account);
  return {
    ran: true,
    action: "unpublish_all",
    lineKey: run.result.lineKey,
    takenDown: run.result.takenDown,
    stillLive: run.result.stillLive.map((d) => ({ kind: d.kind, liveUrls: [...d.liveUrls] })),
  };
}
