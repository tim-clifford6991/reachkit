// src/lib/presentation/copy/keys/danger.ts — BP-020 decision 5, WO-041
//
// The destructive-action surfaces' sentences. No string was seeded here at
// WO-041. The block that owns each destructive-action
// surface fills this file and touches no other partition.
//
// 2026-09-05: issue #18 (BUILD §4.7) fills the danger zone Settings carries.
// The split is the same one `keys/settings.ts` states: a word or sentence
// §4.7 itself prints is transcribed verbatim; a sentence nothing in the spec
// writes is the owner's.
//
// The two consequence lines are the owner's half.
// §4.7 states the danger zone's standing promise — "pages are exported to
// you first, never silently destroyed" — and that line is transcribed below
// and rendered on the card at rest. What each of the two actions does to
// *this* customer, stated before it runs (REQ-078/REQ-079, issue #52), is a
// sentence no clause writes, so its words are the owner's. The two-step
// disclosure is structural: each key is a written line inside a step that
// exists regardless.
//
// 2026-09-10, issue #460: every sentence this partition still owed is now
// written — the owner approved the drafted set ("copy proposal
// approved", proposal sheet
// https://claude.ai/code/artifact/546f45a0-a996-4d25-b85e-fb03fda7b102)
// and the strings land here byte for byte. The values that approval names
// are the owner's; nothing here is composed.
import type { CopyPartition } from "../registry.ts";

export const DANGER_COPY = Object.freeze({
  "danger.zone.title": "Danger Zone",
  "danger.unpublish-all": "Take Every Page Down",
  "danger.delete-account": "Delete My Account",
  // The fold's lead and the pause pointer ("pause publishing" is its link), issue 1751.
  "danger.zone.lead": "Take every page down, or delete your account.",
  "danger.pause.line": "To stop new pages without taking any down, pause publishing instead.",
  "danger.pause.link": "pause publishing",
  "danger.unpublish-all.consequence": "We take every page down and pause publishing. Your account stays, and you can turn publishing on again.",
  "danger.delete-account.consequence": "We take every page down. Your account closes for good, with no more charges.",
  // The "Are you sure?" step before deletion runs: one line per consequence, then the two buttons.
  "danger.delete-account.consequence.no-site": "Your account closes for good, with no more charges.",
  "danger.delete-account.sure.title": "Are You Sure?",
  "danger.delete-account.sure.hosted": "Every page we host for you is taken down now.",
  "danger.delete-account.sure.plan": "Your subscription ends now, with no refund for the rest of the month. In your first {guaranteeDays} days, reply to any of our emails for a refund first.",
  "danger.delete-account.sure.closed": "Your account closes, and you are signed out on every device.",
  "danger.delete-account.sure.free-report": "Any free report on your website stays public until you ask us to remove it.",
  "danger.delete-account.sure.erased": "The rest is erased within {days} days and cannot be recovered.",
  "danger.delete-account.sure.download": "If you want a copy of your pages, check that your download has finished.",
  "danger.delete-account.sure.kept": "We keep invoices, refund records, your name and email, and any opt-out from our mail.",
  "danger.delete-account.keep": "Keep My Account",

  // Either run stopped part way. It repeats safely, so trying again finishes it.
  "danger.not-finished": "That didn’t finish. Please try again, or reply to any of our emails.",
  "danger.some-still-live": "We couldn’t reach your site, so some pages are still live. They’re listed below.",
  "danger.all-taken-down": "Every page is down.",

  "danger.export-take": "To keep a copy of your pages, download them first.",

  // c2's typed confirmation. The label and the placeholder are one key —
  // the `/signin` precedent — and `{word}` is what the customer must type.
  "danger.type-to-confirm": "Type “{word}” to confirm",

  /* The word itself, one key per action (owner ruling, 2026-09-07).
   *
   * What the customer reads in `{word}` and types is this value, compared
   * on both sides, trimmed and case-insensitively.
   *
   * Two keys and not one with the action interpolated: they are two words
   * the owner writes, and a single key with a slot would make the product's
   * two most destructive confirmations share one sentence. */
  "danger.confirm-word.unpublish-all": "unpublish all",
  "danger.confirm-word.delete-account": "delete account",

  "danger.taken-down-count": "Pages taken down: {pages}. Publishing is now off and stays off until you switch it on.",
}) satisfies CopyPartition;
