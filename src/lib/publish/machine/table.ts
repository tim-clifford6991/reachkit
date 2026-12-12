// BUILD §9 — the state machine as frozen data.
//
// §9's diagram, verbatim:
//
//     planned → generating → in_review → approved → publishing → published
//                               ↓ veto                  ↓ fail
//                            skipped            failed → retry ×3 → needs_attention
//     published → unpublished (always available)
//     unpublished → published (the customer's put-back)
//
// Seventeen edges, ten states, one terminal, as data only so it is asserted without a database; `transition()`
// (`./index.ts`) is the only thing that moves a page along it.
import type { Actor, State } from "../types";

/** The ten states, in the order §9 draws them. */
export const STATES: readonly State[] = Object.freeze([
  "planned",
  "generating",
  "in_review",
  "approved",
  "publishing",
  "published",
  "skipped",
  "failed",
  "needs_attention",
  "unpublished",
] as const);

/**
 * The seventeen edges, transcribed — not derived, not sorted, not generated.
 *
 * Seven are implied by §9's prose rather than drawn by its diagram, and each
 * is stated with its source:
 *
 *  - `planned → skipped` — §9's draft-by-default: the customer may stop a
 *    page before anything is generated for it, and there is no other state
 *    for a page taken off its date.
 *  - `generating → needs_attention` — §8 rule 4: "failure = regenerate,
 *    twice = needs-attention", so no failure leaves a page resting in
 *    `generating`.
 *  - `needs_attention → publishing` — §9 makes an expired credential "a
 *    **state** (reconnect prompt, queue holds), not an error loop"; the
 *    queue that holds resumes into the publish it was holding.
 *  - `needs_attention → generating` — the customer's own restart, which is
 *    why §8's bound on *automatic* regeneration is not raised by it.
 *  - `needs_attention → skipped` — §9 c3's promise that no page is left in
 *    a state it has no way out of.
 *  - `needs_attention → in_review` — a stopped page that passes every hard rule, after the founder's edit or the
 *    daily re-check under today's rules, enters review with a fresh veto window (docs/SPEC.md §7 A stopped page re-checked at 0¢).
 *  - `unpublished → published` — SPEC §7: the customer puts
 *    back a page they took down themselves, the same version at the same
 *    address, inside `TAKE_DOWN.PUT_BACK_DAYS`, after their own take-down
 *    (`put_back_window`). Its one other guard set is the system's, reason
 *    `RESTORE_EARNING` (`SYSTEM_GUARDS`): a version a move or merge took down
 *    returns, once, where its address still earns Google impressions. A page
 *    the customer or *unpublish everything* took down has no other way back.
 *
 * There is no edge back out of `skipped`, and none into `planned`: a page
 * the customer stopped is never returned to a destination by any later
 * attempt, and no attempt ever leaves `unpublished`.
 */
export const TRANSITIONS: readonly (readonly [State, State])[] = Object.freeze([
  Object.freeze(["planned", "generating"] as const),
  Object.freeze(["planned", "skipped"] as const),
  Object.freeze(["generating", "in_review"] as const),
  Object.freeze(["generating", "needs_attention"] as const),
  Object.freeze(["in_review", "approved"] as const),
  Object.freeze(["in_review", "skipped"] as const),
  Object.freeze(["approved", "publishing"] as const),
  Object.freeze(["publishing", "published"] as const),
  Object.freeze(["publishing", "failed"] as const),
  Object.freeze(["failed", "publishing"] as const),
  Object.freeze(["failed", "needs_attention"] as const),
  Object.freeze(["needs_attention", "publishing"] as const),
  Object.freeze(["needs_attention", "generating"] as const),
  Object.freeze(["needs_attention", "skipped"] as const),
  Object.freeze(["needs_attention", "in_review"] as const),
  Object.freeze(["published", "unpublished"] as const),
  Object.freeze(["unpublished", "published"] as const),
] as const);

/** The one state no edge leaves, asserted against `TRANSITIONS`, never a second list. */
export const TERMINAL: readonly State[] = Object.freeze(["skipped"] as const);

/** Not one of the seventeen, or a named guard said no; never an exception, never the page moved elsewhere. */
export type Refusal = "not_a_transition" | "guard";

/** The reason the system's restore of an earning address is recorded and guarded under. */
export const RESTORE_EARNING = "restore:earning";

/** The named guards. A guard is a condition on an *edge*, evaluated
 *  in list order; the first that fails names itself in the refusal. */
export type GuardId =
  /** every edge whose target is `publishing`: only a draft whose text as
   *  it stands passed every hard rule — so a draft one of those rules
   *  stopped is never published by starting an attempt, and neither is a
   *  founder's edit that breaks one (SPEC §7). */
  | "draft_passed_hard_rules"
  /** needs_attention → generating / in_review: only a page whose draft
   *  never entered review, so §8's bound on automatic regeneration is never
   *  raised and a page that went out is never sent back for review. */
  | "never_entered_review"
  /** needs_attention → generating / in_review: and only when the customer
   *  starts it. */
  | "customer_initiated"
  /** approved/failed → publishing: the publishable rule. */
  | "publishable_and_due"
  /** every edge whose target is `publishing`: BUILD §8 hard rule 4 and
   *  REQ-053 c5 — no claim re-check is outstanding on this draft. On
   *  *every* route into an attempt, because the promise is "no approval,
   *  schedule or retry can put a page carrying a forbidden claim on the
   *  customer's site" and a route that skipped it would be one of those
   *  three. `publishable_and_due` reads the same fact off the draft
   *  (criterion 2's fourth conjunct), but it is not on
   *  `needs_attention → publishing`, so the customer's own restart would
   *  otherwise hand the page over unchecked. */
  | "no_outstanding_claim_recheck"
  /** every edge whose target is `publishing`: ReachKit has not stopped its
   *  own work (REQ-092 c1). Evaluated first on every one of those edges —
   *  ADR-011's precedence, in the machine: ReachKit's own stop outranks
   *  every other cause that is also true, so where a stop and the
   *  customer's own pause are both in force it is the stop that names
   *  itself in the refusal. */
  | "reachkit_not_stopped"
  /** every edge whose target is `publishing`: the site is paid for (SPEC §3), so an unpaid site's page waits in its state. */
  | "site_paid"
  /** every edge whose target is `publishing`. */
  | "publishing_switch_on"
  /** every edge whose target is `publishing`. */
  | "within_ceilings"
  /** every edge whose target is `publishing`. */
  | "destination_working"
  /** unpublished → published: the page's last move is its customer's own take-down, inside `TAKE_DOWN.PUT_BACK_DAYS`. */
  | "put_back_window"
  /** unpublished → published by the system: the page's last move took it down for a move or merge, and the customer
   *  never took it down. */
  | "unpublished_by_move"
  /** unpublished → published by the system: its address holds measured Google impressions above 0. */
  | "address_earning"
  /** unpublished → published by the system: neither this page nor its address was restored before. */
  | "address_not_restored";

/** The key an edge is looked up under, spelled once. */
export function edgeKey(from: State, to: State): string {
  return `${from}→${to}`;
}

/** Is this pair one of the seventeen? Here, in the leaf, so a surface asks without pulling in a database. */
export function isTransition(from: State, to: State): boolean {
  return TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/**
 * The guards each edge carries, keyed `'from→to'`. An absent key means no
 * guard: the move is open the moment it is one of the seventeen.
 *
 * Every edge whose target is `publishing` carries the same six ambient
 * guards — ReachKit's own stop, the outstanding claim re-check, the paid
 * check, the switch, the ceilings and the destination — because "no publish attempt begins"
 * has to be true of every route into an attempt, not of the ordinary one
 * only. Each also carries `draft_passed_hard_rules`, third, beside the claim
 * re-check it is a sibling of: a founder's edit re-runs the battery, and an
 * edit that breaks a rule holds the page on every route.
 *
 * **`no_outstanding_claim_recheck` is second on all three, under the stop
 * and above everything else.** BUILD §8 hard rule 4 is a fact about the
 * page itself — it carries a claim the customer has forbidden — where the
 * switch, the ceilings and the destination are facts about the account's
 * circumstances. Reporting the circumstance first would tell a customer
 * their page is waiting on a ceiling when what holds it is a sentence they
 * asked never to be made. ADR-011 keeps ReachKit's own stop above it: a
 * deployment-wide halt outranks every other cause that is also true.
 *
 * **`reachkit_not_stopped` is first on all three, and the order is the
 * decision.** Guards are evaluated lazily and the first that fails names
 * itself, so the guard listed first is the cause the refusal reports. ADR-011
 * fixes which that must be: "ReachKit's own stop outranks every other cause
 * that is also true." A page held by a stop *and* by a paused switch is held
 * by the stop, here as on every surface. Re-sorting this list is not a
 * cosmetic change — it is REQ-092 c7 answered differently.
 */
export const GUARDS: Readonly<Record<string, readonly GuardId[]>> = Object.freeze({
  [edgeKey("approved", "publishing")]: Object.freeze([
    "reachkit_not_stopped",
    "no_outstanding_claim_recheck",
    "draft_passed_hard_rules",
    "publishable_and_due",
    "site_paid",
    "publishing_switch_on",
    "within_ceilings",
    "destination_working",
  ] as const),
  [edgeKey("failed", "publishing")]: Object.freeze([
    "reachkit_not_stopped",
    "no_outstanding_claim_recheck",
    "draft_passed_hard_rules",
    "publishable_and_due",
    "site_paid",
    "publishing_switch_on",
    "within_ceilings",
    "destination_working",
  ] as const),
  [edgeKey("needs_attention", "publishing")]: Object.freeze([
    "reachkit_not_stopped",
    "no_outstanding_claim_recheck",
    "draft_passed_hard_rules",
    "site_paid",
    "publishing_switch_on",
    "within_ceilings",
    "destination_working",
  ] as const),
  [edgeKey("needs_attention", "generating")]: Object.freeze([
    "never_entered_review",
    "customer_initiated",
  ] as const),
  [edgeKey("needs_attention", "in_review")]: Object.freeze([
    "never_entered_review",
    "draft_passed_hard_rules",
  ] as const),
  [edgeKey("unpublished", "published")]: Object.freeze([
    "customer_initiated",
    "put_back_window",
  ] as const),
});

/** The system's guard set for a system actor with reason `RESTORE_EARNING`: a version back, or an update down so the one before serves. */
export const SYSTEM_GUARDS: Readonly<Record<string, readonly GuardId[]>> = Object.freeze({
  [edgeKey("unpublished", "published")]: Object.freeze(["unpublished_by_move", "address_earning", "address_not_restored"] as const),
  [edgeKey("published", "unpublished")]: Object.freeze(["address_not_restored"] as const),
});

/** The guards a move is held to: the system's restore set where it names this edge, else the edge's one set. */
export function guardsOf(from: State, to: State, by: Actor, reason: string | undefined): readonly GuardId[] {
  const key = edgeKey(from, to);
  const restore = by.kind === "system" && reason === RESTORE_EARNING ? SYSTEM_GUARDS[key] : undefined;
  return restore ?? GUARDS[key] ?? [];
}

/**
 * Whether the founder may edit a draft's text (SPEC §7): while
 * it can still be approved, or while it rests in `needs_attention` without
 * ever having entered review — the page the rules stopped, which a passing
 * save takes into review. A page that went out and came back is read, not
 * edited.
 */
export function isEditableDraft(state: State, enteredReview: boolean): boolean {
  return isTransition(state, "approved") || (state === "needs_attention" && !enteredReview);
}
