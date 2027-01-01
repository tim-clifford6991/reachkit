// BUILD §9 — what a saved settings change does to each draft in review, as one pure
// function (no clock, database or settings read), so every limb is testable at its boundary:
//   1. Never shortened: the result is never earlier than the deadline in force, unless that would leave the page's own day.
//   2. Lengthened keeps the later, up to the page's own publish time (`reviewDeadline`), so no setting moves a dated page.
import type { PublishingSettings } from "../types";
import { keepsDate, publishTimeOn, reviewDeadline } from "./clock";

export interface ReDeadlineInput {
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

/** The deadline one draft holds after the change. Total: "untouched" is the same value, never a null. */
export function newVetoDeadline(a: ReDeadlineInput): Date {
  if (a.correction || a.first === true) return a.currentDeadline;

  const fresh = reviewDeadline(a.enteredReviewAt, a.next.vetoHours, a.date, a.next);
  const later = fresh > a.currentDeadline ? fresh : a.currentDeadline;
  if (!keepsDate(a.changedAt, a.date, a.next)) return later;
  // A zone whose day ends sooner would carry the window past the page's own day.
  const dayEnds = publishTimeOn(a.date, { ...a.next, publishTime: "23:59" });
  return later > dayEnds ? dayEnds : later;
}
