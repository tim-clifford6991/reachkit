// SPEC §7: the week a pass commits, from stored rows alone and pure, so the golden plans can hold it.
import { WEEK_PLAN, WEEK_RESEARCH } from "@/lib/config/constants";
import { meetsStandard, mustShowDemand, typeTheResearchFills, type ResearchRead } from "@/lib/generate/standard";
import { liveQuestion, oneHead, oneQuestion, queryKey, shownFor } from "./cluster";
import { contentTypeOf } from "./content-type";
import { fitGroup, ranksLast } from "./rank/points";
import { eligible, orderRanked, rankingOf, subjectOf, type RankLoad, type Rejection } from "./rank/open";
import { hotResearch, timelyFirst } from "@/lib/hot/timely";
import { addDays } from "@/lib/scan/weekly/week";
import type { PlanEntry } from "./port";
import { readOpportunity } from "./row";
import { OUTSIZED, PLAN_WRITE_AS, type Opportunity, type PointPart, type Ranked } from "./types";

export interface ChooseInput extends RankLoad {
  at: Date;
  /** The first date the week writes, `YYYY-MM-DD`. */
  from: string;
  days?: number; // dated days the week holds, `WEEK_PLAN.days` where absent
  /** The cached research of the best-ranked rows; absent, the order is the ranking's. */
  research?: ReadonlyMap<string, ResearchRead | null>;
  /** The committed week's stored verdicts, which a re-plan keeps for a row `research` does not hold. */
  verdicts?: ReadonlyMap<string, Pick<PlanEntry, "writeAs" | "reason">>;
  /** Committed dates by row: a row the rules still rank keeps its date (a short one does not), and only the other dates are filled. */
  keep?: ReadonlyMap<string, string>;
  /** SPEC §5: the search a site's free page was written for, on its first commit: its ready new page takes the first open date. */
  carry?: string;
}

export interface Choice {
  committed: PlanEntry[];
  rejected: { opportunityId: string; reason: Rejection | "after_the_week" | "same_topic" | "live_twin" | "short"; short?: string[] }[];
  carried?: { opportunityId: string } | { reason: string };
}

const TIERS = ["met", "at_margin", "queued", "short"] as const;

export function choose(input: ChooseInput): Choice {
  // What a live page answers can never be written, so it counts in no subject's or page type's turn.
  const twins = liveTwinsOf(input), ranking = rankingOf({ ...input, rows: input.rows.filter((row) => !twins.has(row.id)) }), placed = orderRanked(ranking.scored);
  const rejected: Choice["rejected"] = [...ranking.rejected, ...[...twins.keys()].map((opportunityId) => ({ opportunityId, reason: "live_twin" as const }))], rows = new Map(input.rows.map((row) => [row.id, readOpportunity(row)]));
  // The carried row ranks first into the duplicate check, so it keeps its topic and a same-topic twin is absorbed into it.
  const lead = input.carry === undefined ? undefined : carriedRow([...new Set([...placed.map((e) => e.opportunityId), ...rows.keys()])].flatMap((id) => rows.get(id) ?? []).filter((o) => o.family !== "fix"), input.carry), at = placed.findIndex((e) => lead !== undefined && e.opportunityId === lead.id && lead.family !== "improve");
  // What its research holds never lifts a topic that ranks last over another.
  const last = (entry: Joined) => { const o = rows.get(entry.opportunityId); return o === undefined ? 0 : ranksLast(o, input); };
  const ranked = byResearch(oneTopicEach(at < 0 ? placed : [placed[at]!, ...placed.filter((_, i) => i !== at)], input, rejected), input).sort((a, b) => last(a) - last(b)), carried = ranked.find((e) => e.opportunityId === lead?.id);
  const why = lead === undefined ? "not_a_candidate" : lead.family === "improve" ? "improve" : carried?.reason.research?.state === "short" ? "short" : (rejected.find((r) => r.opportunityId === lead.id)?.reason ?? (carried === undefined ? "not_a_candidate" : null));
  // A row it cannot lift leaves the week exactly as without it: the duplicate stop and the standard win.
  if (input.carry !== undefined && why !== null) return { ...choose({ ...input, carry: undefined }), carried: { reason: why } };
  const days = input.days ?? WEEK_PLAN.days, dates = Array.from({ length: days }, (_, place) => addDays(input.from, place));
  const kept = (entry: Joined) => dates.includes(input.keep?.get(entry.opportunityId) ?? "") && entry.reason.research?.state !== "short", pinned = new Map(ranked.filter(kept).map((entry) => [input.keep!.get(entry.opportunityId)!, entry]));
  const lift = carried !== undefined && !kept(carried) ? [carried] : [], rest = ranked.filter((entry) => !kept(entry) && !lift.includes(entry)), dated = [...lift, ...timelyFirst(rest.splice(0, dates.length - pinned.size - lift.length))], week = [...dates.map((date) => pinned.get(date) ?? dated.shift()), ...rest.splice(0, WEEK_PLAN.spares)];
  return {
    committed: week.flatMap((entry, place) => (entry === undefined ? [] : [{ opportunityId: entry.opportunityId, place, plannedFor: dates[place] ?? null, writeAs: entry.writeAs ?? null, reason: entry.reason, ...(entry.set === undefined ? {} : { set: entry.set }) }])),
    rejected: [...rejected, ...rest.map((entry) => ({ opportunityId: entry.opportunityId, ...(entry.reason.research?.state === "short" ? { reason: "short" as const, short: entry.reason.research.short ?? [] } : { reason: "after_the_week" as const }) }))],
    ...(carried === undefined ? {} : { carried: { opportunityId: carried.opportunityId } }),
  };
}

/** SPEC §7: the best-ranked rows in `TIERS` order of what their research holds, rank order inside each, each typed by
 *  what its research fills and storing that type where it is filled; a type with no pass mark at the commit is queued. */
function byResearch(ranked: Joined[], input: ChooseInput): Joined[] {
  const rows = new Map(input.rows.map((row) => [row.id, readOpportunity(row)]));
  const stored = (entry: Joined, kept = input.research!.has(entry.opportunityId) ? undefined : input.verdicts?.get(entry.opportunityId)): Joined | undefined => (kept?.reason.research == null ? undefined : { ...entry, ...(kept.writeAs == null ? {} : { writeAs: kept.writeAs }), reason: { ...entry.reason, research: kept.reason.research } });
  const all = inTurn(ranked, rows, input);
  if (input.research === undefined) return all;
  const head = all.slice(0, WEEK_RESEARCH.rowsMax).map((entry): Joined => {
    if (stored(entry) !== undefined) return stored(entry)!;
    const o = rows.get(entry.opportunityId), read = input.research!.get(entry.opportunityId);
    const type = entry.set?.type === undefined && o !== undefined ? typeTheResearchFills(o, read ?? null) : null;
    const hot = o === undefined ? null : hotResearch(o), standard = hot?.standard ?? (read === undefined || type === null ? { parts: [], met: true, pending: false } : meetsStandard({ type, read, demand: mustShowDemand(o!, type) }));
    // The margin is the commit's alone: the draft and the rules hold a page to the pass mark.
    const roomy = standard.parts.every((part) => part.part !== "sources" || part.have! - part.need >= WEEK_RESEARCH.margin);
    const state = standard.pending || "unchecked" in standard ? "queued" : !standard.met ? "short" : roomy ? "met" : "at_margin";
    const words = standard.parts.find((part) => part.part === "words")?.have ?? null;
    const filled = read != null && standard.met && PLAN_WRITE_AS.find((each) => each === type);
    return { ...entry, ...(filled ? { writeAs: filled } : {}), reason: { ...entry.reason, research: { state, ...(hot?.read ?? { R: read?.R ?? null, Q: read?.Q ?? null, F: read?.F ?? null, urls: read?.urls ?? [] }), estWords: words, ...(state === "short" ? { short: standard.parts.filter((part) => part.state === "short").map((part) => part.part) } : {}) } } };
  });
  // Each tier takes its turns afresh in rank order, as the research may have changed a row's type.
  const place = new Map(ranked.map((entry, at) => [entry.opportunityId, at])), byPlace = head.sort((a, b) => place.get(a.opportunityId)! - place.get(b.opportunityId)!);
  return [...TIERS.flatMap((state) => inTurn(byPlace.filter((entry) => (entry.reason.research?.state ?? "met") === state), rows, input)), ...all.slice(WEEK_RESEARCH.rowsMax).map((entry) => stored(entry) ?? entry)];
}

/** `after`: it names a kept row's product, so it ranks after the rest. */
type Joined = Ranked & Pick<PlanEntry, "set"> & { after?: true };

/** The parts that move a row's turn, a turn a point: what is searched for, works here or is news sooner, what the site is not ready for later. */
const TURNS: ReadonlySet<PointPart> = new Set<PointPart>(["demand", "works_here", "not_working_here", "outsized", "no_footprint", "timely"]);

/** SPEC §7: rows equally ready take turns by page type and subject, the type published least lately first, each type in rank order.
 *  Fit 2 and 3 share the turns, so a 2 may pass a 3; fit 0 and 1 always wait behind them, and one that `ranksLast` behind those. An order and nothing more: a
 *  type with no row left passes its turn, and every row keeps a place. A row naming a kept row's product and an update of a live page take no turn from the rest. */
function inTurn(ranked: readonly Joined[], rows: ReadonlyMap<string, Opportunity>, input: Pick<ChooseInput, "published" | "adoptedAt" | "keep">): Joined[] {
  const taken = new Map<string, number>();
  const placed = ranked.map((entry, at) => {
    const o = rows.get(entry.opportunityId), type = entry.writeAs ?? (o === undefined ? null : contentTypeOf(o)) ?? "update";
    // Its subject takes the turn too, or two types alone would alternate one subject through the week.
    const subject = subjectOf(o), waits = [type, ...(subject === "" ? [] : [`subject:${subject}`])];
    const turn = waits.reduce((sum, key) => sum + (taken.get(key) ?? 0), 0);
    waits.forEach((key) => taken.set(key, (taken.get(key) ?? 0) + 1));
    const moved = entry.reason.parts.reduce((sum, part) => sum + (TURNS.has(part.part) ? part.n : 0), 0);
    return { entry, key: [o === undefined ? 0 : ranksLast(o, input) ? 1 + ranksLast(o, input) : Number(fitGroup(o) < 2), Number(entry.after === true), Number(type === "update"), turn - moved, type === "update" ? 0 : (input.published?.get(type) ?? 0), at] };
  });
  const byKey = (a: number[], b: number[], n = a.findIndex((value, i) => value !== b[i])): number => (n < 0 ? 0 : a[n]! - b[n]!);
  return winnableFirst(placed.sort((a, b) => byKey(a.key, b.key)), rows).map(({ entry }) => entry);
}

/** In each group of rows that wait alike, a measured search the site can win takes the place of the first one too big for it that
 *  stands ahead, unless that one fits better or is news; the places between stay, so the other topics keep their turns. */
function winnableFirst<T extends { entry: Joined; key: number[] }>(placed: readonly T[], rows: ReadonlyMap<string, Opportunity>): T[] {
  const out = [...placed], has = (each: T, part: PointPart) => each.entry.reason.parts.some((one) => one.part === part);
  const measured = (each: T) => each.entry.reason.parts.some((one) => one.part === "demand" && one.volume !== undefined);
  const fit = (each: T) => rows.get(each.entry.opportunityId)?.businessFit ?? 2, big = (each: T) => rows.get(each.entry.opportunityId)?.fitBand === OUTSIZED;
  for (let at = 0; at < out.length; at += 1) {
    const own = out[at]!;
    if (!measured(own) || big(own)) continue;
    const yields = (each: T) => measured(each) && big(each) && fit(each) <= fit(own) && !has(each, "timely") && !has(each, "rising") && each.key.slice(0, 3).join() === own.key.slice(0, 3).join();
    // The ones it passes each move to the next one's place, the last to its own.
    const passed = out.slice(0, at).flatMap((each, place) => (yields(each) ? [place] : [])), places = [...passed, at], held = [own, ...passed.map((place) => out[place]!)];
    places.forEach((place, n) => (out[place] = held[n]!));
  }
  return out;
}

/** SPEC §6 *One URL per question*, from stored rows: of two open rows of one topic the higher-ranked is the new page and
 *  absorbs the other's search, and one naming a kept row's product ranks after the rest. `ranked` holds no live page's
 *  twin (`liveTwinsOf`). Given no market nor live pages, the ranking's order. */
function oneTopicEach(ranked: readonly Ranked[], input: JoinInput, rejected: Choice["rejected"]): Joined[] {
  if (input.market === undefined && input.live === undefined) return [...ranked];
  const joined = oneQuestion(joinOf(input));
  const rows = new Map(input.rows.map((row) => [row.id, readOpportunity(row)]));
  const kept: { o: Opportunity; entry: Joined }[] = [];
  const out: Joined[] = [], later: Joined[] = [], first: Opportunity[] = [];
  for (const entry of ranked) {
    const o = rows.get(entry.opportunityId);
    if (o === undefined || (o.family !== "write" && o.family !== "earn")) {
      out.push(entry);
      continue;
    }
    const twin = kept.find((held) => joined(held.o, o));
    if (twin !== undefined) {
      // A waiting topic's searches are not yet judged for the market, so only another waiting one takes them on.
      if (ranksLast(o, input) < 2 || ranksLast(twin.o, input) === 2) {
        const own = queryKey(twin.o.targetQuery ?? "");
        const searches = [...(twin.entry.set?.absorbed_queries ?? twin.o.absorbedQueries), ...[o.targetQuery ?? [], ...o.absorbedQueries].flat()];
        twin.entry.set = { ...twin.entry.set, absorbed_queries: [...new Set(searches.filter((q) => queryKey(q) !== own))].sort() };
      }
      rejected.push({ opportunityId: o.id, reason: "same_topic" });
      continue;
    }
    // Only a row placed in `out` ranks another down, so a ranked-down row never chains a third.
    const named = first.some((k) => oneHead([k.targetQuery, k.title], [o.targetQuery, o.title]));
    const held: Joined = { ...entry, ...(named ? { after: true } : {}) };
    (named ? later : out).push(held);
    if (!named) first.push(o);
    kept.push({ o, entry: held });
  }
  return [...out, ...later];
}

type JoinInput = Pick<ChooseInput, "rows" | "live" | "topTens" | "market" | "profile" | "at" | "adoptedAt" | "keep">;

const joinOf = (input: JoinInput) => ({ topTens: input.topTens, shown: shownFor((input.live ?? []).map((page) => ({ search: page.row.targetQuery, reading: page.reading }))), market: input.market ?? null, brandTokens: input.profile?.brandTokens ?? [] });

/** The ready new-page rows a live page of ours already is, each with those pages' searches: a live page is never written
 *  over (SPEC §7), so its twin is neither its update nor a new page, and no other topic takes on its searches. `asNew`
 *  adds what no day writes as new. */
export function liveTwinsOf(input: JoinInput, asNew = false): Map<string, string[]> {
  const twinOf = liveQuestion(joinOf(input)), rejected: Choice["rejected"] = [];
  const twins = new Map(input.rows.filter((row) => eligible(row) === null).flatMap((row) => {
    const o = readOpportunity(row), pages = o.family === "write" || o.family === "earn" ? (input.live ?? []).filter((page) => twinOf(page, o)) : [];
    return pages.length === 0 ? [] : [[o.id, pages.flatMap((page) => queryKey(page.row.targetQuery ?? "") || [])] as const];
  }));
  if (asNew) oneTopicEach(input.rows.flatMap((row) => (twins.has(row.id) ? [] : [{ opportunityId: row.id } as Ranked])), input, rejected);
  for (const { opportunityId } of rejected) twins.set(opportunityId, []);
  return twins;
}

/** SPEC §5: the row a free page's search names, its own target first, else the first that absorbed it. */
export const carriedRow = <T extends Pick<Opportunity, "targetQuery" | "absorbedQueries">>(rows: readonly T[], search: string): T | undefined => rows.find((o) => queryKey(o.targetQuery ?? "") === queryKey(search)) ?? rows.find((o) => o.absorbedQueries.some((q) => queryKey(q) === queryKey(search)));
