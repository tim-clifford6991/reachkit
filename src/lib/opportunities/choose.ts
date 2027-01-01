// SPEC §7: the week a pass commits, from stored rows alone and pure: the order the one judgement gave (`judge.ts`), then what
// each topic's research holds. Nothing here judges a topic.
import { WEEK_PLAN, WEEK_RESEARCH } from "@/lib/config/constants";
import { meetsStandard, mustShowDemand, typeTheResearchFills, type ResearchRead } from "@/lib/generate/standard";
import { hotResearch, timelyFirst, timelyReason } from "@/lib/hot/timely";
import { addDays } from "@/lib/scan/weekly/week";
import { queryKey } from "./cluster";
import { measuredVolume } from "./intent";
import type { PlanEntry } from "./port";
import { readOpportunity, type OpportunityRow } from "./row";
import { PLAN_WRITE_AS, type Opportunity, type Ranked } from "./types";

export interface ChooseInput {
  rows: readonly OpportunityRow[];
  at: Date;
  /** The first date the week writes, `YYYY-MM-DD`. */
  from: string;
  days?: number; // dated days the week holds, `WEEK_PLAN.days` where absent
  /** The cached research of the best-ranked rows; absent, the order is the judgement's. */
  research?: ReadonlyMap<string, ResearchRead | null>;
  /** SPEC §5: the search a site's free page was written for, on its first commit: its ready new page takes the first open date. */
  carry?: string;
}

export interface Choice {
  committed: PlanEntry[];
  rejected: { opportunityId: string; reason: "unready" | "after_the_week" | "short"; short?: string[] }[];
  carried?: { opportunityId: string } | { reason: string };
}

const TIERS = ["met", "at_margin", "queued", "short"] as const;

/** The judgement's order, the newest first: one judged before it was stored comes after, by its fit, its searches and its age, and an update of a live page last. */
function byJudgement(a: Opportunity, b: Opportunity): number {
  const key = (o: Opportunity) => [Number(o.family === "improve"), -(o.evidence.choice?.at.getTime() ?? 0), o.evidence.choice?.rank ?? 0, -(o.businessFit ?? 0), -(measuredVolume(o.volume) ?? -1), o.createdAt.getTime()];
  const [x, y] = [key(a), key(b)], n = x.findIndex((value, i) => value !== y[i]);
  return n >= 0 ? x[n]! - y[n]! : a.id < b.id ? -1 : 1;
}

export function choose(input: ChooseInput): Choice {
  const rows = input.rows.map(readOpportunity), ready = rows.filter((o) => o.ready).sort(byJudgement);
  const lead = input.carry === undefined ? undefined : carriedRow([...ready, ...rows.filter((o) => o.family !== "fix")], input.carry);
  const ranked = byResearch((lead?.ready ? [lead, ...ready.filter((o) => o !== lead)] : ready).map((o) => ({ o, entry: { opportunityId: o.id, reason: { reader: o.evidence.choice?.reader, adds: o.evidence.choice?.adds, ...timelyReason(o, input.at) } } })), input);
  const carried = ranked.find((entry) => entry.opportunityId === lead?.id);
  const why = lead === undefined ? "not_a_candidate" : lead.family === "improve" ? "improve" : carried === undefined ? "unready" : carried.reason.research?.state === "short" ? "short" : null;
  // A row it cannot lift leaves the week exactly as without it: readiness and the standard win.
  if (input.carry !== undefined && why !== null) return { ...choose({ ...input, carry: undefined }), carried: { reason: why } };
  const dates = Array.from({ length: input.days ?? WEEK_PLAN.days }, (_, place) => addDays(input.from, place));
  const lift = carried === undefined ? [] : [carried], rest = ranked.filter((entry) => entry !== carried), dated = [...lift, ...timelyFirst(rest.splice(0, dates.length - lift.length))], week = [...dates.map(() => dated.shift()), ...rest.splice(0, WEEK_PLAN.spares)];
  return {
    committed: week.flatMap((entry, place) => (entry === undefined ? [] : [{ opportunityId: entry.opportunityId, place, plannedFor: dates[place] ?? null, writeAs: entry.writeAs ?? null, reason: entry.reason }])),
    rejected: [
      ...rows.flatMap((o) => (o.ready ? [] : [{ opportunityId: o.id, reason: "unready" as const }])),
      ...rest.map((entry) => ({ opportunityId: entry.opportunityId, ...(entry.reason.research?.state === "short" ? { reason: "short" as const, short: entry.reason.research.short ?? [] } : { reason: "after_the_week" as const }) })),
    ],
    ...(carried === undefined ? {} : { carried: { opportunityId: carried.opportunityId } }),
  };
}

/** SPEC §7: the best-ranked rows in `TIERS` order of what their research holds, the judgement's order inside each, each typed by
 *  what its research fills and storing that type where it is filled; a type with no pass mark at the commit is queued. */
function byResearch(ranked: readonly { o: Opportunity; entry: Ranked }[], input: ChooseInput): Ranked[] {
  const all = ranked.map(({ entry }) => entry);
  if (input.research === undefined) return all;
  const head = ranked.slice(0, WEEK_RESEARCH.rowsMax).map(({ o, entry }): Ranked => {
    const read = input.research!.get(o.id), type = typeTheResearchFills(o, read ?? null);
    const hot = hotResearch(o), standard = hot?.standard ?? (read === undefined || type === null ? { parts: [], met: true, pending: false } : meetsStandard({ type, read, demand: mustShowDemand(o, type) }));
    // The margin is the commit's alone: the draft and the rules hold a page to the pass mark.
    const roomy = standard.parts.every((part) => part.part !== "sources" || part.have! - part.need >= WEEK_RESEARCH.margin);
    const state = standard.pending || "unchecked" in standard ? "queued" : !standard.met ? "short" : roomy ? "met" : "at_margin";
    const words = standard.parts.find((part) => part.part === "words")?.have ?? null;
    const filled = read != null && standard.met && PLAN_WRITE_AS.find((each) => each === type);
    return { ...entry, ...(filled ? { writeAs: filled } : {}), reason: { ...entry.reason, research: { state, ...(hot?.read ?? { R: read?.R ?? null, Q: read?.Q ?? null, F: read?.F ?? null, urls: read?.urls ?? [] }), estWords: words, ...(state === "short" ? { short: standard.parts.filter((part) => part.state === "short").map((part) => part.part) } : {}) } } };
  });
  return [...TIERS.flatMap((state) => head.filter((entry) => entry.reason.research!.state === state)), ...all.slice(WEEK_RESEARCH.rowsMax)];
}

/** SPEC §5: the row a free page's search names, its own target first, else the first that absorbed it. */
export const carriedRow = <T extends Pick<Opportunity, "targetQuery" | "absorbedQueries">>(rows: readonly T[], search: string): T | undefined => rows.find((o) => queryKey(o.targetQuery ?? "") === queryKey(search)) ?? rows.find((o) => o.absorbedQueries.some((q) => queryKey(q) === queryKey(search)));
