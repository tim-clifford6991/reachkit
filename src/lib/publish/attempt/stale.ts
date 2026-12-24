// BUILD §9 — an attempt that died between its claim and its outcome. Nothing else moves a page out of `publishing`:
// retries start from a `failed` row (`./due.ts`) and the windows from `in_review` or `approved` (`./window.ts`).
// A page claimed longer ago than any attempt can run is settled as its row says: delivered is published, anything
// else fails as a `timeout` into the retry policy. A claim that died before its row gets that row first, since the
// retries read it. The page's own moves are optimistic, so an attempt that finished meanwhile wins.
import { PUBLISH_CLAIM_STALE_MIN } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { invalidateHosted } from "../destinations/hosted/cache";
import { transition } from "../machine";
import type { Actor, DestinationKind, TransitionRecord } from "../types";
import { firstPublication } from "./claim";
import { scheduleRetry } from "./retry";

const BY: Actor = { kind: "system", job: "publish/retry" };

interface StaleDraft {
  id: string;
  site_id: string;
  opportunity_id: string | null;
  transitions: unknown;
}

interface Row {
  id: string;
  draft_id: string;
  destination: DestinationKind;
  delivery_state: string;
  attempt_no: number;
}

/** Settles every page left in `publishing` by a dead attempt; the count is how many were settled. */
export async function settleStaleClaims(now: Date): Promise<number> {
  const drafts = await dbAdmin()
    .from("drafts")
    .select("id, site_id, opportunity_id, transitions")
    .eq("state", "publishing");
  if (drafts.error !== null) throw new Error(`publish/stale: could not read the publishing pages: ${drafts.error.message}`);

  const cutoff = now.getTime() - PUBLISH_CLAIM_STALE_MIN * 60_000;
  const stale = (drafts.data ?? []).flatMap((draft) => {
    const at = claimedAt(draft.transitions);
    return at !== null && at.getTime() <= cutoff ? [{ draft, at }] : [];
  });
  if (stale.length === 0) return 0;

  const rows = await dbAdmin()
    .from("publications")
    .select("id, draft_id, destination, delivery_state, attempt_no")
    .in("draft_id", stale.map(({ draft }) => draft.id));
  if (rows.error !== null) throw new Error(`publish/stale: could not read the publications: ${rows.error.message}`);

  let settled = 0;
  for (const { draft, at } of stale) {
    const row = ((rows.data ?? []) as Row[]).find((r) => r.draft_id === draft.id) ?? (await rowFor(draft, at));
    // No row yet, as a destination that is not working is a hold: the page waits for the next tick.
    if (row !== null && (await settle(draft, row, now))) settled += 1;
  }
  console.log(JSON.stringify({ event: "publish_stale_claims", stale: stale.length, settled }));
  return settled;
}

/** The moment of the page's last move into `publishing`, which is when its claim was taken. */
function claimedAt(transitions: unknown): Date | null {
  if (!Array.isArray(transitions)) return null;
  const move = [...(transitions as Partial<TransitionRecord>[])].reverse().find((t) => t?.to === "publishing");
  const at = typeof move?.at === "string" ? new Date(move.at) : null;
  return at === null || Number.isNaN(at.getTime()) ? null : at;
}

/** The row the dead claim did not write, for the site's destination; `null` where none is read or the write is refused. */
async function rowFor(draft: StaleDraft, at: Date): Promise<Row | null> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("kind")
    .eq("site_id", draft.site_id)
    .is("deleted_at", null)
    .limit(1);
  const kind = error === null ? (data?.[0]?.kind as DestinationKind | undefined) : undefined;
  if (kind === undefined) return null;
  const written = await firstPublication(draft, kind, at);
  return written === null ? null : { id: written.id, draft_id: draft.id, destination: kind, delivery_state: "claimed", attempt_no: 1 };
}

async function settle(draft: StaleDraft, row: Row, now: Date): Promise<boolean> {
  if (row.delivery_state === "delivered") {
    const moved = await transition(draft.id, "published", BY, { at: now, reason: "already_delivered" });
    if (moved.ok && row.destination === "hosted") invalidateHosted({ siteId: draft.site_id });
    return moved.ok;
  }
  const failed = await dbAdmin().from("publications").update({ delivery_state: "failed" }).eq("id", row.id).neq("delivery_state", "delivered").select("id");
  // The retries read the row, so a page whose row was not written waits for the next tick.
  if (failed.error !== null || (failed.data ?? []).length === 0) return false;
  const moved = await transition(draft.id, "failed", BY, { at: now, reason: "timeout" });
  if (!moved.ok) return false;
  await scheduleRetry({ draftId: draft.id, siteId: draft.site_id, reason: "timeout", attemptNo: row.attempt_no, by: BY, at: now });
  return true;
}
