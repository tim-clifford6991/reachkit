// BUILD §4.7 — what each Settings action does, and what it may answer.
//
// This module still reaches nothing itself: no database, no vendor, no
// `fetch`. What it imports are `"use server"` modules — in a client bundle
// such an import is a reference to a Server Function, not the function's
// code, so a `"use client"` panel may still import this file directly and
// nothing that reaches Stripe or Postgres crosses into the browser.
import { openPortal, resumePlan } from "./billing-actions";
import { signOutAction } from "./account-actions";

/** The download, which is a route and not a function because a Server Function cannot stream a
 * file. `GET /api/export` reaches the export leaf with the session's own site and no access gate —
 * "never withheld on account of subscription state" — so this action is the address and nothing
 * more. */
const EXPORT_HREF = "/api/export";

function takeExport(): Promise<ActionOutcome> {
  return Promise.resolve({ done: "elsewhere", href: EXPORT_HREF });
}

/** What an action did. Every arm is a state the screen can render today; none
 *  of them pretends work happened that did not. */
export type ActionOutcome =
  /** Done somewhere that is not ReachKit — Stripe's own billing surface, or a file handed to the
   * browser. `href` is where. */
  | { done: "elsewhere"; href: string }
  /** Done here, in full. */
  | { done: "here" }
  /** The billing surface could not be produced. "Stripe unreachable, or a session refused for any
   * other reason" is one arm and not four, because which refusal it was is an operator's fact:
   * what the customer is owed is that billing cannot be reached, that they may try again, and one
   * way to reach a person, and none of those three sentences differs by reason. Nothing about the
   * plan or the account changed, and the customer is still signed in — both by construction, since
   * the only thing that ran was a session that was never created. */
  | { done: "unreachable" };

export const SETTINGS_ACTIONS = Object.freeze({
  invoices: openPortal,
  resume: resumePlan,
  sign_out: signOutAction,
  export: takeExport,
} satisfies Record<string, () => Promise<ActionOutcome>>);

export type ActionKey = keyof typeof SETTINGS_ACTIONS;
