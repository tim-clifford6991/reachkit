// SPEC §7 *The week is committed on Monday*: the Monday job's judge and commit steps, either side of the research steps
// (`src/lib/generate/research-queue.ts`), and the record of what the week was short of. A new site's first week is
// researched and recorded the same way (SPEC §5).
import { TIMING, WEEK_PLAN, WEEK_RESEARCH } from "@/lib/config/constants";
import type { Checks, WeekRow } from "@/lib/generate/research-queue";
import { judgeWeek, planWeek } from "@/lib/opportunities";
import { weekCandidates } from "@/lib/opportunities/plan";
import { firstOpenDay } from "@/lib/opportunities/rank/open";
import { opportunityStore, type OpportunityRow } from "@/lib/opportunities/store";
import type { PlanReason } from "@/lib/opportunities/types";
import { claimOpsEvent, opsEventRead, replaceOpsEvent } from "@/lib/ops/events";
import type { TopUpRecord } from "@/lib/opportunities/derive/top-up";
import type { PassStep } from "./first";
import { titleWeek } from "./titles";

interface Week { siteId: string; scanId: string; weekStart: string; now: Date }

const weekRows = (rows: readonly OpportunityRow[]): WeekRow[] => rows.map((row) => ({ id: row.id, target_query: row.target_query }));

/** What the pass's top-up offered, offered from searches it bought, and wrote as rows, from the pass's stored supply row; `null` where none is stored. */
async function topUpOf(siteId: string, scanId: string | undefined): Promise<{ offered: number; bought: number; kept: number } | null> {
  if (scanId === undefined) return null;
  const record = (JSON.parse((await opsEventRead("supply_pass", siteId, scanId)) ?? "{}") as { topUp?: TopUpRecord }).topUp;
  if (record === undefined) return null;
  const sources = Object.values(record.sources);
  return { offered: sources.reduce((n, s) => n + s.offered, 0), bought: record.sources[2].offered, kept: sources.reduce((n, s) => n + s.added, 0) };
}

/** The week's events as topics, and its verdicts, then the `WEEK_RESEARCH.rowsMax` best-ranked writable rows the commit checks. */
async function judgeWeekRows(a: Week): Promise<WeekRow[]> {
  await (await import("@/lib/hot/offer")).offerHotTopics({ siteId: a.siteId, scanId: a.scanId, now: a.now });
  await judgeWeek({ siteId: a.siteId, week: a.weekStart });
  return weekRows(await weekCandidates(a.siteId, a.now));
}

/** The week's one sequence, a Monday's and, with `first`, a new site's: its rows ranked, their own SERPs bought and
 *  their research checked, then the week committed and recorded, and a Monday's titled. A new site's `meanwhile` hides the queue's
 *  minutes and its research never holds the release: a step that fails is logged, and a row still queued is committed so. */
export async function weekSteps(a: Week & { again?: boolean; step: PassStep; first?: { from: () => Promise<string | undefined>; meanwhile: () => Promise<unknown> } }): Promise<void> {
  const { askWeekResearch, checkWeekResearch, COLLECT } = await import("@/lib/generate/research-queue");
  const { step, first, again, ...week } = a, named = (what: string) => (first === undefined ? `${what}-${a.siteId}` : `first-week-${what}`);
  const held = <T>(or: T, body: () => Promise<T>) => (first === undefined ? body() : body().catch((error: unknown) => (console.warn(JSON.stringify({ event: "first_week_failed", siteId: a.siteId, detail: String(error) })), or)));
  const rows = await step(named("judge"), () => held([], () => (first === undefined ? judgeWeekRows(week) : firstWeekRows(week)))), at = (n: number) => rows.slice(n * WEEK_RESEARCH.batch, (n + 1) * WEEK_RESEARCH.batch);
  let left = await step(named("research-post"), () => held(0, () => askWeekResearch({ ...week, rows, waitMs: COLLECT.askMs })));
  await first?.meanwhile();
  for (let n = 1; first === undefined && left > 0 && n <= TIMING.weeklyCollectRounds; n++) left = await step(`${named("research-collect")}-${n}`, () => askWeekResearch({ ...week, rows, waitMs: COLLECT.stepMs }));
  const checks: [...Checks] = [];
  for (let n = 0; at(n).length > 0; n++) checks.push(...(await step(`${named("research-check")}-${n}`, () => held([], () => checkWeekResearch({ ...week, rows: at(n) })))));
  await step(named("commit"), () => held(null, async () => (await commitWeek({ ...week, rows, checks, again: again === true, ...(first === undefined ? {} : { first: { from: await first.from() } }) }), null)));
}

/** A new site's best rows; none once a week is committed. */
const firstWeekRows = async (a: Week): Promise<WeekRow[]> => ((await opportunityStore().plannedRows(a.siteId)).length > 0 ? [] : weekRows(await weekCandidates(a.siteId, a.now)));

/** Commits the week from the checks, then records once per site and week what it was short of (SPEC §7); a re-run's commit holds the week, so its record replaces the one held.
 *  A `first` week starts on the date its first draft is written for and runs to the first Monday; one already committed stands. */
async function commitWeek(a: Week & { rows: readonly WeekRow[]; checks: Checks; again: boolean; first?: { from: string | undefined } }): Promise<void> {
  const store = opportunityStore();
  if (a.first === undefined || (await store.plannedRows(a.siteId)).length === 0) {
    const from = a.first?.from === undefined ? undefined : new Date(firstOpenDay(await store.draftedPages(a.siteId, 1), new Date(`${a.first.from}T00:00:00Z`)) * 86_400_000).toISOString().slice(0, 10);
    // The pass plans a full week from its first unwritten date, and records the span it planned.
    const week = await planWeek(a.siteId, { now: a.now, research: new Map(a.checks), ...(a.first === undefined ? { record: true, days: WEEK_PLAN.days } : from === undefined ? {} : { from }) });
    if (a.first === undefined || a.rows.length > 0) await recordWeek(a, week, { from: week.from, days: week.days });
  }
  // A new site's week is titled after its first draft, which is written under derive's title.
  if (a.first === undefined) await titleWeek(a.siteId, a.scanId);
}

async function recordWeek(a: { siteId: string; scanId?: string; weekStart: string; again?: boolean; rows: readonly WeekRow[]; checks: Checks }, week: readonly { opportunityId: string; plannedFor: string | null; reason: Pick<PlanReason, "research"> }[], span: { from: string; days: number }): Promise<void> {
  const marks = week.flatMap((entry) => entry.reason.research ?? []);
  const count = (state: string) => marks.filter((mark) => mark.state === state).length;
  const short: Record<string, number> = {};
  for (const part of marks.flatMap((mark) => (mark.state === "short" ? (mark.short ?? []) : []))) short[part] = (short[part] ?? 0) + 1;
  const spares = week.filter((entry) => entry.plannedFor === null);
  const read = {
    checked: a.checks.length,
    met: count("met"),
    at_margin: count("at_margin"),
    queued: count("queued"),
    short: { rows: count("short"), ...short },
    top_up: await topUpOf(a.siteId, a.scanId).catch(() => null),
    spares_met: spares.filter((entry) => ["met", "at_margin"].includes(entry.reason.research?.state ?? "")).length,
    // Not measured is never met: a spare the commit did not check is counted apart.
    spares_unchecked: spares.filter((entry) => entry.reason.research === undefined).length,
    spares_of: WEEK_PLAN.spares,
    // A date of the span no row is committed to.
    uncovered: Array.from({ length: Math.max(0, span.days) }, (_, n) => new Date(Date.parse(span.from) + n * 86_400_000).toISOString().slice(0, 10)).filter((date) => !week.some((entry) => entry.plannedFor === date)).length,
  };
  // The record never holds the week's telling: a write that fails is only logged.
  await (a.again === true ? replaceOpsEvent : claimOpsEvent)("week_research", a.siteId, a.weekStart, JSON.stringify(read)).catch((error: unknown) => console.warn(JSON.stringify({ event: "week_research_unrecorded", siteId: a.siteId, error: String(error).slice(0, 200) })));
}
