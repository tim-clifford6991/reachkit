// Destination health, refreshed on a clock: `destination_working` reads `health = 'ok'`, and no screen re-checks, so the
// date a customer reads is this tick's. `account/maintenance` asks this every tick and hands each id to `checkHealth`.
import { DESTINATION_HOSTNAME_RECHECK_H } from "@/lib/config/constants";
import { publishDb } from "../../db";

const HOUR_MS = 3_600_000;

/** Live destinations last checked `DESTINATION_HOSTNAME_RECHECK_H` ago, waiting or live, oldest first, so a host that
 *  stops answering is found within the hour. A read that fails throws: the tick records a fault rather than a quiet
 *  "nothing due". */
export async function destinationsDueHealth(now: Date): Promise<string[]> {
  const { data, error } = await publishDb()
    .from<{ id: string }>("destinations")
    .select("id")
    .is("deleted_at", null)
    .eq("kind", "hosted")
    .lte("last_checked_at", new Date(now.getTime() - DESTINATION_HOSTNAME_RECHECK_H * HOUR_MS).toISOString())
    .order("last_checked_at", { ascending: true });
  if (error !== null) throw new Error(`destinationsDueHealth: ${error.message}`);
  return (data ?? []).map((row) => row.id);
}
