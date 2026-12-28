// SPEC §7 *The week is committed on Monday*: the week a pass commits from stored rows, and the page a date's run writes.
import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { SUPPLY_SHORT_BELOW, WEEK_PLAN, WEEK_RESEARCH } from "@/lib/config/constants";
import { stoppedOnCeiling } from "@/lib/scan/market-floor";
import { choose, liveTwinsOf } from "./choose";
import { firstOpenDay, loadRanking, subjectsHeld, topTensFor, writableDays, type RankLoad } from "./rank/open";
import { assessReadiness } from "./readiness";
import { supplyTag } from "./client";
import type { PlanEntry } from "./port";
import { readOpportunity, type OpportunityRow } from "./row";
import type { OwnLivePage } from "./refresh";
import { opportunityStore } from "./store";
import type { Opportunity } from "./types";
import type { ResearchRead } from "@/lib/generate/standard";
import { addDays, daysToNextMonday, mondayOf } from "@/lib/scan/weekly/week";

interface RankAsk { now: Date; from?: string; record?: boolean; keepLater?: boolean; keepDates?: boolean; days?: number }

/** What holds a question against a second page: our live pages, and the free page its buyer put on their own website. */
async function holdingPages(siteId: string, read?: RankLoad["live"]): Promise<readonly OwnLivePage[]> {
  const store = opportunityStore(), [ours, theirs] = await Promise.all([read ?? store.refreshPages(siteId), store.freePageLive?.(siteId)]);
  return theirs == null ? ours : [...ours, theirs];
}

/** `rankedOnce`; a new week that only topics still waiting for their fit could fill takes them, so a changed market never empties it. */
async function ranked(siteId: string, a: RankAsk): Promise<RankedWeek> {
  const week = await rankedOnce(siteId, a);
  return week.waiting > 0 && week.opens && week.order.committed.length === 0 ? rankedOnce(siteId, { ...a, unscored: true }) : week;
}

/** The week's one readiness check, after its verdicts and refreshes, then its ranking: a day is planned only from a
 *  ready row, and `best` is the `WEEK_RESEARCH.rowsMax` rows whose research the commit reads. */
async function rankedOnce(siteId: string, a: RankAsk & { unscored?: true }) {
  // On demand, the week starts at the date being written; on Monday, at the first date with no page.
  const store = opportunityStore(), from = a.from ?? firstOpenDay(await store.draftedPages(siteId, 1), a.now, await store.siteZone(siteId));
  const planned = await store.plannedRows(siteId), committed = a.keepDates ? planned : [], held = new Set(committed.map((r) => r.id));
  // A re-plan leaves the committed week's readiness as the pass read it: only rows outside it are checked again.
  const only = a.keepDates ? new Set((await store.openRankable(siteId)).flatMap((r) => (held.has(r.id) ? [] : [r.id]))) : undefined;
  // A recommit fills its own date and the spares: the days after it stay as committed.
  const kept = a.keepLater ? planned.filter((r) => r.planned_for != null && r.planned_for > from) : [], later = new Set(kept.map((r) => r.id));
  const { waiting } = await assessReadiness(siteId, { at: a.now, now: a.now, ...(only === undefined ? {} : { only }), ...(a.unscored ? {} : { scoredBut: later }) });
  // SPEC §5: only a site's very first commit, with no plan and no Monday pass, carries the search its free page was written for.
  const monday = await store.weeklyCommit(siteId), first = monday === null && planned.length === 0, carry = first ? ((await store.freePageSearch?.(siteId)) ?? undefined) : undefined;
  // Before the first weekly pass, the dated days stop where that Monday's pass opens the next week: a Wednesday 5, a Monday 7.
  const days = a.days ?? (a.keepLater ? 1 : monday === null ? daysToNextMonday(from) : WEEK_PLAN.days);
  // A week is over from the Monday after its first date, whether or not that Monday's pass committed the next one.
  const start = planned.flatMap((r) => r.planned_for ?? []).sort()[0], over = start === undefined || mondayOf(from) > start;
  const top = Math.max(0, ...kept.map((r) => r.plan_place ?? 0));
  const load = await loadRanking(siteId, a.now, undefined, a.record === true), live = await holdingPages(siteId, load.live).catch(() => load.live ?? []), free = (r: OpportunityRow) => !later.has(r.id);
  const keep = a.keepDates ? new Map(committed.flatMap((r) => (r.planned_for != null && r.planned_for >= from ? [[r.id, r.planned_for] as const] : []))) : undefined;
  const verdicts = new Map(committed.flatMap((r) => (r.plan_reason?.research == null ? [] : [[r.id, { writeAs: r.plan_write_as ?? null, reason: r.plan_reason }] as const])));
  const input = { ...load, live, rows: load.rows.filter(free), subjects: subjectsHeld(kept, load.subjects), at: a.now, from, days, ...(keep === undefined ? {} : { keep }), ...(verdicts.size === 0 ? {} : { verdicts }), ...(carry === undefined ? {} : { carry }) };
  const order = choose(input), best = new Set([...order.committed, ...order.rejected.filter((r) => r.reason === "after_the_week")].slice(0, WEEK_RESEARCH.rowsMax).map((r) => r.opportunityId));
  return { input, order, best: [...best].flatMap((id) => input.rows.filter((r) => r.id === id)), later, top, from, days, first, waiting, opens: a.record === true || over };
}

/** The open ready rows, or those of `rows`, a live page of ours already is, with its search (`liveTwinsOf`), read from stored rows and never ranked. */
export async function liveTwinIds(siteId: string, now: Date, asNew = false, rows?: readonly OpportunityRow[]): Promise<Map<string, string[]>> {
  const store = opportunityStore(), [held, live, market, profile] = await Promise.all([rows ?? store.openRankable(siteId), holdingPages(siteId).catch(() => []), store.marketFor(siteId).then((read) => read.market, () => null), store.profileForSite(siteId)]);
  const ready = held.filter((row) => row.status === "open" && row.ready), topTens = await store.topTens([...new Set([...ready.map((row) => row.scan_id), ...live.map((page) => page.row.scanId)])]);
  return liveTwinsOf({ rows: ready, live, market, profile, topTens, at: now }, asNew);
}

/** A date's page as its day reads it, never planned: its row (a fix an earlier plan dated is none), else the first spare, less a live page's twin, whose date the next spare or the recommit takes, and less what the attempt already `tried`. */
export async function plannedTopic(siteId: string, date: string, now: Date = new Date(), tried: readonly string[] = []): Promise<{ open: OpportunityRow[]; topic: Opportunity | null }> {
  const held = await opportunityStore().plannedRows(siteId), twins = await liveTwinIds(siteId, now, true, held);
  const open = held.filter((row) => row.status === "open" && row.ready && row.family !== "fix" && !twins.has(row.id)), left = open.filter((each) => !tried.includes(each.id)), row = left.find((r) => r.planned_for === date) ?? left.find((r) => r.planned_for == null);
  return { open, topic: row === undefined ? null : readOpportunity(row) };
}

type RankedWeek = Awaited<ReturnType<typeof rankedOnce>>;

/** A ranking as a job step's stored JSON carries it, its maps, sets and dates kept, zipped. */
const packed = (week: RankedWeek): string => gzipSync(JSON.stringify(week, function (this: Record<string, unknown>, key, value: unknown) {
  const raw = this[key];
  return raw instanceof Map ? { $map: [...raw] } : raw instanceof Set ? { $set: [...raw] } : raw instanceof Date ? { $date: raw.getTime() } : value;
})).toString("base64");
const unpacked = (ranking: string): RankedWeek => JSON.parse(gunzipSync(Buffer.from(ranking, "base64")).toString(), (_key, value) => (value?.$map ? new Map(value.$map) : value?.$set ? new Set(value.$set) : value?.$date !== undefined ? new Date(value.$date) : value));

/** Monday's one readiness check and ranking: the rows whose research the commit checks, best first, and the ranking it commits from. */
export async function rankWeek(siteId: string, now: Date): Promise<{ rows: OpportunityRow[]; ranking: string }> {
  const week = await ranked(siteId, { now, record: true, days: WEEK_PLAN.days });
  // A job step holds 4 MB, so what grows with the live pages is left out and the commit reads it again.
  return { rows: week.best, ranking: packed({ ...week, input: { ...week.input, live: [], topTens: new Map() } }) };
}

/** `rankWeek`'s ranking once the research is read, minutes later: a row stopped or drafted since is left out, and a date drafted since is not planned again.
 *  Live pages that cannot be read fail the step, which is retried, so no live page's twin is planned. */
async function rankedEarlier(siteId: string, ranking: string, now: Date): Promise<RankedWeek> {
  const store = opportunityStore(), week = unpacked(ranking), [rows, drafted, live, zone] = await Promise.all([store.openRankable(siteId), store.draftedPages(siteId, 1), holdingPages(siteId), store.siteZone(siteId)]);
  const topTens = await topTensFor(week.input.rows, undefined, live.map((page) => page.row.scanId));
  const ids = new Set(rows.map((r) => r.id)), open = (r: OpportunityRow) => ids.has(r.id), from = firstOpenDay(drafted, now, zone);
  return { ...week, from, best: week.best.filter(open), input: { ...week.input, live, topTens, from, rows: week.input.rows.filter(open) } };
}

/** The rows a new site's first week checks the research of, best first. */
export const weekCandidates = async (siteId: string, now: Date): Promise<OpportunityRow[]> => (await ranked(siteId, { now })).best;

/** Commits and returns the site's week, from `from` where it is given; what is chosen is `choose`'s. `research` is the
 *  row checks the Monday job already made; a best row it lacks is read from the cache. `ranking` is `rankWeek`'s, never ranked again. */
export async function planWeek(siteId: string, a: { now?: Date; from?: string; keepLater?: boolean; keepDates?: boolean; days?: number; ranking?: string; research?: ReadonlyMap<string, ResearchRead | null> } = {}): Promise<readonly PlanEntry[] & { from: string; days: number; rejected: Record<string, { n: number; ids?: string[] }> }> {
  const now = a.now ?? new Date(), store = opportunityStore();
  const { input, order, best, later, top, from, days, first, waiting } = await (a.ranking === undefined ? ranked(siteId, { ...a, now }) : rankedEarlier(siteId, a.ranking, now));
  // The ranking's best rows are then ordered by what research the cache holds for them.
  const unread = best.filter((r) => !a.research?.has(r.id) && !input.verdicts?.has(r.id)), held = store.researchHeld === undefined || unread.length === 0 ? new Map() : await store.researchHeld(siteId, unread, now);
  const choice = store.researchHeld === undefined && a.research === undefined && input.verdicts === undefined ? order : choose({ ...input, research: new Map([...held, ...(a.research ?? [])]) });
  // The day keeps place 0, which no later row holds; the spares follow the kept rows so no two rows share a place.
  const entries = choice.committed.map((e) => (e.plannedFor === null ? { ...e, place: top + e.place } : e)), rejected: Record<string, { n: number; ids?: string[] }> = {};
  for (const r of choice.rejected) { const tally = (rejected[r.reason] ??= r.reason === "after_the_week" ? { n: 0 } : { n: 0, ids: [] }); tally.n++; tally.ids?.push(r.opportunityId); }
  // A day with only waiting topics left keeps the week's record, so the next day is not taken for a new week.
  if (entries.length > 0 || waiting === 0) await store.commitPlan(siteId, entries, a.keepLater ? from : undefined);
  console.log(JSON.stringify({ event: "week_planned", siteId, from, days: Math.min(entries.length, days), spares: Math.max(0, entries.length - days), kept: later.size, rejected, ...(first ? { carried: choice.carried ?? { reason: "no_card" } } : {}) }));
  return Object.assign(entries, { from, days, rejected });
}

/** A new site's first week, committed when setup's pass ends so Plan shows it before the first evening, filled by the
 *  `research` checks as Monday's is. Only where the site has no commit yet: a week the first draft committed stands. */
export async function planFirstWeek(siteId: string, now: Date = new Date(), research?: ReadonlyMap<string, ResearchRead | null>): Promise<readonly PlanEntry[]> {
  if ((await opportunityStore().plannedRows(siteId)).length > 0) return [];
  return planWeek(siteId, { now, ...(research === undefined ? {} : { research }) });
}

/** The page a date's run writes: its planned row where it still stands, else the next spare; nothing ranks here. A date
 *  no commit covers is committed from the date; one whose slot and spares are used up while ready rows wait commits its
 *  own date and spares, once. One the attempt `tried` is passed over. `null` where nothing left can be written. */
export async function pageForDay(siteId: string, date: string, now: Date = new Date(), tried: readonly string[] = []): Promise<Opportunity | null> {
  const store = opportunityStore(), held = await store.plannedRows(siteId);
  if (!held.some((row) => row.planned_for != null && row.planned_for >= date)) {
    await planWeek(siteId, { now, from: date });
  } else {
    // The 0¢ evening check, on the week's rows alone.
    await assessReadiness(siteId, { at: now, now, only: new Set(held.map((row) => row.id)) });
  }
  const { open, topic } = await plannedTopic(siteId, date, now, tried);
  if (topic !== null) return topic;
  const waiting = (await store.countUnused(siteId)) - open.length;
  if (waiting <= 0 || !(await store.claimRecommit(siteId, date))) return null;
  await planWeek(siteId, { now, from: date, keepLater: true });
  return (await plannedTopic(siteId, date, now, tried)).topic;
}

/** The committed week as the digest, the calendar and the daily job read it: the open dated rows, by date, and the open
 *  spares, by place. `week` is the Monday the days are kept to; absent, the whole commit, which is the current week. */
export async function committedWeek(siteId: string, week?: string): Promise<{ days: readonly { date: string; opportunity: Opportunity }[]; spares: readonly Opportunity[] }> {
  const store = opportunityStore();
  const rows = (await store.plannedRows(siteId)).filter((row) => row.status === "open");
  const end = week === undefined ? null : addDays(week, 7);
  const inWeek = (date: string) => week === undefined || (date >= week && date < end!);
  return {
    days: rows.flatMap((row) => (row.planned_for == null || !inWeek(row.planned_for) ? [] : [{ date: row.planned_for, opportunity: readOpportunity(row) }])),
    spares: rows.filter((row) => row.planned_for == null).map(readOpportunity),
  };
}

/** The first date the committed week holds, written or not: the day the pass chose it; `null` before the first commit. */
export async function weekChosenOn(siteId: string): Promise<string | null> {
  const dates = (await opportunityStore().plannedRows(siteId)).flatMap((row) => (row.planned_for == null ? [] : [row.planned_for]));
  return dates.length === 0 ? null : dates.reduce((a, b) => (a < b ? a : b));
}

// Supply, as Overview and Plan state it; never a target (SPEC §14 guardrail 1). Derived from the rows and stored
// nowhere; a screen's copy is held at most 5 minutes and cleared by any opportunity write.

export interface Depth {
  /** Days of pages: writable days up to `PLAN_DEPTH`. */
  unused: number;
  /** Set only while `unused` is 0, so a stale date is never read as live. */
  exhaustedSince: Date | null;
}

/** Held per site, as nav prefetch renders several screens at once; not `held` in the demo, whose daily copy the tag would clear on every write. */
export async function supplyDepth(siteId: string, held = true): Promise<Depth> {
  // Outside Next (a suite, a script) there is no cache to hold it.
  if (!held || process.env.NEXT_RUNTIME === undefined) return readDepth(siteId);
  const depth = await unstable_cache(readDepth, ["supply-depth"], { tags: [supplyTag(siteId)], revalidate: 300 })(siteId);
  // The cache hands back JSON, so the date is a string again.
  return { ...depth, exhaustedSince: depth.exhaustedSince === null ? null : new Date(depth.exhaustedSince) };
}

async function readDepth(siteId: string): Promise<Depth> {
  const store = opportunityStore();
  if ((await store.countUnused(siteId)) > 0) return { unused: await writableDays(siteId, await liveTwinIds(siteId, new Date())), exhaustedSince: null };
  // Since the last non-Fix status change, else the scan that last looked and found nothing, else no date.
  return { unused: 0, exhaustedSince: (await store.lastStatusChangeAt(siteId)) ?? (await store.latestCompletedScanAt(siteId)) };
}

/** Whether a site with no supply ever had a market to use up: its report asked questions and it held a non-Fix row. */
export async function supplyMeasured(siteId: string): Promise<boolean> {
  const store = opportunityStore();
  const [report, lastChange] = await Promise.all([store.currentReport(siteId, ["questions"]), store.lastStatusChangeAt(siteId)]);
  const questions = report?.questions;
  return questions !== undefined && questions.kind !== "unmeasured" && questions.value.length > 0 && lastChange !== null;
}

/** What a site's zero supply is: `measured` — a market used up; `unmeasured` — never measured;
 * `measuring` — a ceiling stopped the pass, so it is being measured again. */
export type SupplyState = "measured" | "unmeasured" | "measuring";

export async function supplyState(siteId: string): Promise<SupplyState> {
  const report = await opportunityStore().currentReport(siteId, ["stoppedReason"]);
  if (report !== null && stoppedOnCeiling(report.stoppedReason)) return "measuring";
  return (await supplyMeasured(siteId)) ? "measured" : "unmeasured";
}

/** At most one statement of supply: `exhausted` > `short`; the lines are the copy registry's. */
export type SupplyNotice =
  | { kind: "exhausted"; days: 0; since: Date | null }
  /** 1..SUPPLY_SHORT_BELOW-1 */
  | { kind: "short"; days: number };

export async function supplyNotice(a: {
  siteId: string;
  /** The depth the caller already read, which is not read again. */
  depth?: Depth;
}): Promise<SupplyNotice | null> {
  const { unused, exhaustedSince } = a.depth ?? (await supplyDepth(a.siteId));
  if (unused === 0) return { kind: "exhausted", days: 0, since: exhaustedSince };
  if (unused < SUPPLY_SHORT_BELOW) return { kind: "short", days: unused };
  return null;
}

/** The week's one statement of supply, on This week and in the Monday mail: an exhausted count over a market still being measured, or never measured, says so. */
export async function weekSupply(siteId: string, depth?: Depth, unread: (error: unknown) => null = () => null): Promise<SupplyNotice | { kind: "measuring" } | { kind: "unmeasured" } | null> {
  const notice = await supplyNotice({ siteId, ...(depth === undefined ? {} : { depth }) }), state = notice?.kind === "exhausted" ? await supplyState(siteId).catch(unread) : "measured";
  return state === null ? null : state === "measured" ? notice : { kind: state };
}
