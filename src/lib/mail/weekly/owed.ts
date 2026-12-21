// SPEC §8 *The Monday mail*: its one sender, on the weekly job's hourly tick, apart from the pass that measures, so a pass that
// dies after its week was measured still ends in a mail. One `ops_events` row per weekly scan holds where its mail stands:
// `owed` once its pass has ended (`asked` where the owner's re-run asked for the mail), then the reason it was not sent.
import { dbAdmin } from "@/lib/db";
import { opsEventRead, replaceOpsEvent } from "@/lib/ops/events";
import { sitesWithAZone } from "@/lib/scan/weekly/store";
import { mailedInWeek, weekHasBegun, weekStartFor } from "@/lib/scan/weekly/week";
import { sendWeeklyDigest, type WeeklyDigestOutcome } from "./index";

const KIND = "monday_mail";

/** Why a week's mail has not gone out. Only the first two end it; any other is tried again each hour of the week. */
type Unsent = Exclude<Extract<WeeklyDigestOutcome, { sent: false }>["reason"], "already-sent">;
const FINAL: ReadonlySet<string> = new Set<Unsent>(["switched-off", "no-account"]);

/** Longer than any pass takes from its stored report to its end, so a week whose pass left no row is known to be dead. */
const PASS_ENDS_WITHIN_MS = 3 * 3_600_000;

/** One week whose mail is due, as plain data for a job's event. */
export type OwedMail = { readonly siteId: string; readonly scanId: string; readonly weekStart: string; readonly zone: string };

/** The pass on this scan has ended, however it ended: its week is planned as far as it will be, and may be told. */
export async function mailOwed(a: { siteId: string; scanId: string; asked: boolean }): Promise<null> {
  await replaceOpsEvent(KIND, a.siteId, a.scanId, a.asked ? "asked" : "owed");
  return null;
}

/** Where each scan's mail stands; the newest row wins. */
async function standings(scanIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const { data, error } = await dbAdmin().from("ops_events").select("code, read").eq("kind", KIND).in("code", [...scanIds]).order("id", { ascending: true });
  if (error !== null) throw new Error(`monday mail: could not read where the mails stand: ${error.message}`);
  return new Map(data.map((row) => [row.code, row.read]));
}

/** Every site's current week that has a finished pass and no mail of its own. A failed one is handed on once, to store that it was not measured. */
export async function owedMails(now: Date): Promise<OwedMail[]> {
  const sites = new Map((await sitesWithAZone()).filter(({ zone }) => weekHasBegun({ at: now, zone })).map(({ siteId, zone }) => [siteId, { zone, weekStart: weekStartFor({ at: now, zone }) }]));
  if (sites.size === 0) return [];
  const { data, error } = await dbAdmin().from("scans").select("id, site_id, week_start, status, digest_sent_at, finished_at")
    .eq("tier", "weekly").in("week_start", [...new Set([...sites.values()].map((site) => site.weekStart))]).in("status", ["done", "degraded", "failed"]);
  if (error !== null) throw new Error(`monday mail: could not read the week's passes: ${error.message}`);
  const unmailed = data.flatMap((row) => {
    const site = sites.get(row.site_id ?? "");
    return site === undefined || site.weekStart !== row.week_start || mailedInWeek(row.digest_sent_at, site) ? [] : [{ row, owed: { siteId: row.site_id!, scanId: row.id, ...site } }];
  });
  if (unmailed.length === 0) return [];
  const stands = await standings(unmailed.map(({ row }) => row.id));
  return unmailed.filter(({ row }) => {
    const stand = stands.get(row.id);
    if (row.status === "failed") return stand !== "not-measured";
    // No row, or one from before a retake: the pass may still be planning the week the mail tells.
    if (stand === undefined || stand === "not-measured") return now.getTime() - Date.parse(row.finished_at ?? "1970-01-01") >= PASS_ENDS_WITHIN_MS;
    return !FINAL.has(stand);
  }).map(({ owed }) => owed);
}

/** Sends one owed mail, or stores why it was not sent; `null` once it is sent. */
export async function sendOwedMail(a: OwedMail & { readonly now: Date }): Promise<Unsent | null> {
  const stand = await opsEventRead(KIND, a.siteId, a.scanId);
  const told = await sendWeeklyDigest({ ...a, asked: stand === "asked" });
  const unsent = told.sent || told.reason === "already-sent" ? null : told.reason;
  // An asked mail keeps its row until it goes or can never go, since the ask is what lets an unpaid test site have it.
  if (unsent !== null && unsent !== stand && (stand !== "asked" || FINAL.has(unsent))) await replaceOpsEvent(KIND, a.siteId, a.scanId, unsent);
  return unsent;
}

/** The measured weeks among `rows` whose Monday mail has not gone out, each with its stored reason, for the owner's digest. */
export async function unmailedWeeks(weekStart: string, rows: readonly { id: string; site_id: string | null; digest_sent_at: string | null }[]): Promise<{ domain: string; reason: string }[]> {
  const sites = new Map((await sitesWithAZone()).map((site) => [site.siteId, site]));
  const unmailed = rows.flatMap((row) => {
    const site = sites.get(row.site_id ?? "");
    return site === undefined || mailedInWeek(row.digest_sent_at, { weekStart, zone: site.zone }) ? [] : [{ scanId: row.id, domain: site.domain }];
  });
  if (unmailed.length === 0) return [];
  const stands = await standings(unmailed.map((row) => row.scanId));
  const reasonOf = (stand: string | undefined) => (stand === undefined || ["owed", "asked", "not-measured"].includes(stand) ? "not-sent-yet" : stand);
  return unmailed.map((row) => ({ domain: row.domain, reason: reasonOf(stands.get(row.scanId)) })).sort((x, y) => x.domain.localeCompare(y.domain));
}
