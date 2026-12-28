// SPEC §7 — the Server Function behind the editor's autosave.
//
// The transport between the editor's settled buffer and the engine's one
// writer of an edit (`@/lib/generate/edit`), holding no rule of its own —
// the same footing `calendar/publishing-actions.ts` stands on for §9's
// moves.
//
// **Whose draft.** The session's account, and the draft id arrives from the
// browser: `saveDraftEdit` refuses a row whose `site_id` is not this
// account's site, the same way it refuses a draft that has left review.
//
// **Imported at the call.** This module is imported statically by a client
// component, and the engine reaches `@/lib/db`.
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DESTINATION_HREF } from "../../_shell/destinations";
import { requireAppAccount } from "../../_session/account";
import type { DraftEditOutcome } from "@/lib/generate/edit";
import type { LiveSaveResult, SaveBody, SavedCheck, SaveResult } from "./save";

// The browser can send anything; a wrong shape throws, which the editor's store answers as a retryable refusal.
const SaveBodySchema = z.object({
  draftId: z.string(),
  title: z.string(),
  bodyMd: z.string(),
  description: z.string(),
  faq: z.array(z.strictObject({ question: z.string(), answer: z.string() })),
}) satisfies z.ZodType<SaveBody>;

async function checkOf(saved: Extract<DraftEditOutcome, { ok: true }>): Promise<SavedCheck> {
  const { claimStateOf } = await import("./store");
  const { recordedChecks, recordedVerdictValue, stops } = await import("@/lib/generate/record");
  return {
    claim: claimStateOf(saved.claim === null ? null : recordedVerdictValue(saved.claim)),
    recordedChecks: recordedChecks(saved.failed, saved.run),
    rulesFailed: saved.failed !== null && saved.failed.some((failure) => stops(failure)),
    passed: saved.passed,
  };
}

export async function saveDraft(input: SaveBody): Promise<SaveResult> {
  const body = SaveBodySchema.parse(input);
  const account = await requireAppAccount("write");

  const { saveDraftEdit } = await import("@/lib/generate/edit");
  const outcome = await saveDraftEdit({
    siteId: account.siteId,
    draftId: body.draftId,
    title: body.title,
    bodyMd: body.bodyMd,
    description: body.description,
    faq: body.faq,
  });
  if (!outcome.ok) return outcome;

  // SPEC §7: a page the rules stopped, fixed by the founder. A save that passed every hard rule
  // takes it into review on a fresh window, told and scheduled exactly as the evening's generation
  // is.
  let entered = false;
  if (outcome.passed && outcome.state === "needs_attention") {
    const { enterReview } = await import("@/lib/publish/attempt/window");
    const entry = await enterReview({
      draftId: body.draftId,
      at: outcome.savedAt,
      by: { kind: "customer", userId: account.userId },
    });
    entered = entry.kind === "entered";
    if (entered) {
      const { schedulePublish } = await import("@/jobs/engine");
      await schedulePublish({ draftId: body.draftId });
    }
  }
  // The go-live line on both screens turns on whether the text passed.
  if (entered || outcome.moved) {
    revalidatePath(DESTINATION_HREF.calendar);
    revalidatePath(`/app/draft/${body.draftId}`);
  }

  return { ok: true, savedAt: outcome.savedAt, ...(await checkOf(outcome)), entered };
}

/** SPEC §7 (R19): a live page's edit, saved as a new version at the same
 *  address. `draftId` is the live version; the new one is in the answer. */
export async function saveLiveEdit(input: SaveBody): Promise<LiveSaveResult> {
  const body = SaveBodySchema.parse(input);
  const account = await requireAppAccount("write");

  const { startLiveEdit } = await import("@/lib/generate/edit-live");
  const outcome = await startLiveEdit({
    siteId: account.siteId,
    userId: account.userId,
    liveDraftId: body.draftId,
    title: body.title,
    bodyMd: body.bodyMd,
    description: body.description,
    faq: body.faq,
  });
  if (!outcome.ok || !outcome.changed) return outcome;
  if (outcome.told) {
    const { schedulePublish } = await import("@/jobs/engine");
    await schedulePublish({ draftId: outcome.draftId });
  }
  revalidatePath(DESTINATION_HREF.calendar);
  revalidatePath(`/app/draft/${body.draftId}`);
  const { saved, ...rest } = outcome;
  return { ...rest, check: saved === null ? null : await checkOf(saved) };
}
