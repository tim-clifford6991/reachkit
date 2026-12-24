// BUILD §4.7 — the five actions, as declared interfaces.
//
// The list is closed (`ACTIONS`), and every one of them belongs to a module this screen does not
// own: billing and the Stripe surface, identity and sign-out, and export. The screen offers the
// action and states its consequence; what the action *does* is the owning module's.
//
// An arm nothing can return is worse than no arm: it reads as a state the screen must handle, and
// nothing would ever put the screen in it.
//
// `ActionOutcome`'s three arms are what the five actually answer. `elsewhere` is the billing
// surface, the export download and sign-out — every case where the browser is handed an address
// rather than told an outcome. `here` is a completed run that shows itself in the screen it
// completed on.
//
// This module still reaches nothing itself: no database, no vendor, no
// `fetch`. What it imports are `"use server"` modules — in a client bundle
// such an import is a reference to a Server Function, not the function's
// code, so a `"use client"` panel may still import this file directly and
// nothing that reaches Stripe or Postgres crosses into the browser.
import type { ActionKey } from "./settable";
import { openBillingSurface, resumePlan } from "./billing-actions";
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

/** The five, as one interface. Total over `ActionKey`, so a new action
 *  cannot be called without first being added to `ACTIONS` — and an action
 *  added to `ACTIONS` with no implementation is a compile error here. */
export type SettingsActions = Readonly<Record<ActionKey, () => Promise<ActionOutcome>>>;

export const SETTINGS_ACTIONS: SettingsActions = Object.freeze({
  invoices: openBillingSurface,
  cancel: openBillingSurface,
  resume: resumePlan,
  sign_out: signOutAction,
  export: takeExport,
});
