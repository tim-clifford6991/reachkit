// SPEC §7 — the Server Functions behind a page's controls. Each moves the page through §9's engine and holds no rule of its
// own. The draft id arrives from the browser, so every write first proves the page is the signed-in account's.
//
// The engine is imported inside the call: a client component imports this file, and a top-level import would make
// rendering the calendar require the database's environment.
"use server";

import { revalidatePath } from "next/cache";
import { DESTINATION_HREF } from "../_shell/destinations";
import { requireAppAccount } from "../_session/account";

/** A refusal beside the machine's own: a page this account does not own. */
const NOT_YOUR_PAGE = "not_your_page";

/** `matchedEntry` where the customer's never-claim list refused it: their own words. */
type PageRefusal = { ok: false; refused: string; matchedEntry?: string };

/** *Stop This Page* on a page that has not gone live: §9's `→ skipped`. */
export async function stopDraft(draftId: string): Promise<string | null> {
  const refused = await pageWrite(draftId, async (a) => {
    const { transition } = await import("@/lib/publish/machine");
    const moved = await transition(a.draftId, "skipped", { kind: "customer", userId: a.userId });
    return moved.ok ? { ok: true } : { ok: false, refused: moved.refused === "guard" ? (moved.failedGuard ?? "guard") : moved.refused };
  });
  return refused?.refused ?? null;
}

/** The customer's press on a page that waits for them (`UNSEEN`): it enters review with its window, and its time to go live. */
export async function putLiveDraft(draftId: string): Promise<string | null> {
  const refused = await pageWrite(draftId, async (a) => {
    const { enterReview } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({ draftId: a.draftId, at: new Date(), by: { kind: "customer", userId: a.userId } });
    if (entry.kind === "not_entered") return { ok: false, refused: entry.reason };
    await (await import("@/jobs/engine")).schedulePublish({ draftId: a.draftId });
    return { ok: true };
  });
  return refused?.refused ?? null;
}

/** One write on a page the account owns. Both screens are read again on a success, since both draw their controls from the
 *  page's state; a refusal wrote nothing. */
async function pageWrite(
  draftId: string,
  write: (a: { draftId: string; userId: string }) => Promise<{ ok: true } | PageRefusal>
): Promise<PageRefusal | null> {
  const account = await requireAppAccount("write");
  const { siteOwnsDraft } = await import("../_session/store");
  if (!(await siteOwnsDraft(account.siteId, draftId))) return { ok: false, refused: NOT_YOUR_PAGE };
  const result = await write({ draftId, userId: account.userId });
  if (!result.ok) return result;
  revalidatePath(DESTINATION_HREF.calendar);
  revalidatePath(`/app/draft/${draftId}`);
  return null;
}

/** *Stop This Page* on a live page, and *Put back* inside its window. */
export async function takeDownDraft(draftId: string): Promise<PageRefusal | null> {
  const { takeDown } = await import("@/lib/publish/attempt/take-down");
  return pageWrite(draftId, takeDown);
}

export async function putBackDraft(draftId: string): Promise<PageRefusal | null> {
  const { putBack } = await import("@/lib/publish/attempt/take-down");
  return pageWrite(draftId, putBack);
}
