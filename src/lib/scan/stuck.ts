// The sweep that finishes a weekly row nobody is left holding: a pass killed after its retries leaves it `running`, and as `failed` its week is
// due again or told as not measured. It holds no clock: `now` comes from the caller and the cadence is the maintenance tick's.
// Other paid rows run on the jobs queue and are not this module's to guess about.
import { TIMING } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { setScanStatus } from "./store";

/** The most rows one tick finishes; the next takes the rest. */
const SWEEP_ROWS = 50;

/** Every weekly scan still `running` past `TIMING.weeklyPassEndsWithinS` from its claim or retake, oldest first. */
export async function scansLeftRunning(now: Date): Promise<readonly string[]> {
  const before = new Date(now.getTime() - TIMING.weeklyPassEndsWithinS * 1000).toISOString();
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("id")
    .eq("tier", "weekly")
    .eq("status", "running")
    .lt("created_at", before)
    .order("created_at", { ascending: true })
    .limit(SWEEP_ROWS);
  if (error) throw new Error(`scansLeftRunning: could not read the running rows: ${error.message}`);
  return (data ?? []).map((row) => row.id);
}

/** Finishes one such row as `failed` with a `finished_at`. The `running` guard keeps it safe against a pass finishing underneath. The spend stays ledgered in `fetches`. */
export async function finishScanLeftRunning(scanId: string): Promise<{ finished: boolean }> {
  const finished = await setScanStatus(scanId, "running", "failed", { stopped_reason: "failed", finished_at: new Date().toISOString() });
  console.log(JSON.stringify({ event: "scan_left_running_finished", scanId, finished }));
  return { finished };
}
