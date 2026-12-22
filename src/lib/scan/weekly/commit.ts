// SPEC §7 *The week is committed on Monday*: the Monday job's judge and commit steps, either side of the research steps
// (`src/lib/generate/research-queue.ts`), and the record of what the week was short of. A new site's first week is
// researched and recorded the same way (SPEC §5).
import { RESEARCH_COLLECT, WEEK_PLAN } from "@/lib/config/constants";
import type { Checks, WeekRow } from "@/lib/generate/research-queue";
import { judgeWeek, planWeek } from "@/lib/opportunities";
import { weekCandidates } from "@/lib/opportunities/plan";
import type { OpportunityRow } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import type { PlanReason } from "@/lib/opportunities/types";
import { claimOpsEvent, opsEventRead, replaceOpsEvent, type WeekResearch } from "@/lib/ops/events";
import { titleWeek } from "./titles";
import { addDays, daysToNextMonday } from "./week";

const weekRows = (rows: readonly OpportunityRow[]): WeekRow[] => rows.map((row) => ({ id: row.id, target_query: row.target_query }));

/** What the pass's top-up offered, offered from searches it bought, and wrote as rows, from the pass's stored supply row; `null` where none is stored. */
async function topUpOf(siteId: string, scanId: string | undefined): Promise<{ offered: number; bought: number; kept: number } | null> {
  if (scanId === undefined) return null;
  const record = (await opsEventRead("supply_pass", siteId, scanId))?.topUp;
  if (record === undefined) return null;
  const sources = Object.values(record.sources);
  return { offered: sources.reduce((n, s) => n + s.offered, 0), bought: record.sources[2].offered, kept: sources.reduce((n, s) => n + s.added, 0) };
}

/** The week's events as topics, and its verdicts, then the `WEEK_RESEARCH.rowsMax` best-ranked writable rows the commit checks. */
export async function judgeWeekRows(a: { siteId: string; scanId?: string; weekStart: string; now: Date }): Promise<WeekRow[]> {
  if (a.scanId !== undefined) await (await import("@/lib/hot/offer")).offerHotTopics({ siteId: a.siteId, scanId: a.scanId, now: a.now });
  await judgeWeek({ siteId: a.siteId, week: a.weekStart });
  return weekRows(await weekCandidates(a.siteId, a.now));
}

/** A new site's best rows, their own target SERPs posted on the normal queue right after derive; none once a week is committed. */
export async function postFirstWeek(a: { siteId: string; scanId: string; now: Date }): Promise<WeekRow[]> {
  if ((await opportunityStore().plannedRows(a.siteId)).length > 0) return [];
  const rows = weekRows(await weekCandidates(a.siteId, a.now));
  const { askWeekResearch } = await import("@/lib/generate/research-queue");
  await askWeekResearch({ ...a, rows, waitMs: RESEARCH_COLLECT.askMs });
  return rows;
}

/** Commits the week from the checks, then records once per site and week what it was short of (SPEC §7); a re-run's commit holds the week, so its record replaces the one held. */
export async function commitWeek(a: { siteId: string; scanId?: string; weekStart: string; now: Date; rows: readonly WeekRow[]; checks: Checks; again?: boolean }): Promise<void> {
  // The pass plans a full week from its first unwritten date, and records the span it planned.
  const week = await planWeek(a.siteId, { now: a.now, record: true, days: WEEK_PLAN.days, research: new Map(a.checks) });
  await titleWeek(a.siteId, a.scanId);
  await recordWeek(a, week, { from: week.from, days: week.days });
}

/** The first week's record, from the rows committed, whichever commit made it: the first draft's from its own date, or
 *  `planFirstWeek`. */
export async function recordFirstWeek(a: { siteId: string; now: Date; rows: readonly WeekRow[]; checks: Checks }): Promise<void> {
  if (a.rows.length === 0) return;
  const held = await opportunityStore().plannedRows(a.siteId);
  const week = held.map((row) => ({ opportunityId: row.id, plannedFor: row.planned_for ?? null, reason: row.plan_reason ?? {} }));
  // The first week runs to the first Monday from its first date: a Wednesday 5 days, a Monday 7.
  const first = week.flatMap((entry) => entry.plannedFor ?? []).sort()[0], days = first === undefined ? WEEK_PLAN.days : daysToNextMonday(first);
  await recordWeek({ ...a, weekStart: a.now.toISOString().slice(0, 10) }, week, { from: first ?? a.now.toISOString().slice(0, 10), days });
}

async function recordWeek(a: { siteId: string; scanId?: string; weekStart: string; again?: boolean; rows: readonly WeekRow[]; checks: Checks }, week: readonly { opportunityId: string; plannedFor: string | null; reason: Pick<PlanReason, "research"> }[], span: { from: string; days: number }): Promise<void> {
  const marks = week.flatMap((entry) => entry.reason.research ?? []);
  const count = (state: string) => marks.filter((mark) => mark.state === state).length;
  const short: Record<string, number> = {};
  for (const part of marks.flatMap((mark) => (mark.state === "short" ? (mark.short ?? []) : []))) short[part] = (short[part] ?? 0) + 1;
  const spares = week.filter((entry) => entry.plannedFor === null);
  const read: WeekResearch = {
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
    uncovered: Array.from({ length: Math.max(0, span.days) }, (_, n) => addDays(span.from, n)).filter((date) => !week.some((entry) => entry.plannedFor === date)).length,
  };
  // The record never holds the week's telling: a write that fails is only logged.
  const kept: Promise<unknown> = a.again === true ? replaceOpsEvent("week_research", a.siteId, a.weekStart, read) : claimOpsEvent("week_research", a.siteId, a.weekStart, read);
  await kept.catch((error: unknown) => console.warn(JSON.stringify({ event: "week_research_unrecorded", siteId: a.siteId, error: String(error).slice(0, 200) })));
}
