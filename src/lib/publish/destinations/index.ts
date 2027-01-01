// BUILD §9 — the destination as a surface may see it. `DestinationView` is all a surface may see, read alike by
// Settings, Overview and the calendar; nothing on it can hold a vendor string.
import type { DestinationKind, DestinationView } from "../types";
import { dbAdmin } from "@/lib/db";
import { storedHealthView } from "./health";
import { addressWaiting, liveDestinations } from "./store";

export { destinationView } from "./view";
export type { DestinationFacts } from "./view";
export { checkHealth, sendBreakageMail } from "./health";
export type { DestinationRecord } from "./store";

/** `destination_working`: a live destination with `health = 'ok'`, the whole test. There is no fallback destination,
 *  ever: a page goes where the customer chose or nowhere. */
export async function destinationWorking(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("id, health")
    .eq("site_id", siteId)
    .eq("health", "ok")
    .is("deleted_at", null)
    .limit(1);
  if (error !== null || data === null) return false;
  return data.length > 0;
}

/** Whether the site's address still waits to be connected, so no page can publish. No destination or a failed read is `false`. */
export async function destinationWaitingToConnect(siteId: string): Promise<boolean> {
  return (await liveDestinations(siteId)).some(addressWaiting);
}

/** What the site publishes to and whether it works, from the stored row, never
 *  re-checked. `null` with no live destination. */
export async function destinationStanding(
  siteId: string
): Promise<{ kind: DestinationKind; healthy: boolean } | null> {
  const [row] = await liveDestinations(siteId);
  if (row === undefined) return null;
  return { kind: row.kind, healthy: row.health === "ok" };
}

/** Every live destination as a surface sees it, from its stored check: a screen never waits on a vendor. */
export async function listDestinations(siteId: string): Promise<DestinationView[]> {
  return Promise.all((await liveDestinations(siteId)).map(storedHealthView));
}
