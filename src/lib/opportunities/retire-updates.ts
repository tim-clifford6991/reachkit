// SPEC §7 *A live page changes three ways only*: an update planned or written under an earlier rule never reaches its
// live page. Each tick ends its open row and its draft; a second run finds nothing left to end. 0¢.
import { publishDb } from "@/lib/publish/db";
import { transition } from "@/lib/publish/machine";
import type { Actor } from "@/lib/publish/types";
import { opportunityStore } from "./store";
import type { RefreshCause } from "./types";

type Row = { id: string; type: string; shortfall: { kind?: unknown; cause?: unknown; link?: { replaces?: unknown } | null } | null };

const TICK: Actor = { kind: "system", job: "publish/execute" };
const COLUMNS = "id, type, shortfall:evidence->shortfall";
const KEPT: readonly unknown[] = ["link", "edited"] satisfies RefreshCause[];

/** Every update but a link to a newer page and the customer's own edit. Pure. */
export function isRetired({ type, shortfall }: Pick<Row, "type" | "shortfall">): boolean {
  return type !== "refresh_page" || shortfall?.kind !== "due" || !KEPT.includes(shortfall.cause) || shortfall.link?.replaces != null;
}

export async function retireUpdates(now: Date): Promise<{ retired: number }> {
  const [rows, drafts] = await Promise.all([
    publishDb().from<Row>("opportunities").select(COLUMNS).eq("family", "improve").in("status", ["open", "queued"]),
    publishDb()
      .from<{ id: string; state: string; correction?: unknown; factRewrite?: unknown; opportunities: Row | null }>("drafts")
      .select(`id, state, correction:meta->correction, factRewrite:meta->factRewrite, opportunities!inner(${COLUMNS})`)
      .eq("opportunities.family", "improve")
      .in("state", ["planned", "in_review", "needs_attention", "failed"]),
  ]);
  if (rows.error !== null || drafts.error !== null) throw new Error(`retire updates: ${(rows.error ?? drafts.error)!.message}`);
  const open = (rows.data ?? []).filter(isRetired);
  // The row first: skipping a draft whose row is still open marks the live page as stopped by the customer.
  for (const row of open) await opportunityStore().markDismissed(row.id);
  let retired = open.length;
  for (const draft of drafts.data ?? []) {
    // A fact's correction may sit on an update's row, and is not one.
    if (draft.opportunities === null || !isRetired(draft.opportunities) || draft.correction != null || draft.factRewrite != null) continue;
    if (draft.state === "failed") await transition(draft.id, "needs_attention", TICK, { at: now, reason: "retries_exhausted" });
    if ((await transition(draft.id, "skipped", TICK, { at: now, reason: "retired" })).ok) retired += 1;
  }
  if (retired > 0) console.log(JSON.stringify({ event: "updates_retired", retired }));
  return { retired };
}
