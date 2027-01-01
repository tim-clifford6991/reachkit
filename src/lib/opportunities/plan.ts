// SPEC §7 *The week is committed on Monday*: the week a pass commits from stored rows, and the page a date's run writes.
import { unstable_cache } from "next/cache";
import { PLAN_DEPTH, SUPPLY_SHORT_BELOW, WEEK_PLAN, WEEK_RESEARCH } from "@/lib/config/constants";
import { stoppedOnCeiling } from "@/lib/scan/market-floor";
import { choose } from "./choose";
import { assessReadiness } from "./readiness";
import { supplyTag } from "./client";
import type { DraftedPage, PlanEntry } from "./port";
import { readOpportunity, type OpportunityRow } from "./row";
import { opportunityStore } from "./store";
import type { Opportunity } from "./types";
import type { ResearchRead } from "@/lib/generate/standard";
import { addDays, daysToNextMonday, localDay } from "@/lib/scan/weekly/week";

interface RankAsk { now: Date; from?: string; keepLater?: boolean; days?: number }

/** The first date the week plans: the day after the latest drafted date or the one it names, never before `at`'s own in the site's `zone`. */
export function firstOpenDay(drafted: readonly DraftedPage[], at: Date, zone: string): string {
  return [localDay(at, zone), ...drafted.flatMap((page) => [addDays(page.date, 1), page.nextFrom ?? ""])].sort().at(-1)!;
}

/** The site's one readiness check, then its topics in the judgement's order: a day is planned only from a ready row, and
 *  `best` is the `WEEK_RESEARCH.rowsMax` rows whose research the commit reads. */
async function ranked(siteId: string, a: RankAsk) {
  // On demand, the week starts at the date being written; on Monday, at the first date with no page.
  const store = opportunityStore(), from = a.from ?? firstOpenDay(await store.draftedPages(siteId, 1), a.now, await store.siteZone(siteId));
  const planned = await store.plannedRows(siteId);
  // A recommit fills its own date and the spares: the days after it stay as committed.
  const kept = a.keepLater ? planned.filter((r) => r.planned_for != null && r.planned_for > from) : [], later = new Set(kept.map((r) => r.id));
  await assessReadiness(siteId, { at: a.now, now: a.now });
  // SPEC §5: only a site's very first commit, with no plan and no Monday pass, carries the search its free page was written for.
  const monday = await store.weeklyCommit(siteId), first = monday === null && planned.length === 0, carry = first ? ((await store.freePageSearch?.(siteId)) ?? undefined) : undefined;
  // Before the first weekly pass, the dated days stop where that Monday's pass opens the next week: a Wednesday 5, a Monday 7.
  const days = a.days ?? (a.keepLater ? 1 : monday === null ? daysToNextMonday(from) : WEEK_PLAN.days);
  const rows = (await store.openRankable(siteId)).filter((r) => !later.has(r.id));
  const input = { rows, at: a.now, from, days, ...(carry === undefined ? {} : { carry }) };
  const order = choose(input), best = new Set([...order.committed, ...order.rejected.filter((r) => r.reason === "after_the_week")].slice(0, WEEK_RESEARCH.rowsMax).map((r) => r.opportunityId));
  return { input, order, best: [...best].flatMap((id) => rows.filter((r) => r.id === id)), later, top: Math.max(0, ...kept.map((r) => r.plan_place ?? 0)), from, days, first };
}

/** A date's page as its day reads it, never planned: its row (a fix an earlier plan dated is none), else the first spare, less what the attempt already `tried`. */
export async function plannedTopic(siteId: string, date: string, tried: readonly string[] = []): Promise<{ open: OpportunityRow[]; topic: Opportunity | null }> {
  const held = await opportunityStore().plannedRows(siteId);
  const open = held.filter((row) => row.status === "open" && row.ready && row.family !== "fix"), left = open.filter((each) => !tried.includes(each.id)), row = left.find((r) => r.planned_for === date) ?? left.find((r) => r.planned_for == null);
  return { open, topic: row === undefined ? null : readOpportunity(row) };
}

/** The rows whose research the week's commit checks, best first. */
export const weekCandidates = async (siteId: string, now: Date, days?: number): Promise<OpportunityRow[]> => (await ranked(siteId, { now, ...(days === undefined ? {} : { days }) })).best;

/** Commits and returns the site's week, from `from` where it is given; what is chosen is `choose`'s. `research` is the
 *  row checks the Monday job already made; a best row it lacks is read from the cache. */
export async function planWeek(siteId: string, a: { now?: Date; from?: string; keepLater?: boolean; days?: number; research?: ReadonlyMap<string, ResearchRead | null> } = {}): Promise<readonly PlanEntry[] & { from: string; days: number; rejected: Record<string, { n: number; ids?: string[] }> }> {
  const now = a.now ?? new Date(), store = opportunityStore();
  const { input, order, best, later, top, from, days, first } = await ranked(siteId, { ...a, now });
  // The best rows are then ordered by what research the cache holds for them.
  const unread = best.filter((r) => !a.research?.has(r.id)), held = store.researchHeld === undefined || unread.length === 0 ? new Map() : await store.researchHeld(siteId, unread, now);
  const choice = store.researchHeld === undefined && a.research === undefined ? order : choose({ ...input, research: new Map([...held, ...(a.research ?? [])]) });
  // The day keeps place 0, which no later row holds; the spares follow the kept rows so no two rows share a place.
  const entries = choice.committed.map((e) => (e.plannedFor === null ? { ...e, place: top + e.place } : e)), rejected: Record<string, { n: number; ids?: string[] }> = {};
  for (const r of choice.rejected) { const tally = (rejected[r.reason] ??= r.reason === "after_the_week" ? { n: 0 } : { n: 0, ids: [] }); tally.n++; tally.ids?.push(r.opportunityId); }
  await store.commitPlan(siteId, entries, a.keepLater ? from : undefined);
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
  const { open, topic } = await plannedTopic(siteId, date, tried);
  if (topic !== null) return topic;
  const waiting = (await store.countUnused(siteId)) - open.length;
  if (waiting <= 0 || !(await store.claimRecommit(siteId, date))) return null;
  await planWeek(siteId, { now, from: date, keepLater: true });
  return (await plannedTopic(siteId, date, tried)).topic;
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
  /** Days of pages: ready topics up to `PLAN_DEPTH`. */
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
  const ready = (await store.openRankable(siteId)).filter((row) => row.ready).length;
  if (ready > 0) return { unused: Math.min(ready, PLAN_DEPTH), exhaustedSince: null };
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
 * `measuring` — a ceiling stopped the pass, or topics wait that nobody has judged. */
export type SupplyState = "measured" | "unmeasured" | "measuring";

export async function supplyState(siteId: string): Promise<SupplyState> {
  const report = await opportunityStore().currentReport(siteId, ["stoppedReason"]);
  if (report !== null && stoppedOnCeiling(report.stoppedReason)) return "measuring";
  if ((await opportunityStore().openRankable(siteId)).some((row) => row.unready_reason === "not_assessed")) return "measuring";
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
