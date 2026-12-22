// A test site's week measured again on a fresh weekly budget, so the owner can evaluate a pass as often as needed. Temporary.
// The re-run measures on a row of its own, so its `WEEK` budget starts at 0¢, and takes the week only once it finishes.
import { CAPS } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { recordOpsEvent } from "@/lib/ops/events";
import type { WeeklyOutcome } from "./run";

/** Whether the site's row is marked a test site; only the service role sets it. */
export async function isTestSite(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("is_test").eq("id", siteId);
  if (error !== null) throw new Error(`weekly rerun: could not read the site: ${error.message}`);
  return data[0]?.is_test === true;
}

/** The most one box-triggered run may spend: a test site's first pass and its one measuring again, a week's re-run, and a test write. */
export const RUN_MAX_C = Object.freeze({ first: 2 * CAPS.DEEP_C, week: CAPS.WEEK_C, write: CAPS.DRAFT_C } as const);

/** Whether a run spending up to `runC` would take the test sites' shared day past `CAPS.TEST_DAY_C`, or leave the product's
 *  day without one full page (`CAPS.DRAFT_C`); a day that cannot be read has none. Checked only at the start, so the run's
 *  whole budget is counted then, and a scheduled morning page always finds a page's room however far a started run goes. */
export async function dayRefused(siteId: string, now: Date, runC: number): Promise<boolean> {
  const daily = await import("@/lib/costs/daily");
  const tests = await dbAdmin().from("sites").select("id").eq("is_test", true);
  if (tests.error !== null) return true;
  const ids = [...new Set([siteId, ...tests.data.map((row) => row.id)])];
  const [sites, day, ceiling] = await Promise.all([Promise.all(ids.map((id) => daily.readSiteDaySpendCents(id, now))), daily.readDaySpendCents(now), daily.readDayCeilingCents(now)]);
  if (sites.includes(null) || day === null) return true;
  return sites.reduce<number>((sum, cents) => sum + (cents ?? 0), 0) + runC > CAPS.TEST_DAY_C || day + runC + CAPS.DRAFT_C > ceiling;
}

/** One ops row per re-run, coded by its week since a code holds 40 characters, its key in the read: what came of it and every cent its row's ledger carries. */
export async function recordRerun(a: { siteId: string; weekStart: string; key: string; outcome: WeeklyOutcome }): Promise<null> {
  const scanId = a.outcome.ran ? a.outcome.scanId : null;
  let cents = 0;
  if (scanId !== null) {
    const { data, error } = await dbAdmin().from("fetches").select("cost_cents").eq("scan_id", scanId);
    if (error !== null) throw new Error(`weekly rerun: could not read the ledger: ${error.message}`);
    cents = (data ?? []).reduce((sum, row) => sum + Number(row.cost_cents), 0);
  }
  const read = !a.outcome.ran ? a.outcome.because : a.outcome.status === "failed" ? (a.outcome.because ?? "failed") : a.outcome.status;
  const hot = await import("@/lib/hot/offer"), outcome = read === "done" && (await hot.topicUnstored(a.siteId, scanId)) ? hot.HOT_FAILED : read;
  await recordOpsEvent("weekly_rerun", JSON.stringify({ key: a.key, weekStart: a.weekStart, scanId, cents, outcome }), a.weekStart, a.siteId);
  return null;
}
