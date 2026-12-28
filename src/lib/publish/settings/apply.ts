// BUILD §9 — what a saved settings change does to each draft not yet published, as one pure
// function (no clock, database or settings read), so every limb is testable at its boundary:
//   1. Scope: a page in review; a published or stopped one, and one with no window running yet, are untouched.
//   2. Never shortened: the result is never earlier than the deadline in force, unless that would leave the page's own day.
//   3. Lengthened keeps the later, up to the page's own publish time (`reviewDeadline`), so no setting moves a dated page.
import type { State } from "../types";
import { keepsDate, publishTimeOn, reviewDeadline } from "./clock";
import type { PublishingSettings } from "./settings";

/** The states a settings change reaches: §9's ten minus the resting ones, so a new state joins unless it rests. */
export const NOT_YET_PUBLISHED: readonly State[] = Object.freeze([
  "planned",
  "generating",
  "in_review",
  "approved",
  "publishing",
  "failed",
  "needs_attention",
] as const);

export function isNotYetPublished(state: State): boolean {
  return NOT_YET_PUBLISHED.includes(state);
}

export interface ReDeadlineInput {
  state: State;
  /** When the page entered review, from its own transition record, never a clock. */
  enteredReviewAt: Date;
  currentDeadline: Date;
  /** The page's own day (`drafts.scheduled_for`), or `null` where it has none. */
  date: string | null;
  /** A fact's correction: its set shares the one window it was told. */
  correction: boolean;
  /** The customer's first page: it goes live when it was told. */
  first?: boolean;
  next: PublishingSettings;
  changedAt: Date;
}

/** The deadline one draft holds after the change. Total: out of scope, "untouched" is the same value, never a null. */
export function newVetoDeadline(a: ReDeadlineInput): Date {
  if (a.state !== "in_review" || a.correction || a.first === true) return a.currentDeadline;

  const fresh = reviewDeadline(a.enteredReviewAt, a.next.vetoHours, a.date, a.next);
  const later = fresh > a.currentDeadline ? fresh : a.currentDeadline;
  if (!keepsDate(a.changedAt, a.date, a.next)) return later;
  // A zone whose day ends sooner would carry the window past the page's own day.
  const dayEnds = publishTimeOn(a.date, { ...a.next, publishTime: "23:59" });
  return later > dayEnds ? dayEnds : later;
}
