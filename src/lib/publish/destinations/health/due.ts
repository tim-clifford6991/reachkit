// Destination health, refreshed on a clock: `destination_working` reads `health = 'ok'`, and no screen re-checks, so the
// date a customer reads is this tick's. `account/maintenance` asks this every tick and hands each id to `checkHealth`.
// Hosted is read every `DESTINATION_HOSTNAME_RECHECK_H`, waiting or live, so a host that stops answering is found within
// the hour; every other is kept inside `DESTINATION_HEALTH_MAX_AGE_H`, as the customer's own site is read with their credential.
import {
  DESTINATION_HEALTH_MAX_AGE_H,
  DESTINATION_HOSTNAME_RECHECK_H,
} from "@/lib/config/constants";
import { publishDb } from "../../db";

const HOUR_MS = 3_600_000;

/** Live destinations whose last check is older than their window, oldest
 *  first. A read that fails throws: the tick records a fault rather than a
 *  quiet "nothing due". */
export async function destinationsDueHealth(now: Date): Promise<string[]> {
  const before = (hours: number) => new Date(now.getTime() - hours * HOUR_MS).toISOString();
  const [hosted, aged] = await Promise.all([
    due({ hosted: true, checkedBefore: before(DESTINATION_HOSTNAME_RECHECK_H) }),
    due({ hosted: false, checkedBefore: before(DESTINATION_HEALTH_MAX_AGE_H) }),
  ]);
  return [...new Set([...hosted, ...aged])];
}

async function due(a: { hosted: boolean; checkedBefore: string }): Promise<string[]> {
  const base = publishDb().from<{ id: string }>("destinations").select("id").is("deleted_at", null);
  const { data, error } = await (a.hosted ? base.eq("kind", "hosted") : base)
    .lte("last_checked_at", a.checkedBefore)
    .order("last_checked_at", { ascending: true });
  if (error !== null) throw new Error(`destinationsDueHealth: ${error.message}`);
  return (data ?? []).map((row) => row.id);
}
