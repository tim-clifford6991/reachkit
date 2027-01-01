// BUILD §9 — the publishing switch: instant stop, and the held set. "Pause is one click
// and instant": the switch is read inside the claim, just before the write, never cached. A held
// page is the absence of an edge, not an eleventh state: no `held` column, no transition, never
// skipped or brought to rest as needing the customer. A ReachKit stop is a second reason, not a
// second mechanism: the kill switch feeds the `reachkit_not_stopped` guard, and the held set is
// blind to which reason holds a page. On resume the pages go out by their dates (`attempt/window.ts`).
import { dbAdmin } from "@/lib/db";
import type { State } from "../types";

/** The states a page can be publishable in and not yet out; §9's four held kinds land in exactly these. */
export const HELD_STATES: readonly State[] = Object.freeze([
  "in_review",
  "approved",
  "failed",
] as const);

/** Reads `sites.publishing_enabled`; an unreadable row is `false`, never a default that lets an attempt begin. */
export async function isPublishingOn(siteId: string): Promise<boolean> {
  return (await publishingSwitch(siteId)) === true;
}

/** The switch as stored, or `null` where it could not be read, so no screen says the customer paused it. */
export async function publishingSwitch(siteId: string): Promise<boolean | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("publishing_enabled")
    .eq("id", siteId)
    .single();
  return error !== null || data === null ? null : data.publishing_enabled === true;
}

/** Records the switch and returns when; every attempt reads the column, so no page moves. §9's promise is stated
 *  against the returned moment. */
export async function setPublishing(
  siteId: string,
  on: boolean
): Promise<{ recordedAt: Date }> {
  const recordedAt = new Date();
  const { error } = await dbAdmin()
    .from("sites")
    .update({ publishing_enabled: on })
    .eq("id", siteId);
  if (error !== null) {
    throw new Error(`src/lib/publish/switch: could not record the switch: ${error.message}`);
  }
  return { recordedAt };
}

export interface HeldPages {
  count: number;
  draftIds: string[];
}

/** The pages a resume would drain: in `HELD_STATES` with `publishable_since` set, derived in one
 * query, never stored, oldest first. Cause-agnostic, so the switch and a ReachKit stop hold one set. */
export async function heldPages(siteId: string): Promise<HeldPages> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id")
    .eq("site_id", siteId)
    .in("state", [...HELD_STATES])
    .not("publishable_since", "is", null)
    .order("publishable_since", { ascending: true })
    .order("id", { ascending: true });
  // Unread is not "none held".
  if (error !== null) throw new Error(`src/lib/publish/switch: could not read the held pages: ${error.message}`);
  return { count: data.length, draftIds: data.map((row) => row.id) };
}
