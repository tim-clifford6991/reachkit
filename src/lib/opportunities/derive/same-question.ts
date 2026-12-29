// SPEC §6 *One URL per question*: one judgement-tier call a pass says of each near pair of searches whether one page answers
// both; the collapse joins by it. It cannot add, drop or re-target a search, and no answer is no judgement.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { topicSimilarity } from "@/lib/known-content/similarity";
import { llm } from "@/lib/llm";

export const SAME_QUESTION_CALL_SITE = "topic-same-question";

/** A site's first pass whose previous completed scan predates this asks about every live page once (the backfill). */
export const LIVE_ASK_FROM = new Date("2026-12-14T00:00:00Z");

/** Two searches, by `queryKey`. */
export type Pair = readonly [string, string];

const SAME_QUESTION_SCHEMA = z.strictObject({ verdicts: z.string() });

const TASK = [
  "Each entry of `topics` is a search, and `with` lists other searches to compare it with, each under its own number `i`. Judge every number by itself: do the two searches ask one question in different words, so that the one page written for either would fully answer the other too, and leave its reader nothing to look up?",
  "Answer in `verdicts` with every number in order, each followed by `y` for one question or `n` for two, as in '1n 2y 3n'. Leave no number out.",
  "Being about the same thing is not enough. Why something fails, how to do it, what it is, what it costs, which tools there are and whom to hire are different questions. The same question asked of two different things, places or services is two questions.",
  "Where one of the two is marked `live`, it is a page already published: it is one question also where that page answers most of what the other search asks.",
  "An audience that is the market's own buyer (`buyer`, where given) is the same question; a different audience or a different product is a different question, and so is a thing's price against the thing itself.",
  "An abbreviation and its full form are the same words: 'hvac repair' and 'heating, ventilation and air conditioning repair' are one search. So are the names in `names`, where given: the market calls one thing by each of them.",
  "Two comparisons of the same two things are one question in either order, also when asked as the difference between them: 'x vs y', 'y vs x' and 'what is the difference between x and y' are one. A comparison is a different question from either thing alone and from a comparison of other things.",
  "Two wordings of one price are the same question: 'acme pricing', 'acme cost' and 'how much is acme' are one. The prices of two things are two.",
  "Where a search has a `page`, the title of the page it would be, judge by what that page answers for the buyer: two pages that answer one question are the same question however their searches are worded, and a list of tools, a page of software and a 'best' page for one category are one.",
].join(" ");

/** Whether one page answers both searches of each of `pairs`, in their order: `undefined` where the answer left the pair
 *  out, and `null` where no answer came back. Each pair is asked beside its own words, as one long list to search for
 *  pairs in named others each time. */
export async function judgeSameQuestion(
  c: CostContext,
  a: { pairs: readonly Pair[]; buyer?: string | null; names?: readonly string[]; angles?: ReadonlyMap<string, string>; live?: Pick<ReadonlySet<string>, "has"> }
): Promise<(boolean | undefined)[] | null> {
  if (a.pairs.length === 0) return [];
  const heads = [...new Set(a.pairs.map(([x]) => x))];
  // Numbered as they are shown, so the answer runs in one order.
  const shown = heads.flatMap((head) => a.pairs.flatMap(([x], at) => (x === head ? [at] : [])));
  const entry = (search: string) => ({ search, ...(a.angles?.has(search) ? { page: a.angles.get(search) } : {}), ...(a.live?.has(search) ? { live: true } : {}) });
  const answer = await llm(c, {
    site: SAME_QUESTION_CALL_SITE,
    input: {
      task: TASK,
      ...((a.buyer ?? "").trim() === "" ? {} : { buyer: a.buyer }),
      ...((a.names ?? []).length < 2 ? {} : { names: a.names }),
      topics: heads.map((head) => ({ ...entry(head), with: shown.flatMap((at, n) => (a.pairs[at]![0] === head ? [{ i: n + 1, ...entry(a.pairs[at]![1]) }] : [])) })),
    },
    schema: SAME_QUESTION_SCHEMA,
    tier: "sonnet",
  });
  if (answer.kind === "unmeasured") return null;
  const said = new Map([...answer.value.verdicts.matchAll(/(\d+)\W*([yn])/gi)].map(([, n, verdict]) => [Number(n), verdict!.toLowerCase() === "y"] as const));
  const out = a.pairs.map((): boolean | undefined => undefined);
  for (const [n, at] of shown.entries()) out[at] = said.get(n + 1);
  return out;
}

/** The `max` pairs of an `asked` search and any other that are nearest in words, each search's nearest first, so one
 *  crowded subject never takes every place; a small site has all of them asked. A word few searches hold counts for more. */
export function nearestPairs(
  asked: ReadonlySet<string>,
  others: readonly string[],
  a: { max: number; textsOf: (search: string) => readonly string[]; wordsOf: (text: string) => readonly string[]; may: (x: string, y: string) => boolean }
): Pair[] {
  const all = [...new Set([...asked, ...others])], texts = all.map(a.textsOf), words = texts.map((each) => new Set(each.flatMap(a.wordsOf)));
  const holds = new Map<string, number>();
  for (const word of words.flatMap((each) => [...each])) holds.set(word, (holds.get(word) ?? 0) + 1);
  const weigh = (list: readonly string[]) => list.reduce((sum, word) => sum + Math.log(1 + all.length / holds.get(word)!), 0);
  const total = words.map((each) => weigh([...each])), places = new Map<string, number>();
  const place = (search: string) => places.set(search, (places.get(search) ?? 0) + 1).get(search)!;
  return all.slice(0, asked.size)
    .flatMap((x, i) => all.flatMap((y, j) => {
      if (j <= i || !a.may(x, y)) return [];
      const shared = weigh([...words[i]!].filter((word) => words[j]!.has(word)));
      return [{ x, y, near: shared / (total[i]! + total[j]! - shared || 1) + Math.max(...texts[i]!.flatMap((mine) => texts[j]!.map((theirs) => topicSimilarity(mine, theirs)))) }];
    }))
    .sort((p, q) => q.near - p.near)
    .map((pair) => ({ ...pair, place: Math.min(place(pair.x), place(pair.y)) }))
    .sort((p, q) => p.place - q.place || q.near - p.near)
    .slice(0, Math.max(0, a.max))
    .map(({ x, y }) => [x, y] as const);
}

/** The live searches a pass at `at` asks about, by when each first went live: those since the previous completed scan, or
 *  every one on the backfill. A pass before `LIVE_ASK_FROM`, or whose previous scan could not be read, asks none, so the
 *  backfill runs once: on the first pass from that date. */
export function liveAsk(live: ReadonlyMap<string, Date>, previous: Date | null | undefined, at: Date): { searches: string[]; backfill: boolean } {
  if (at < LIVE_ASK_FROM || previous === undefined) return { searches: [], backfill: false };
  const backfill = previous === null || previous < LIVE_ASK_FROM;
  return { searches: [...live].flatMap(([search, first]) => (backfill || first > previous! ? [search] : [])), backfill };
}
