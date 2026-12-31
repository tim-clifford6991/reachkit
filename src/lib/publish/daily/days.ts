// SPEC §7 — every draft day kept, and a day with no page told, since `job_runs` is overwritten hourly and logs are short:
//   * The day's reason (`draft_days`): in a site's due hour the tick writes how the day ended under the site and date;
//     a later tick never overwrites another site's or date's row.
//   * The publish time, checked at the end of the site's run: a date with no delivered page is mailed to the owner once,
//     with the recorded reason, whatever is going out later. A day the customer acted on is not mailed, nor a site's first day: a
//     customer with no first page is mailed once, `AUTOPILOT_STALL.firstPageHours` after setup, with the step it stands at.
// The runs are sent for `sitesForDailyTick`'s sites, so a stopped or lapsed site is never checked.
// The day's record and the reads that find owed days throw, so the job retries them; an alert still never throws.
import { AUTOPILOT_STALL } from "@/lib/config/constants";
import { lastPageLive, readPublications } from "@/lib/measure/publications";
import { addDays, DAY_MS, localDay } from "@/lib/scan/weekly/week";
import { nextPublishTimeAtOrAfter, publishDateAtOrAfter } from "../settings/clock";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { destinationWaitingToConnect } from "../destinations";
import { isTestCustomer } from "@/lib/test-customer/mark";
import type { FirstPageStep } from "@/lib/mail/templates/ops/incident";
import type { DailySite } from "./sites";

const MS_PER_HOUR = 3_600_000;

/** How a due hour ended for one site. */
export type DayOutcome = "drafted" | "no_page" | "failed";

/** A day held until the customer's address is connected: not a fault, so no missing-draft mail. */
const WAITING_FOR_ADDRESS = "waiting_for_address";

/** A day the first page left too little time before for another page to have its whole window: it has none, and no record. */
export const NO_WHOLE_WINDOW = "no_whole_window";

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

interface DraftDayStore {
  record(a: { siteId: string; publishDate: string; outcome: DayOutcome; reason: string | null; at: Date }): Promise<void>;
  /** The drafts dated `publishDate`. */
  statesOn(siteId: string, publishDate: string): Promise<readonly (DayPage & { readonly id: string; readonly title?: string | null })[]>;
  /** Whether a draft dated `publishDate` or later is going out or out. */
  goingOutFrom(siteId: string, publishDate: string): Promise<boolean>;
  /** Whether the site holds a draft dated before `publishDate`. */
  draftedBefore(siteId: string, publishDate: string): Promise<boolean>;
  /** The first day the page after the first can have, or `null` where no page names one; absent, `null`. */
  nextFrom?(siteId: string): Promise<string | null>;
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
  /** When the site's latest page was delivered, a link, a correction or an edit being none, or `null`; absent, no stall is checked. */
  lastDeliveredAt?(siteId: string): Promise<Date | null>;
  /** Marks the stall since `lastDelivered` told once; true only for the caller that made the claim and sends the mail. */
  claimStallAlert?(siteId: string, lastDelivered: string, at: Date): Promise<boolean>;
  /** The days over `from`…`to` a due hour recorded and no mail told, with the recorded reason. */
  untoldBetween(from: string, to: string): Promise<readonly (DraftDay & { reason: string })[]>;
  /** Every draft dated `from`…`to`. */
  pagesBetween(from: string, to: string): Promise<readonly (DraftDay & DayPage)[]>;
  /** Of these sites, those whose setup completed at or after `since`; absent, none. */
  setUpSince?(siteIds: readonly string[], since: Date): Promise<readonly string[]>;
}

let store: DraftDayStore | null = null;

function draftDays(): DraftDayStore {
  store ??= databaseDraftDayStore();
  return store;
}

function warn(outcome: string): void {
  console.warn(JSON.stringify({ event: "draft_day", outcome }));
}

function settingsOf(site: DailySite) {
  return { vetoHours: site.vetoHours, publishTime: site.publishTime, timezone: site.timeZone };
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

/** Marks a day failed whose write was cut off or whose waiting page ended, keeping when it was decided, so the next tick re-sends it only if it was not re-sent before. Throws when the write fails. */
export async function reopenDraftDay(siteId: string, publishDate: string, reason = "cut_off"): Promise<void> {
  const { error } = await dbAdmin().from("draft_days").update({ outcome: "failed", reason }).eq("site_id", siteId).eq("publish_date", publishDate);
  if (error !== null) throw new Error(error.message);
}

/** Whether the site owed a page for the date: it had one before, and the date could have its whole window. */
async function owesPage(store: DraftDayStore, siteId: string, date: string): Promise<boolean> {
  return (await store.draftedBefore(siteId, date)) && ((await store.nextFrom?.(siteId)) ?? "") <= date;
}

/** A first page went to another day: its record goes with it, and the day it left was one held for the address. */
export async function moveDraftDay(a: { siteId: string; from: string; to: string; at: Date }): Promise<void> {
  await recordDraftDay({ siteId: a.siteId, publishDate: a.to, outcome: "drafted", reason: null, at: a.at });
  await recordDraftDay({ siteId: a.siteId, publishDate: a.from, outcome: "no_page", reason: WAITING_FOR_ADDRESS, at: a.at });
}

/** Why the day's page is held, or `null`: until the address is connected only the first page is written. A day not held
 *  is stamped as started, once, so This Week can say since when it is being worked on. Never throws. */
export async function startDay(siteId: string, publishDate: string): Promise<string | null> {
  try {
    const store = draftDays();
    if (((await store.nextFrom?.(siteId)) ?? "") > publishDate) return NO_WHOLE_WINDOW;
    const held = (await destinationWaitingToConnect(siteId)) && (await store.draftedBefore(siteId, publishDate));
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
  const { data, error } = await dbAdmin()
    .from("draft_days")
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
 *  commit (a weekly pass's or a re-plan's that changed the week), decided once more against that week, or else
 *  re-sent once under `retry`; a day whose run failed is the same, once no row of its is still being written. Throws when unreadable. */
export async function missedDays<T extends DraftDay & { readonly hour?: Date }>(days: readonly T[]): Promise<readonly (T & { again?: true; rewrite?: string; pending?: true })[]> {
  if (days.length === 0) return [];
  const store = draftDays();
  const decided = new Map((await store.decidedOn(days)).map((day) => [`${day.siteId}/${day.publishDate}`, day]));
  const missed: (T & { again?: true; rewrite?: string; pending?: true })[] = [];
  for (const day of days) {
    const kept = decided.get(`${day.siteId}/${day.publishDate}`);
    if (kept === undefined) {
      if (await owesPage(store, day.siteId, day.publishDate)) missed.push(day);
    } else if (kept.ended?.startsWith("no_page:generate:research_pending") === true) {
      // Research still on the queue measured nothing, so the open day is asked again and the next ask reads it at 0¢.
      missed.push({ ...day, pending: true });
    } else if (kept.ended?.startsWith("no_page:generate:") === true || kept.ended?.startsWith("failed") === true) {
      // A re-send beside a half-written row would find the date taken and record it drafted; the row's own sweep ends it first.
      if (kept.ended.startsWith("failed") && (await store.statesOn(day.siteId, day.publishDate)).some((page) => page.state === "generating")) continue;
      const committed = (await store.committedAt?.(day.siteId)) ?? null, decidedAt = kept.decidedAt === undefined ? null : Date.parse(kept.decidedAt);
      // Once, while the publish time is ahead: a newer commit, else the due hour's own run; a harm stop rests its topic, never the day.
      if (committed !== null && decidedAt !== null && Date.parse(committed) > decidedAt) missed.push({ ...day, again: true });
      else if (decidedAt === null || decidedAt === day.hour?.getTime()) missed.push({ ...day, again: true, rewrite: "retry" });
    }
  }
  return missed;
}

/** Of these days, those whose site finished setup in its first week and holds no dated page yet: a first page is owed
 *  from the first tick that selects the site, not from its next due hour. Throws when unreadable. */
export async function firstDays<T extends DraftDay>(days: readonly T[], now: Date): Promise<readonly T[]> {
  if (days.length === 0) return [];
  const store = draftDays();
  const recent = new Set((await store.setUpSince?.(days.map((day) => day.siteId), new Date(now.getTime() - 7 * DAY_MS))) ?? []);
  const fresh = days.filter((day) => recent.has(day.siteId));
  const owed = await Promise.all(fresh.map(async (day) => !(await store.draftedBefore(day.siteId, "9999-12-31"))));
  return fresh.filter((_, index) => owed[index]);
}

/** The states of a date's page that is going out or out. */
const GOING_OUT: ReadonlySet<string> = new Set(["in_review", "approved", "publishing", "published"]);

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

/** The guard holding a waiting page at publish, or `null`. An unreadable hold is none: the date's one mail is already claimed. */
async function heldBy(draftId: string): Promise<string | null> {
  const { latestOpsEventCode } = await import("@/lib/ops/events");
  const guard = await latestOpsEventCode("publish_held", draftId).catch(() => null);
  return guard === "released" ? null : guard;
}

/** The date's reason, once the date is claimed as a publish time passed with a page owed and none accounted for. A day
 *  recorded as drafted is told by the guard holding its page, else by where the page stopped; `waiting` is a written page's title. */
async function claimedMiss(days: DraftDayStore, siteId: string, date: string, at: Date): Promise<{ reason: string; waiting?: string } | null> {
  const pages = await days.statesOn(siteId, date);
  if (pages.some(accounts) || !(await owesPage(days, siteId, date))) return null;
  const reason = await days.reasonOn(siteId, date);
  if (reason === `no_page:${WAITING_FOR_ADDRESS}` || !(await days.claimMissingAlert(siteId, date, at))) return null;
  const page = pages[0];
  if (page !== undefined && (reason === null || reason.startsWith("drafted"))) {
    if (page.state !== "in_review" && page.state !== "approved") return { reason: pageReason(page) };
    const guard = await heldBy(page.id);
    return { reason: guard === null ? pageReason(page) : `held:${guard}`, waiting: page.title ?? "" };
  }
  return { reason: reason ?? "not-recorded" };
}

/** The stall, once it is claimed: `AUTOPILOT_STALL.stallFactor` times the cadence without a page delivered, told once
 *  until the next delivery. A site with none delivered yet is not stalled. */
async function claimedStall(days: DraftDayStore, site: DailySite, date: string, at: Date): Promise<{ lastDelivered: string; days: number } | null> {
  const last = (await days.lastDeliveredAt?.(site.siteId)) ?? null;
  if (last === null || days.claimStallAlert === undefined) return null;
  const lastDelivered = localDay(last, site.timeZone);
  const since = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${lastDelivered}T00:00:00Z`)) / DAY_MS);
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
    const attempts = missed === null ? [] : ((await days.attemptsIn?.([...missed.reason.matchAll(/;draft:([0-9a-f-]{36})/g)].map((m) => m[1]!))) ?? []);
    await reportIncident(
      missed === null
        ? { occasion: "autopilot-stalled", domain, ...stalled! }
        : { occasion: "no-draft-at-publish", domain, date, ...missed, attempts, ...(stalled === null ? {} : { stalled }) }
    );
    return 1;
  } catch {
    warn("alert-failed");
    return 0;
  }
}

/** Whether a page was written and stands, or the customer stopped it. */
function written(page: DayPage): boolean {
  return accounts(page) || !["planned", "generating", "skipped"].includes(page.state);
}

/** The step a site with no first page stands at, its code beside it, or `null` where it waits for the customer's address. */
async function firstPageStep(siteId: string, stage: string | null): Promise<{ step: FirstPageStep; code: string } | null> {
  const { latestPass } = await import("@/lib/scan/deep/remeasure");
  const [pass, ended] = await Promise.all([
    latestPass(siteId),
    dbAdmin().from("draft_days").select("outcome, reason").eq("site_id", siteId).not("outcome", "is", null).order("decided_at", { ascending: false }).limit(1),
  ]);
  if (ended.error !== null) throw new Error(ended.error.message);
  if (pass === null) return { step: "not-started", code: "no-pass" };
  if (pass.status === "running") return { step: "running", code: stage ?? "no-stage" };
  if (pass.stopped_reason === "spend_ceiling") return { step: "capped", code: pass.stopped_reason };
  if (pass.status === "failed") return { step: "failed", code: pass.stopped_reason ?? "failed" };
  const day = ended.data[0];
  // The check's row ends before its run does, which goes on to the plan and the first draft.
  if (day === undefined) return stage === null ? { step: "no-page", code: "not-recorded" } : { step: "running", code: stage };
  if (day.reason === WAITING_FOR_ADDRESS) return null;
  const code = `${day.outcome}:${day.reason ?? ""}`;
  return { step: /generate:no_room|budget|;ceiling:/.test(code) ? "capped" : "no-page", code };
}

/** Mails the owner once a site about each of these paid sites set up `AUTOPILOT_STALL.firstPageHours` ago, inside its
 *  first week, with no page written; the test customer and the owner's test sites are not told of. Never throws. */
export async function alertFirstPages(siteIds: readonly string[], now: Date): Promise<void> {
  try {
    const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
    const { data, error } = await dbAdmin().from("sites").select("id, domain, is_test, setup_stage").gte("setup_completed_at", before(7 * DAY_MS)).lte("setup_completed_at", before(AUTOPILOT_STALL.firstPageHours * MS_PER_HOUR));
    if (error !== null) throw new Error(error.message);
    for (const site of data.filter((row) => siteIds.includes(row.id) && !row.is_test && !isTestCustomer(row.domain))) {
      // One site's failed read never costs the next its mail; the next tick asks again.
      await alertFirstPage(site).catch(() => warn("first-page-alert-failed"));
    }
  } catch {
    warn("first-page-alert-failed");
  }
}

async function alertFirstPage(site: { id: string; domain: string | null; setup_stage: string | null }): Promise<void> {
  const pages = await dbAdmin().from("drafts").select("state, transitions").eq("site_id", site.id);
  if (pages.error !== null) throw new Error(pages.error.message);
  if (pages.data.some(written)) return;
  const stands = await firstPageStep(site.id, site.setup_stage);
  if (stands === null) return;
  const [{ reportIncident }, { oncePerCheckout }] = await Promise.all([import("@/lib/mail/ops"), import("@/lib/account/provisioning/once")]);
  await oncePerCheckout("site/no-first-page", site.id, () => reportIncident({ occasion: "no-first-page", domain: site.domain ?? "unknown", ...stands }));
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
      const { error } = await dbAdmin().from("draft_days").upsert(row, { onConflict: "site_id,publish_date" });
      if (error !== null) throw new Error(error.message);
    },
    async statesOn(siteId, publishDate) {
      const { data, error } = await dbAdmin().from("drafts").select("id, state, transitions, title").eq("site_id", siteId).eq("scheduled_for", publishDate);
      if (error !== null) throw new Error(error.message);
      return data ?? [];
    },
    async setUpSince(siteIds, since) {
      const { data, error } = await everyRow(() => dbAdmin().from("sites").select("id").gte("setup_completed_at", since.toISOString()).order("id"));
      if (error !== null) throw new Error(error.message);
      return data.map((row) => row.id).filter((id) => siteIds.includes(id));
    },
    async goingOutFrom(siteId, publishDate) {
      const { data, error } = await dbAdmin()
        .from("drafts")
        .select("id")
        .eq("site_id", siteId)
        .gte("scheduled_for", publishDate)
        .in("state", [...GOING_OUT])
        .limit(1);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async untoldBetween(from, to) {
      const { data, error } = await everyRow(() =>
        dbAdmin().from("draft_days").select("site_id, publish_date, outcome, reason").gte("publish_date", from).lte("publish_date", to).not("outcome", "is", null).is("missing_alerted_at", null).order("site_id").order("publish_date")
      );
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => ({
        siteId: row.site_id,
        publishDate: row.publish_date,
        reason: row.reason === null ? row.outcome! : `${row.outcome}:${row.reason}`,
      }));
    },
    async pagesBetween(from, to) {
      const { data, error } = await everyRow(() =>
        dbAdmin().from("drafts").select("id, site_id, scheduled_for, state, transitions").gte("scheduled_for", from).lte("scheduled_for", to).order("id")
      );
      if (error !== null) throw new Error(error.message);
      return (data ?? []).map((row) => ({ siteId: row.site_id, publishDate: row.scheduled_for!, state: row.state, transitions: row.transitions }));
    },
    async draftedBefore(siteId, publishDate) {
      const { data, error } = await dbAdmin()
        .from("drafts")
        .select("id")
        .eq("site_id", siteId)
        .lte("scheduled_for", addDays(publishDate, -1))
        .limit(1);
      if (error !== null) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async nextFrom(siteId) {
      const { data, error } = await dbAdmin().from("drafts").select("next_from:meta->>next_from").eq("site_id", siteId).not("meta->>next_from", "is", null).limit(1);
      if (error !== null) throw new Error(error.message);
      return data[0]?.next_from ?? null;
    },
    async attemptsIn(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await dbAdmin().from("drafts").select("title, cost_cents, rule_failures").in("id", [...ids]);
      if (error !== null) throw new Error(error.message);
      const { readRecordedRules, stops } = await import("@/lib/generate/record");
      return (data ?? []).map((row) => {
        const failure = readRecordedRules(row.rule_failures)?.find(stops), said = failure?.detail as { sentence?: string; figure?: string; sentences?: string[]; matchedEntry?: string } | undefined;
        return { topic: row.title ?? "", stopped: failure === undefined ? "step_failed" : `${failure.rule}: ${said?.sentence ?? said?.figure ?? said?.sentences?.[0] ?? said?.matchedEntry ?? ""}`, cents: Number(row.cost_cents ?? 0) };
      });
    },
    async reasonOn(siteId, publishDate) {
      const { data, error } = await dbAdmin()
        .from("draft_days")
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
      const { data, error } = await everyRow(() =>
        dbAdmin().from("draft_days").select("site_id, publish_date, outcome, reason, decided_at").in("publish_date", [...new Set(days.map((day) => day.publishDate))]).not("outcome", "is", null).order("site_id").order("publish_date")
      );
      if (error !== null) throw new Error(error.message);
      const asked = new Set(days.map((day) => day.siteId));
      return data.filter((row) => asked.has(row.site_id)).map((row) => ({
        siteId: row.site_id,
        publishDate: row.publish_date,
        ended: row.reason === null ? row.outcome! : `${row.outcome}:${row.reason}`,
        ...(row.decided_at === null ? {} : { decidedAt: row.decided_at }),
      }));
    },
    async committedAt(siteId) {
      const { data, error } = await dbAdmin()
        .from("scans")
        .select("week_start")
        .eq("site_id", siteId)
        .eq("tier", "weekly")
        .in("status", ["done", "degraded"])
        .order("created_at", { ascending: false })
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const week = data?.[0]?.week_start;
      // The week's plan is committed minutes after its scan closes; the commit step's own record is the time it was.
      const { opsEvents } = await import("@/lib/ops/events");
      const [commit] = week == null ? [] : await opsEvents("week_research", { siteId, code: week }, { newest: true, limit: 1 });
      // A re-plan that changed the week commits it again; its claim reads the date it planned from, else `unchanged`, `held`, `empty` or `no-week`.
      const replan = (await opsEvents("week_replanned", { siteId }, { newest: true })).find((row) => !["unchanged", "held", "empty", "no-week"].includes(row.read));
      const times = [commit?.at, replan?.at].filter((at) => at !== undefined);
      return times.length === 0 ? null : times.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
    },
    async domainOf(siteId) {
      const { data, error } = await dbAdmin().from("sites").select("domain").eq("id", siteId).limit(1);
      if (error !== null) throw new Error(error.message);
      return data?.[0]?.domain ?? null;
    },
    async lastDeliveredAt(siteId) {
      const { data, error } = await readPublications(siteId);
      if (error !== null) throw new Error(error.message);
      // A page taken down since still went out, so taking one down is never a stall.
      const page = lastPageLive((data ?? []).map((row) => ({ ...row, unpublished_at: null })));
      return page === undefined ? null : new Date(page.published_at);
    },
    claimStarted: (siteId, publishDate, at) => claimOnce(siteId, publishDate, "started_at", at),
    claimMissingAlert: (siteId, publishDate, at) => claimOnce(siteId, publishDate, "missing_alerted_at", at),
    // Keyed to the day last delivered, so the next delivery starts a new episode with its own claim.
    claimStallAlert: (siteId, lastDelivered, at) => claimOnce(siteId, lastDelivered, "stall_alerted_at", at),
  };
}

/** Seeds the date's row if there is none, then sets `column` only where it is still null: one caller wins. */
async function claimOnce(siteId: string, publishDate: string, column: "started_at" | "missing_alerted_at" | "stall_alerted_at", at: Date): Promise<boolean> {
  const seeded = await dbAdmin()
    .from("draft_days")
    .upsert({ site_id: siteId, publish_date: publishDate }, { onConflict: "site_id,publish_date", ignoreDuplicates: true });
  if (seeded.error !== null) throw new Error(seeded.error.message);
  const { data, error } = await dbAdmin()
    .from("draft_days")
    .update({ [column]: at.toISOString() } as TablesUpdate<"draft_days">)
    .eq("site_id", siteId)
    .eq("publish_date", publishDate)
    .is(column, null)
    .select("site_id");
  if (error !== null) throw new Error(error.message);
  return (data ?? []).length === 1;
}
