// BUILD §9 — the destination registry: the read model a surface may see.
// `DestinationView` is all a surface may see, read alike by Settings, Overview and the calendar; nothing on it can hold
// a vendor string. `adapterFor` is re-exported from `registry.ts` (ADR-092).
import type { DestinationKind, DestinationView } from "../types";
import { publishDb } from "../db";
import { storedHealthView } from "./health";
import { liveDestinations } from "./store";

export { adapterFor } from "./registry";
export { destinationView } from "./view";
export type { DestinationFacts } from "./view";
export { checkHealth, breakageMailDue, sendBreakageMail } from "./health";
export type { DestinationRecord } from "./store";

/** What a delivery reads of a destination. */
export interface DestinationRow {
  id: string;
  kind: DestinationKind;
  health: "ok" | "expired" | "error";
}

/** The site's live destination of a kind, read fresh inside the claim, since a stale health reading is how a page goes
 *  to a destination that already stopped working. A released one is not live. */
export async function destinationOf(
  siteId: string,
  kind: DestinationKind
): Promise<DestinationRow | null> {
  const { data, error } = await publishDb()
    .from<DestinationRow>("destinations")
    .select("id, kind, health")
    .eq("site_id", siteId)
    .eq("kind", kind)
    .is("deleted_at", null)
    .limit(1);
  if (error !== null || data === null) return null;
  const [row] = data;
  return row ?? null;
}

/** `destination_working`: a live destination with `health = 'ok'`, the whole test. There is no fallback destination,
 *  ever: a page goes where the customer chose or nowhere. */
export async function destinationWorking(siteId: string): Promise<boolean> {
  const { data, error } = await publishDb()
    .from<{ id: string }>("destinations")
    .select("id, health")
    .eq("site_id", siteId)
    .eq("health", "ok")
    .is("deleted_at", null)
    .limit(1);
  if (error !== null || data === null) return false;
  return data.length > 0;
}

/** Whether the hosted address still waits for its DNS record, so no page can publish. A failed read is `false`. */
export async function destinationWaitingToConnect(siteId: string): Promise<boolean> {
  // Imported on use so this module never pulls the domain-list seam onto a path that does not ask.
  const { hostedHostFor } = await import("./hosted/hostname");
  const host = await hostedHostFor(siteId).catch(() => null);
  return host !== null && host.state !== "live";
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
