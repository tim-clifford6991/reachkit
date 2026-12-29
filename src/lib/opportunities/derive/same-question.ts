// SPEC §6 *One URL per question*: one small-tier call a pass names which planned searches ask another's question in
// other words; the collapse joins by it. It cannot add, drop or re-target a search, and no answer is no judgement.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { queryKey } from "../cluster";

export const SAME_QUESTION_CALL_SITE = "topic-same-question";

/** A site's first pass whose previous completed scan predates this asks about every live page once (the backfill). */
export const LIVE_ASK_FROM = new Date("2026-12-14T00:00:00Z");

/** Live searches one backfill call asks: about 1,000 output tokens, under the call's pin. */
export const LIVE_ASK_BATCH = 100;

const SAME_QUESTION_SCHEMA = z.strictObject({
  pairs: z.array(z.strictObject({ i: z.number().int(), sameAs: z.number().int() })),
  // Required of the model; an answer without it still pairs.
  apart: z.array(z.strictObject({ i: z.number().int(), from: z.number().int() })).default([]),
});

const TASK = [
  "Each entry of `topics` is a search with its index `i`. For each one marked `ask`, name the index of one **other** topic that asks the same question in different words: the one page written for it would fully answer this search too, and leave its reader nothing to look up.",
  "Being about the same thing is not enough. Why something fails, how to do it, what it is, what it costs, which tools there are and whom to hire are different questions.",
  "Where an entry has `alike`, its words or its results on Google are close to those of each index listed: a hint, never the answer. Judge each of those pairs: put it in `pairs` where the one page would fully answer both, else in `apart`.",
  "An entry marked `live` is a page already published: name it also where that page answers most of what the search asks.",
  "Never pair a search with itself. Leave a search out when no other topic asks its question.",
  "An audience that is the market's own buyer (`buyer`, where given) is the same question. Another audience is a different question only where the answer would really differ for them, in what they must do, pay, choose or watch for: a page that only swaps the trade's name is the same question. A different product is a different question, and so is a thing's price against the thing itself.",
  "An abbreviation and its full form are the same words: 'hvac repair' and 'heating, ventilation and air conditioning repair' are one search.",
  "Two comparisons of the same two things are one question in either order, also when asked as the difference between them: 'x vs y', 'y vs x' and 'what is the difference between x and y' are one. A comparison is a different question from either thing alone and from a comparison of other things.",
  "Two wordings of one price are the same question: 'acme pricing', 'acme cost' and 'how much is acme' are one.",
  "Where a topic has an `angle`, the page it would be, judge by what that page answers for the buyer: two angles that answer one question are the same question however their searches are worded, and a list of tools, a page of software and a 'best' page for one category are one.",
].join(" ");

/** Said only where a stopped topic is shown. */
const STOPPED_TASK = "An entry marked `stopped` is a page the customer refused: where a search asks the same question, name it also, beside any other topic you name for that search.";

/** `same`: `search → sameAs`, by `queryKey`, for each of `searches` judged to ask another topic's question. `apart`: each
 *  hinted pair judged two questions, `both` each judged one, in either direction. Topics are shown by index and a search is never offered itself, as two lists of
 *  strings drew self-pairs. `stops`: each `stopped` topic a search was judged to ask, never for
 *  a live page and never in `same`, so a wrong one hides no other. */
export async function judgeSameQuestion(
  c: CostContext,
  a: { searches: readonly string[]; topics: readonly string[]; buyer?: string | null; angles?: ReadonlyMap<string, string>; live?: Pick<ReadonlySet<string>, "has">; alike?: ReadonlyMap<string, readonly string[]>; stopped?: Pick<ReadonlySet<string>, "has" | "size"> }
): Promise<{ same: Map<string, string>; apart: Map<string, string[]>; both: Map<string, string[]>; stops: Map<string, string[]>; answered: boolean }> {
  const asked = new Set(a.searches.map(queryKey));
  const topics = [...new Set([...a.searches, ...a.topics].map(queryKey))];
  const same = new Map<string, string>(), apart = new Map<string, string[]>(), both = new Map<string, string[]>(), stops = new Map<string, string[]>(), judged = { same, apart, both, stops, answered: false };
  if (asked.size === 0 || topics.length < 2) return judged;

  const answer = await llm(c, {
    site: SAME_QUESTION_CALL_SITE,
    input: {
      task: a.stopped !== undefined && a.stopped.size > 0 ? `${TASK} ${STOPPED_TASK}` : TASK,
      ...((a.buyer ?? "").trim() === "" ? {} : { buyer: a.buyer }),
      topics: topics.map((search, i) => ({ i, search, ...(a.angles?.has(search) ? { angle: a.angles.get(search) } : {}), ...(a.alike?.has(search) ? { alike: a.alike.get(search)!.map((other) => topics.indexOf(other)) } : {}), ...(a.live?.has(search) ? { live: true } : {}), ...(a.stopped?.has(search) ? { stopped: true } : {}), ...(asked.has(search) ? { ask: true } : {}) })),
    },
    schema: SAME_QUESTION_SCHEMA,
    tier: "haiku",
  });
  if (answer.kind === "unmeasured") return judged;
  judged.answered = true;

  const hinted = (x: string, y: string) => a.alike?.get(x)?.includes(y) === true || a.alike?.get(y)?.includes(x) === true;
  const add = (to: Map<string, string[]>, x: string, y: string) => to.set(x, [...(to.get(x) ?? []), y]);
  for (const pair of answer.value.pairs) {
    const [search, sameAs] = [topics[pair.i], topics[pair.sameAs]];
    if (search !== undefined && sameAs !== undefined && hinted(search, sameAs)) for (const [x, y] of [[search, sameAs], [sameAs, search]] as const) add(both, x, y);
    if (search === undefined || sameAs === undefined || search === sameAs || !asked.has(search)) continue;
    if (a.stopped?.has(sameAs) !== true) same.set(search, sameAs);
    else if (a.live?.has(search) !== true) add(stops, search, sameAs);
  }
  for (const { i, from } of answer.value.apart) {
    const [x, y] = [topics[i], topics[from]].map((topic) => topic ?? "") as [string, string];
    if (hinted(x, y) && both.get(x)?.includes(y) !== true) add(apart, x, y);
  }
  return judged;
}

/** The live searches a pass at `at` asks about, by when each first went live: those since the previous completed scan, or
 *  every one on the backfill. A pass before `LIVE_ASK_FROM`, or whose previous scan could not be read, asks none, so the
 *  backfill runs once: on the first pass from that date. */
export function liveAsk(live: ReadonlyMap<string, Date>, previous: Date | null | undefined, at: Date): { searches: string[]; backfill: boolean } {
  if (at < LIVE_ASK_FROM || previous === undefined) return { searches: [], backfill: false };
  const backfill = previous === null || previous < LIVE_ASK_FROM;
  return { searches: [...live].flatMap(([search, first]) => (backfill || first > previous! ? [search] : [])), backfill };
}
