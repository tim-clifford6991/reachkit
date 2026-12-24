// BUILD §9 — REQ-057 criterion 2's conjuncts, in exactly one place: publishable when the veto window has expired,
// and no claim re-check is outstanding (REQ-053 c5); it publishes at the first
// publish time at or after that, never before, or at once where that moment falls after its own day's publish time.
// No clock: the deadline is the moment it becomes publishable, and whether it has arrived is `publishable_and_due`'s
// question, one clock per pass. No settings read: the governing pair arrives on the `DraftView`.
import type { DraftView } from "../types";
import { localDateOf, nextPublishTimeAtOrAfter, publishDateAtOrAfter } from "../settings/clock";
import { settingsOf } from "../settings/pair";
import type { PublishingSettings } from "../settings/settings";

/** The two conjuncts, closed; another would be a change to criterion 2.
 *  - `window` — no veto window running, so nothing has yet expired.
 *  - `claim_recheck` — criterion 2's (REQ-053 c5's state). */
export type NotPublishable = "window" | "claim_recheck";

export type PublishableAnswer =
  | { publishable: true; at: Date }
  | { publishable: false; because: NotPublishable };

/** The one expression of criterion 2; `at` comes from `nextPublishTimeAtOrAfter`, never a second clock. */
export function becomesPublishable(d: DraftView): PublishableAnswer {
  // At a zero window the deadline is the moment of entering review, so it is publishable at once (criterion 7).
  if (d.vetoDeadline === null) return { publishable: false, because: "window" };

  if (d.claimRecheckOutstanding) return { publishable: false, because: "claim_recheck" };

  return { publishable: true, at: publishMoment(d.vetoDeadline, d.scheduledFor ?? null, settingsOf(d.governing)) };
}

/** The first publish time at or after `became`; a page that missed its own day's publish time goes out that day at once. */
export function publishMoment(became: Date, date: string | null, s: PublishingSettings): Date {
  const at = nextPublishTimeAtOrAfter(became, s);
  return date !== null && localDateOf(became, s) === date && publishDateAtOrAfter(at, s) > date ? became : at;
}
