// SPEC §7 — every draft day kept, and a day with no page told, since `job_runs` is overwritten hourly and logs are short:
//   * The day's reason (`draft_days`): in a site's due hour the tick writes how the day ended under the site and date;
//     a later tick never overwrites another site's or date's row.
//   * The publish time, checked at the end of the site's run: a date with no delivered page is mailed to the owner once,
//     with the recorded reason, whatever is going out later. A day the customer acted on is not mailed, nor a site's first day.
// The runs are sent for `sitesForDailyTick`'s sites, so a stopped or lapsed site is never checked.
// The day's record and the reads that find owed days throw, so the job retries them; an alert still never throws.
import { AUTOPILOT_STALL } from "@/lib/config/constants";
import { localDay } from "@/lib/scan/weekly/week";
import { nextPublishTimeAtOrAfter, publishDateAtOrAfter } from "../settings/clock";
import { publishDb } from "../db";
import type { DailySite } from "./sites";

const MS_PER_HOUR = 3_600_000;

/** How a due hour ended for one site. */
export type DayOutcome = "drafted" | "no_page" | "failed";

/** The reason a day whose waiting page a newer standard set aside is kept under, with that standard's fingerprint. */
const STANDARD_REWRITE = "standard_changed";

/** A day held until the customer's address is connected: not a fault, so no missing-draft mail. */
const WAITING_FOR_ADDRESS = "waiting_for_address";

/** One site's page for one date. */
export interface DraftDay {
  readonly siteId: string;
  readonly publishDate: string;
}

/** A draft dated to a day: its state, and its moves as `drafts.transitions` keeps them. */
export interface DayPage {
  readonly state: string;
  readonly transitions?: unknown;
}

/** The draft's last move, as far as it can be read. */
function lastMove(page: DayPage): { actor?: { kind?: unknown }; reason?: unknown } | undefined {
  return Array.isArray(page.transitions) ? page.transitions.at(-1) : undefined;
}

/** A day is accounted for only by a page delivered (and maybe since taken down) or one the customer stopped; a page the
 *  system set aside is a miss like no page at all. */
function accounts(page: DayPage): boolean {
  if (page.state === "published" || page.state === "unpublished") return true;
  return page.state === "skipped" && lastMove(page)?.actor?.kind === "customer";
}

/** Why the date's page is not out: its state and its last move's reason. */
function pageReason(page: DayPage): string {
  const reason = lastMove(page)?.reason;
  return typeof reason === "string" ? `state:${page.state}:${reason}` : `state:${page.state}`;
}

export interface DraftDayStore {
  record(a: { siteId: string; publishDate: string; outcome: DayOutcome; reason: string | null; at: Date }): Promise<void>;
  /** The drafts dated `publishDate`. */
  statesOn(siteId: string, publishDate: string): Promise<readonly (DayPage & { readonly id: string })[]>;
  /** Whether a draft dated `publishDate` or later is going out or out. */
  goingOutFrom(siteId: string, publishDate: string): Promise<boolean>;
  /** Whether the site holds a draft dated before `publishDate`. */
  draftedBefore(siteId: string, publishDate: string): Promise<boolean>;
  /** Each written page these ids name: its title, the first rule that stopped it with what it said, and its cost; absent, none. */
  attemptsIn?(draftIds: readonly string[]): Promise<readonly { topic: string; stopped: string; cents: number }[]>;
  /** The reason the date's due hour recorded, or `null`. */
  reasonOn(siteId: string, publishDate: string): Promise<string | null>;
  /** Of these days, the ones whose due hour recorded how it ended, with that ending (`outcome:reason`) and when. */
  decidedOn(days: readonly DraftDay[]): Promise<readonly (DraftDay & { ended?: string; decidedAt?: string })[]>;
  /** When the plan of the site's latest weekly pass that measured its week was committed, or `null` until it is; absent, no day is decided again. */
  committedAt?(siteId: string): Promise<string | null>;
  domainOf(siteId: string): Promise<string | null>;
  /** Stamps when the day's job first began work on the date, once; absent, no stamp. */
  claimStarted?(siteId: string, publishDate: string, at: Date): Promise<boolean>;
  /** Marks the date told about once; true only for the caller that made the claim and sends the mail. */
  claimMissingAlert(siteId: string, publishDate: string, at: Date): Promise<boolean>;
  /** When the site's latest page was delivered, or `null`; absent, no stall is checked. */
  lastDeliveredAt?(siteId: string): Promise<Date | null>;
  /** Marks the stall since `lastDelivered` told once; true only for the caller that made the claim and sends the mail. */
  claimStallAlert?(siteId: string, lastDelivered: string, at: Date): Promise<boolean>;
  /** The days over `from`…`to` a due hour recorded and no mail told, with the recorded reason. */
  untoldBetween(from: string, to: string): Promise<readonly (DraftDay & { reason: string })[]>;
  /** Every draft dated `from`…`to`. */
  pagesBetween(from: string, to: string): Promise<readonly (DraftDay & DayPage)[]>;
  /** Whether the destination is not connected yet (hosted: Overview's connect state; WordPress: no credential). */
  waitingForAddress?(siteId: string): Promise<boolean>;
  /** Of these sites, those whose setup completed at or after `since`; absent, none. */
  setUpSince?(siteIds: readonly string[], since: Date): Promise<readonly string[]>;
}

let store: DraftDayStore | null = null;

/** The swap door. `null` restores the database store. */
export function setDraftDayStore(next: DraftDayStore | null): void {
  store = next;
}

function draftDays(): DraftDayStore {
  store ??= databaseDraftDayStore();
  return store;
}

function warn(outcome: string): void {
  console.warn(JSON.stringify({ event: "draft_day", outcome }));
}

function settingsOf(site: DailySite) {
  return { mode: "autopilot" as const, vetoHours: site.vetoHours, publishTime: site.publishTime, timezone: site.timeZone };
}

/** Keeps how one site's due hour ended. Throws when the write fails. */
export async function recordDraftDay(a: {
  siteId: string;
  publishDate: string;
  outcome: DayOutcome;
  reason: string | null;
  at: Date;
}): Promise<void> {
  await draftDays().record(a);
}

/** Clears the day's recorded ending, so the next tick offers it again as a day no due hour recorded. Throws when the write fails. */
export async function reopenDraftDay(siteId: string, publishDate: string): Promise<void> {
  const { error } = await publishDb().from("draft_days").update({ outcome: null, reason: null, decided_at: null }).eq("site_id", siteId).eq("publish_date", publishDate);
  if (error !== null) throw new Error(error.message);
}

/** Why the day's page is held, or `null`: until the address is connected only the first page is written. A day not held
 *  is stamped as started, once, so This Week can say since when it is being worked on. Never throws. */
export async function startDay(siteId: string, publishDate: string): Promise<string | null> {
  try {
    const store = draftDays();
    const held = (await store.waitingForAddress?.(siteId)) === true && (await store.draftedBefore(siteId, publishDate));
    if (held) return WAITING_FOR_ADDRESS;
  } catch {
    warn("hold-read-failed");
    return null;
  }
  await draftDays().claimStarted?.(siteId, publishDate, new Date()).catch(() => warn("start-stamp-failed"));
  return null;
}

/** When the day's job first began work on each of the site's dates `from`…`to` still under way, by date. Throws when unreadable. */
export async function startedBetween(siteId: string, from: string, to: string): Promise<ReadonlyMap<string, Date>> {
  const { data, error } = await publishDb()
    .from<{ publish_date: string; started_at: string }>("draft_days")
    .select("publish_date, started_at")
    .eq("site_id", siteId)
    .gte("publish_date", from)
    .lte("publish_date", to)
    .not("started_at", "is", null)
    // A day that ended is no longer being written.
    .is("outcome", null);
  if (error !== null) throw new Error(error.message);
  return new Map((data ?? []).map((row) => [row.publish_date, new Date(row.started_at)]));
}

/** The owed days no due hour recorded (a missed tick, or a run killed first) or one left with research still queued;
 *  a first day was not owed. And, `again`, a day the generator left with no page, a harm stop's too, before a newer
 *  commit (a weekly pass's or a re-plan's that changed the week), decided once more against that week, or whose waiting page a newer
 *  standard set aside, under that standard's own key, or else re-sent once under `retry`. Throws when unreadable. */
export async function missedDays<T extends DraftDay & { readonly hour?: Date }>(days: readonly T[]): Promise<readonly (T & { again?: true; rewrite?: string; pending?: true })[]> {
  if (days.length === 0) return [];
  const store = draftDays();
  const decided = new Map((await store.decidedOn(days)).map((day) => [`${day.siteId}/${day.publishDate}`, day]));
  const missed: (T & { again?: true; rewrite?: string; pending?: true })[] = [];
  for (const day of days) {
    const kept = decided.get(`${day.siteId}/${day.publishDate}`);
    if (kept === undefined) {
      if (await store.draftedBefore(day.siteId, day.publishDate)) missed.push(day);
    } else if (kept.ended?.startsWith(`no_page:${STANDARD_REWRITE}:`) === true) {
      missed.push({ ...day, again: true, rewrite: kept.ended.slice("no_page:".length) });
    } else if (kept.ended?.startsWith("no_page:generate:research_pending") === true) {
      // Research still on the queue measured nothing, so the open day is asked again and the next ask reads it at 0¢.
      missed.push({ ...day, pending: true });
    } else if (kept.ended?.startsWith("no_page:generate:") && kept.decidedAt !== undefined) {
      const committed = (await store.committedAt?.(day.siteId)) ?? null;
      // Once, while the publish time is ahead: a newer commit, else the due hour's own run; a harm stop rests its topic, never the day.
      if (committed !== null && Date.parse(committed) > Date.parse(kept.decidedAt)) missed.push({ ...day, again: true });
      else if (Date.parse(kept.decidedAt) === day.hour?.getTime()) missed.push({ ...day, again: true, rewrite: "retry" });
    }
  }
  return missed;
}

/** Of these days, those whose site finished setup in its first week and holds no dated page yet: a first page is owed
 *  from the first tick that selects the site, not from its next due hour. Throws when unreadable. */
export async function firstDays<T extends DraftDay>(days: readonly T[], now: Date): Promise<readonly T[]> {
  if (days.length === 0) return [];
  const store = draftDays();
  const recent = new Set((await store.setUpSince?.(days.map((day) => day.siteId), new Date(now.getTime() - 7 * MS_PER_DAY))) ?? []);
  const fresh = days.filter((day) => recent.has(day.siteId));
  const owed = await Promise.all(fresh.map(async (day) => !(await store.draftedBefore(day.siteId, "9999-12-31"))));
  return fresh.filter((_, index) => owed[index]);
}

/** The states of a date's page that is going out or out. */
const GOING_OUT: ReadonlySet<string> = new Set(["in_review", "approved", "publishing", "published"]);

const MS_PER_DAY = 86_400_000;

/** The site-local date of the latest publish time at or before the hour `hour` starts: one already passed when the run
 *  reads it, so a page owed then has had its publish time. */
export function lastPublishDate(hour: Date, site: DailySite): string {
  const end = hour.getTime() + 1;
  const after = (instant: number) => nextPublishTimeAtOrAfter(new Date(instant), settingsOf(site));
  // Publish times are at most 25 hours apart, so one falls in the 26 before the hour ends.
  let at = after(end - 26 * MS_PER_HOUR);
  for (let next = after(at.getTime() + 1); next.getTime() < end; next = after(next.getTime() + 1)) at = next;
  return publishDateAtOrAfter(at, settingsOf(site));
}

/** The guard holding an approved page at publish, or `null`. An unreadable hold is none: the date's one mail is already claimed. */
async function heldBy(page: DayPage & { readonly id: string }): Promise<string | null> {
  if (page.state !== "approved") return null;
  const { latestOpsEventCode } = await import("@/lib/ops/events");
  const guard = await latestOpsEventCode("publish_held", page.id).catch(() => null);
  return guard === "released" ? null : guard;
}

/** The date's reason, once the date is claimed as a publish time passed with a page owed and none accounted for. A day
 *  recorded as drafted is told by the guard holding its page, else by where the page stopped. */
async function claimedMiss(days: DraftDayStore, siteId: string, date: string, at: Date): Promise<string | null> {
  const pages = await days.statesOn(siteId, date);
  if (pages.some(accounts) || !(await days.draftedBefore(siteId, date))) return null;
  const reason = await days.reasonOn(siteId, date);
  if (reason === `no_page:${WAITING_FOR_ADDRESS}` || !(await days.claimMissingAlert(siteId, date, at))) return null;
  const page = pages[0];
  if (page !== undefined && (reason === null || reason.startsWith("drafted"))) {
    const guard = await heldBy(page);
    return guard === null ? pageReason(page) : `held:${guard}`;
  }
  return reason ?? "not-recorded";
}

/** The stall, once it is claimed: `AUTOPILOT_STALL.stallFactor` times the cadence without a page delivered, told once
 *  until the next delivery. A site with none delivered yet is not stalled. */
async function claimedStall(days: DraftDayStore, site: DailySite, date: string, at: Date): Promise<{ lastDelivered: string; days: number } | null> {
  const last = (await days.lastDeliveredAt?.(site.siteId)) ?? null;
  if (last === null || days.claimStallAlert === undefined) return null;
  const lastDelivered = localDay(last, site.timeZone);
  const since = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${lastDelivered}T00:00:00Z`)) / MS_PER_DAY);
  if (since < AUTOPILOT_STALL.cadenceDays * AUTOPILOT_STALL.stallFactor) return null;
  return (await days.claimStallAlert(site.siteId, lastDelivered, at)) ? { lastDelivered, days: since } : null;
}

/** At the end of a site's run, mails the owner at most once: the latest publish date with no delivered page (once a
 *  date, whatever is going out later) and, when nothing of the site's is going out, a stall (once until the next
 *  delivery), in one mail. Never throws. */
export async function alertSiteDay(a: { site: DailySite; hour: Date }): Promise<number> {
  try {
    const days = draftDays();
    const { siteId } = a.site;
    const date = lastPublishDate(a.hour, a.site);
    const goingOut = await days.goingOutFrom(siteId, date);
    const missed = await claimedMiss(days, siteId, date, a.hour);
    const stalled = goingOut ? null : await claimedStall(days, a.site, date, a.hour);
    if (missed === null && stalled === null) return 0;
    const domain = (await days.domainOf(siteId)) ?? "unknown";
    const { reportIncident } = await import("@/lib/mail/ops");
    const attempts = missed === null ? [] : ((await days.attemptsIn?.([...missed.matchAll(/;draft:([0-9a-f-]{36})/g)].map((m) => m[1]!))) ?? []);
    await reportIncident(
      missed === null
        ? { occasion: "autopilot-stalled", domain, ...stalled! }
        : { occasion: "no-draft-at-publish", domain, date, reason: missed, attempts, ...(stalled === null ? {} : { stalled }) }
    );
    return 1;
  } catch {
    warn("alert-failed");
    return 0;
  }
}

/** The recorded days over `from`…`to` (both inclusive) with no page accounted for that the owner was not mailed about,
 *  each with its reason; a day held for the address is not one. Throws when the store cannot be read. */
export async function untoldMisses(a: { from: string; to: string }): Promise<readonly (DraftDay & { reason: string })[]> {
  const days = draftDays();
  const [untold, pages] = await Promise.all([days.untoldBetween(a.from, a.to), days.pagesBetween(a.from, a.to)]);
  const accounted = new Set(pages.filter(accounts).map((page) => `${page.siteId}/${page.publishDate}`));
  return untold.filter((day) => !accounted.has(`${day.siteId}/${day.publishDate}`) && day.reason !== `no_page:${WAITING_FOR_ADDRESS}`);
}

function databaseDraftDayStore(): DraftDayStore {
  return {
    async record(a) {
      const row = { site_id: a.siteId, publish_date: a.publishDate, outcome: a.outcome, reason: a.reason, decided_at: a.at.toISOString() };
      const { error } = await publishDb().from("draft_days").upsert(row, { onConflict: "site_id,publish_date" });
      if (error !== null) throw new Error(error.message);
    },
    async statesOn(siteId, publishDate) {
      const { data, error } = await publishDb().from<{ id: string; state: string; transitions: unknown }>("drafts").select("id, state, transitions").eq("site_id", siteId).eq("scheduled_for", publishDate);
      if (error !== null) throw new Error(error.message);
      return data ?? [];
    },
    async setUpSince(siteIds, since) {
      const { data, error } = await publishDb().from<{ id: string }>("sites").select("id").in("id", [...siteIds]).gte("setup_completed_at", since.toISOString());
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => row.id);
    },
    async goingOutFrom(siteId, publishDate) {
      const { data, error } = await publishDb()
        .from<{ id: string }>("drafts")
        .select("id")
        .eq("site_id", siteId)
        .gte("scheduled_for", publishDate)
        .in("state", [...GOING_OUT])
        .limit(1);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async untoldBetween(from, to) {
      const { data, error } = await publishDb()
        .from<{ site_id: string; publish_date: string; outcome: string; reason: string | null }>("draft_days")
        .select("site_id, publish_date, outcome, reason")
        .gte("publish_date", from)
        .lte("publish_date", to)
        .not("outcome", "is", null)
        .is("missing_alerted_at", null);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => ({
        siteId: row.site_id,
        publishDate: row.publish_date,
        reason: row.reason === null ? row.outcome : `${row.outcome}:${row.reason}`,
      }));
    },
    async pagesBetween(from, to) {
      const { data, error } = await publishDb()
        .from<{ site_id: string; scheduled_for: string; state: string; transitions: unknown }>("drafts")
        .select("site_id, scheduled_for, state, transitions")
        .gte("scheduled_for", from)
        .lte("scheduled_for", to);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => ({ siteId: row.site_id, publishDate: row.scheduled_for, state: row.state, transitions: row.transitions }));
    },
    async draftedBefore(siteId, publishDate) {
      const { data, error } = await publishDb()
        .from<{ id: string }>("drafts")
        .select("id")
        .eq("site_id", siteId)
        .lte("scheduled_for", dayBefore(publishDate))
        .limit(1);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async attemptsIn(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await publishDb().from<{ title: string | null; cost_cents: number | null; rule_failures: unknown }>("drafts").select("title, cost_cents, rule_failures").in("id", [...ids]);
      if (error !== null) throw new Error(error.message);
      const { readRecordedRules, stops } = await import("@/lib/generate/record");
      return (data ?? []).map((row) => {
        const failure = readRecordedRules(row.rule_failures)?.find(stops), said = failure?.detail as { sentence?: string; figure?: string; sentences?: string[]; matchedEntry?: string } | undefined;
        return { topic: row.title ?? "", stopped: failure === undefined ? "step_failed" : `${failure.rule}: ${said?.sentence ?? said?.figure ?? said?.sentences?.[0] ?? said?.matchedEntry ?? ""}`, cents: Number(row.cost_cents ?? 0) };
      });
    },
    async reasonOn(siteId, publishDate) {
      const { data, error } = await publishDb()
        .from<{ outcome: string | null; reason: string | null }>("draft_days")
        .select("outcome, reason")
        .eq("site_id", siteId)
        .eq("publish_date", publishDate)
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const row = data?.[0];
      if (row === undefined || row.outcome === null) return null;
      return row.reason === null ? row.outcome : `${row.outcome}:${row.reason}`;
    },
    async decidedOn(days) {
      const { data, error } = await publishDb()
        .from<{ site_id: string; publish_date: string; outcome: string; reason: string | null; decided_at: string | null }>("draft_days")
        .select("site_id, publish_date, outcome, reason, decided_at")
        .in("site_id", [...new Set(days.map((day) => day.siteId))])
        .in("publish_date", [...new Set(days.map((day) => day.publishDate))])
        .not("outcome", "is", null);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => ({
        siteId: row.site_id,
        publishDate: row.publish_date,
        ended: row.reason === null ? row.outcome : `${row.outcome}:${row.reason}`,
        ...(row.decided_at === null ? {} : { decidedAt: row.decided_at }),
      }));
    },
    async committedAt(siteId) {
      const { data, error } = await publishDb()
        .from<{ week_start: string }>("scans")
        .select("week_start")
        .eq("site_id", siteId)
        .eq("tier", "weekly")
        .in("status", ["done", "degraded"])
        .order("created_at", { ascending: false })
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const week = data?.[0]?.week_start;
      // The week's plan is committed minutes after its scan closes; the commit step's own record is the time it was.
      const commit = week === undefined ? null : await publishDb().from<{ at: string }>("ops_events").select("at").eq("kind", "week_research").eq("site_id", siteId).eq("code", week).order("at", { ascending: false }).limit(1);
      // A re-plan that changed the week commits it again; its claim reads the date it planned from, else `unchanged`, `held`, `empty` or `no-week`.
      const replan = await publishDb().from<{ at: string }>("ops_events").select("at").eq("kind", "week_replanned").eq("site_id", siteId)
        .not("read", "in", '("unchanged","held","empty","no-week")').order("at", { ascending: false }).limit(1);
      const failed = commit?.error ?? replan.error;
      if (failed != null) throw new Error(failed.message);
      const times = [commit?.data?.[0]?.at, replan.data?.[0]?.at].filter((at) => at !== undefined);
      return times.length === 0 ? null : times.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
    },
    async domainOf(siteId) {
      const { data, error } = await publishDb().from<{ domain: string }>("sites").select("domain").eq("id", siteId).limit(1);
      if (error !== null) throw new Error(error.message);
      return data?.[0]?.domain ?? null;
    },
    async waitingForAddress(siteId) {
      const { data, error } = await publishDb()
        .from<{ kind: string; health_reason: string | null; hostname: string | null; hostname_state: string | null }>("destinations")
        .select("kind, health_reason, hostname, hostname_state")
        .eq("site_id", siteId)
        .is("deleted_at", null)
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const row = data?.[0];
      if (row === undefined) return false;
      if (row.kind === "hosted") return row.hostname !== null && row.hostname_state !== "live";
      return row.health_reason === "never_connected";
    },
    async lastDeliveredAt(siteId) {
      const { data, error } = await publishDb()
        .from<{ published_at: string }>("publications")
        .select("published_at")
        .eq("site_id", siteId)
        .not("published_at", "is", null)
        .order("published_at", { ascending: false })
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const at = data?.[0]?.published_at;
      return at === undefined ? null : new Date(at);
    },
    claimStarted: (siteId, publishDate, at) => claimOnce(siteId, publishDate, "started_at", at),
    claimMissingAlert: (siteId, publishDate, at) => claimOnce(siteId, publishDate, "missing_alerted_at", at),
    // Keyed to the day last delivered, so the next delivery starts a new episode with its own claim.
    claimStallAlert: (siteId, lastDelivered, at) => claimOnce(siteId, lastDelivered, "stall_alerted_at", at),
  };
}

/** Seeds the date's row if there is none, then sets `column` only where it is still null: one caller wins. */
async function claimOnce(siteId: string, publishDate: string, column: "started_at" | "missing_alerted_at" | "stall_alerted_at", at: Date): Promise<boolean> {
  const seeded = await publishDb()
    .from("draft_days")
    .upsert({ site_id: siteId, publish_date: publishDate }, { onConflict: "site_id,publish_date", ignoreDuplicates: true });
  if (seeded.error !== null) throw new Error(seeded.error.message);
  const { data, error } = await publishDb()
    .from<{ site_id: string }>("draft_days")
    .update({ [column]: at.toISOString() })
    .eq("site_id", siteId)
    .eq("publish_date", publishDate)
    .is(column, null)
    .select("site_id");
  if (error !== null) throw new Error(error.message);
  return (data ?? []).length === 1;
}

function dayBefore(date: string): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
}
