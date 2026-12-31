// BUILD §9 — the claim: the one place a publish attempt is taken, and the conflict clause that
// refuses only a delivered row. "The `publications` row (written before the destination call) plus
// the destination-side marker are the at-most-once guarantee; neither may be tidied away." In
// order:
//   1. `transition()` to `publishing` evaluates every guard here, at the moment of the attempt, in one place, so a
//      switch recorded before this call refuses it (§9's "instant"); a refusal becomes the word naming the guard.
//   2. the `publications` row, written before the adapter is called, never after: it is what a crashed attempt leaves.
//   3. nothing else: the adapter is `publish()`'s, after this commits.
// PostgREST cannot express `insert … on conflict … where delivery_state <> 'delivered'` in one transaction, so two
// mechanisms Postgres enforces atomically carry it:
//   - at-most-once is `idx_publications_one_per_draft_destination`: of two racing inserts one wins, the loser re-reads;
//   - "refuses only a delivered row" rides the update itself (`.neq('delivery_state',
//     'delivered')`), so a delivery landing between read and write still wins. Two tidy-looking
//     edits break the state machine: `do nothing` on conflict, which refuses §9's three retries;
//     and adding `live_url` to the update's `set` list, which would lose a delivered address on a
//     retry.
import { dbAdmin, type Json } from "@/lib/db";
import type { GuardDeps } from "../machine";
import { transition } from "../machine";
import type { Actor, DestinationKind } from "../types";
import { ceilingRoom } from "../ceilings";

/** Why an attempt did not begin. Every member is a hold: the page keeps its state, never skipped or moved. */
export type HeldBy =
  /** BUILD §8 hard rule 4 — a forbidden claim, or a check against a list since changed; it clears
   * when a re-check passes against the list in force. */
  | "claim_recheck"
  | "switch_off"
  /** The site is not paid for (SPEC §3); it publishes on the next tick after payment. */
  | "unpaid"
  | "ceiling_day"
  /** The ceilings could not be counted: held, never counted as none published. */
  | "ceiling_unreadable"
  | "destination_not_working"
  | "not_publishable"
  /** Whether a live page already answers its question is not read yet: the hourly draft tick asks. */
  | "live_unread"
  | "hard_rules_not_passed";

export type ClaimResult =
  | {
      ok: true;
      publicationId: string;
      siteId: string;
      alreadyPublished: boolean;
      attemptNo: number;
    }
  | {
      ok: false;
      reason: "held";
      heldBy: HeldBy;
      /** On `claim_recheck` only, where the last check named an entry: the customer's own words, rendered through
       *  `draft.claim.matched`. Absent for a stale list hash, so no claim is attributed to them. */
      matchedEntry?: string;
    }
  | { ok: false; reason: "taken" };

export interface ClaimArgs {
  draftId: string;
  destination: DestinationKind;
  by: Actor;
  at?: Date;
  deps?: GuardDeps;
}

interface PublicationRow {
  id: string;
  draft_id: string;
  destination: string;
  delivery_state: string;
  attempt_no: number;
  site_id: string;
}

interface DraftRow {
  id: string;
  site_id: string;
  state: string;
  opportunity_id: string | null;
}

const TAKEN: readonly string[] = ["publishing", "published"];

export async function claim(a: ClaimArgs): Promise<ClaimResult> {
  const at = a.at ?? new Date();

  const draft = await loadDraft(a.draftId);
  if (draft === null) return { ok: false, reason: "held", heldBy: "not_publishable" };

  // 1. The move: every guard on the edge, evaluated by the one thing that owns them.
  const moved = await transition(a.draftId, "publishing", a.by, {
    at,
    ...(a.deps === undefined ? {} : { deps: a.deps }),
    reason: "publish/execute",
  });
  if (!moved.ok) {
    // A refused edge or a lost lock re-reads the page: one already publishing or published is another attempt's, not a hold.
    if (moved.refused === "not_a_transition" && TAKEN.includes((await loadDraft(a.draftId))?.state ?? "")) return { ok: false, reason: "taken" };
    return {
      ok: false,
      reason: "held",
      heldBy: await heldWord(moved.failedGuard, draft.site_id, at),
      // From the refusal itself: a second read could name a different entry than the one that held the page.
      ...(moved.matchedEntry === undefined ? {} : { matchedEntry: moved.matchedEntry }),
    };
  }

  // 2. The row, before any destination call.
  const existing = await readPublication(a.draftId, a.destination);

  if (existing === null) {
    const inserted = await firstPublication(draft, a.destination, at);
    if (inserted !== null) {
      return {
        ok: true,
        publicationId: inserted.id,
        siteId: draft.site_id,
        alreadyPublished: false,
        attemptNo: 1,
      };
    }
    // Lost the unique index to a concurrent claim: re-read the winner's row and continue as a retry.
  }

  const row = existing ?? (await readPublication(a.draftId, a.destination));
  if (row === null) {
    // Something other than a race refused the write, so nothing is claimed.
    return { ok: false, reason: "held", heldBy: "destination_not_working" };
  }

  if (row.delivery_state === "delivered") {
    return {
      ok: true,
      publicationId: row.id,
      siteId: draft.site_id,
      alreadyPublished: true,
      attemptNo: row.attempt_no,
    };
  }

  // The conflict clause on the write: only an undelivered row is re-claimed; `live_url` is in no `set` list.
  const attemptNo = row.attempt_no + 1;
  const { error } = await dbAdmin()
    .from("publications")
    .update({
      delivery_state: "claimed",
      attempt_no: attemptNo,
      claimed_at: at.toISOString(),
    })
    .eq("id", row.id)
    .neq("delivery_state", "delivered");

  if (error !== null) {
    return { ok: false, reason: "held", heldBy: "destination_not_working" };
  }

  return {
    ok: true,
    publicationId: row.id,
    siteId: draft.site_id,
    alreadyPublished: false,
    attemptNo,
  };
}

/** The refusing guard as a word a surface can act on. */
export async function heldWord(
  failedGuard: string | undefined,
  siteId: string,
  at: Date
): Promise<HeldBy> {
  switch (failedGuard) {
    case "no_outstanding_claim_recheck":
      return "claim_recheck";
    case "site_paid":
      return "unpaid";
    case "publishing_switch_on":
      return "switch_off";
    case "destination_working":
      return "destination_not_working";
    case "draft_passed_hard_rules":
      return "hard_rules_not_passed";
    case "within_ceilings": {
      const room = await ceilingRoom(siteId, at);
      return !room.room && room.blockedBy === "unreadable" ? "ceiling_unreadable" : "ceiling_day";
    }
    default:
      return "not_publishable";
  }
}

async function loadDraft(draftId: string): Promise<DraftRow | null> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, site_id, state, opportunity_id")
    .eq("id", draftId)
    .single();
  if (error !== null || data === null) return null;
  return data;
}

async function readPublication(
  draftId: string,
  destination: DestinationKind
): Promise<PublicationRow | null> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("id, draft_id, destination, delivery_state, attempt_no, site_id")
    .eq("draft_id", draftId)
    .eq("destination", destination)
    .limit(1);
  if (error !== null || data === null) return null;
  const [row] = data;
  return row ?? null;
}

/** The acceptance test the page is judged by, recorded at claim (SPEC §6) so the weekly verdict never reads the
 *  opportunity back: its own test, else "top 20 for" its search, `null` with neither. */
async function acceptanceAtPublish(opportunityId: string | null): Promise<unknown> {
  if (opportunityId === null) return null;
  const { data, error } = await dbAdmin()
    .from("opportunities")
    .select("acceptance, target_query")
    .eq("id", opportunityId)
    .limit(1);
  const row = error === null ? data?.[0] : undefined;
  if (row === undefined) return null;
  const query = row.target_query?.trim() ?? "";
  return row.acceptance ?? (query === "" ? null : { form: "top20", query });
}

/** The row an attempt is first claimed by; `null` where the write was refused, a lost race included. */
export async function firstPublication(draft: { id: string; site_id: string; opportunity_id: string | null }, destination: DestinationKind, at: Date): Promise<{ id: string } | null> {
  return insertPublication({ draftId: draft.id, siteId: draft.site_id, destination, claimedAt: at, acceptance: await acceptanceAtPublish(draft.opportunity_id) });
}

async function insertPublication(a: {
  draftId: string;
  siteId: string;
  destination: DestinationKind;
  claimedAt: Date;
  acceptance: unknown;
}): Promise<{ id: string } | null> {
  const { data, error } = await dbAdmin()
    .from("publications")
    .insert({
      draft_id: a.draftId,
      site_id: a.siteId,
      destination: a.destination,
      acceptance: a.acceptance as Json,
      delivery_state: "claimed",
      attempt_no: 1,
      claimed_at: a.claimedAt.toISOString(),
    })
    .select("id");
  if (error !== null) return null;
  const [row] = data ?? [];
  return row ?? null;
}
