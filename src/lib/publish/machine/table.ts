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
 * The seventeen edges, transcribed — not derived, not sorted, not generated. Seven come from §9's prose, not its diagram:
 *  - `planned → skipped`: the customer stops a page before anything is generated for it;
 *  - `generating → needs_attention`: §8 rule 4, a second failure rests the page;
 *  - `needs_attention → publishing`: an expired credential is a state, and the held queue resumes into its publish;
 *  - `needs_attention → generating`: the customer's own restart, outside §8's bound on automatic regeneration;
 *  - `needs_attention → skipped`: no page is left in a state it has no way out of;
 *  - `needs_attention → in_review`: a stopped page that now passes every hard rule (SPEC §7 A stopped page re-checked at 0¢);
 *  - `unpublished → published`: the customer's put-back of their own take-down (`put_back_window`), or the system's one
 *    restore of a moved version whose address still earns (`RESTORE_EARNING`, `SYSTEM_GUARDS`).
 * Nothing leaves `skipped` and nothing enters `planned`, so a page the customer stopped never reaches a destination.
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
  /** every edge whose target is `publishing`: no claim re-check is outstanding (BUILD §8 hard rule 4), on every route,
   *  since `needs_attention → publishing` carries no `publishable_and_due` and the customer's restart would skip it. */
  | "no_outstanding_claim_recheck"
  /** every edge whose target is `publishing`: ReachKit has not stopped its own work, first so the stop names itself (ADR-011). */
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
  | "address_not_restored"
  /** A system update, 301, rollback or withdraw of a live page: the customer's hold on it allows the move (SPEC §6, §7). */
  | "page_not_customers";

/** The key an edge is looked up under, spelled once. */
export function edgeKey(from: State, to: State): string {
  return `${from}→${to}`;
}

/** Is this pair one of the seventeen? Here, in the leaf, so a surface asks without pulling in a database. */
export function isTransition(from: State, to: State): boolean {
  return TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/**
 * The guards each edge carries, keyed `'from→to'`; an absent key means the move is open. Every route into an attempt
 * carries the same ambient guards, since "no publish attempt begins" holds on every route, and the order is the decision,
 * as the first failure names itself: ReachKit's own stop first (ADR-011), then the claim re-check, a fact about the page
 * the customer forbade, above the account's circumstances, then the hard rules a founder's edit re-runs.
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

/** The system's edges that change a live page; the customer's own moves never cross their hold. */
const CHANGES_LIVE_PAGE: readonly string[] = (["approved", "failed", "needs_attention"] as const).map((from) => edgeKey(from, "publishing")).concat(edgeKey("published", "unpublished"));

/** The guards a move is held to: the system's restore set where it names this edge, else the edge's one set, and the
 *  customer's hold last on a system move that changes a live page. */
export function guardsOf(from: State, to: State, by: Actor, reason: string | undefined): readonly GuardId[] {
  const key = edgeKey(from, to);
  const restore = by.kind === "system" && reason === RESTORE_EARNING ? SYSTEM_GUARDS[key] : undefined;
  const set = restore ?? GUARDS[key] ?? [];
  return by.kind === "system" && CHANGES_LIVE_PAGE.includes(key) ? [...set, "page_not_customers"] : set;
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
