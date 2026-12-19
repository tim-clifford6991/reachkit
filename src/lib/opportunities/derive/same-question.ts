// SPEC §6 *One URL per question*: the one check that a topic is a duplicate (§0). Once a pass, one small-tier judgement
// reads every live page of the site and every planned topic, and names what already answers each topic it is asked about.
// It cannot add, drop or re-target a search, and no answer is no judgement.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";

export const SAME_QUESTION_CALL_SITE = "topic-same-question";

/** Topics one call asks about: about 1,000 output tokens, under the call's pin. */
export const ASK_BATCH = 100;

const SAME_QUESTION_SCHEMA = z.strictObject({
  groups: z.array(z.strictObject({ question: z.string(), page: z.string().nullable(), topics: z.array(z.string()) })),
});

const TASK = [
  "`pages` are the pages this site already has. `topics` are the pages it may write next. Find each question that more than one of them asks, so that no page is written twice. For each, write the `question` in a few words, naming its place, product or business where it has one; then `page`, the `id` of the one page that already answers exactly that question, or null; then `topics`, the `id` of every topic that asks exactly that question. Give only groups with a page and a topic marked `ask`, or with two topics of which one is marked `ask`. Most topics are in no group.",
  "An entry is the question its `search` asks, as its `title` words it for the buyer: an entry with both answers both. Judge by what a reader would find on the page, not by the words two entries share or their subject, and read each entry in its own language. One page must fully answer every entry of a group.",
  "One question may be worded many ways: 'acme pricing', 'acme cost' and 'how much is acme' are one. Two comparisons of the same things are one, in any order and any wording: 'x vs y', 'y or x' and 'what is the difference between x and y'. A list of tools, a page of software and a 'best' page for one category are one.",
  "These are different questions: a business or product by name, the alternatives to it, and a comparison of it with another; two businesses, products, places or services; an urgent or specialist service and the general one; a narrower subject and the wider one it belongs to; a thing's price and the thing itself; what a thing is, how to do it, and whether it works. A page about the business, its services in general or its history answers no topic about one service, one place or another business. An audience that is the market's own buyer (`buyer`, where given) changes nothing; any other audience is a different question.",
].join(" ");

/** A page or a topic as the judgement reads it; `id` is the caller's own. */
export interface Entry {
  id: string;
  search: string | null;
  title: string | null;
  /** The address path of a page that has no search of its own. */
  path?: string;
}

export interface SameQuestion {
  /** A topic's id to the id of the page or topic that answers its question. */
  same: ReadonlyMap<string, string>;
  /** The topics that were judged: one whose call gave no answer is not among them. */
  judged: ReadonlySet<string>;
}

/** The request for one batch, with short ids the answer names entries by. Pure, so a stored answer is found by it. */
export function sameQuestionInput(a: { ask: ReadonlySet<string>; topics: readonly Entry[]; pages: readonly Entry[]; buyer?: string | null }) {
  const shown = (entry: Entry, id: string) => ({
    id,
    ...(entry.search === null ? {} : { search: entry.search }),
    ...((entry.title ?? "").trim() === "" ? {} : { title: entry.title }),
    ...(entry.path === undefined ? {} : { path: entry.path }),
  });
  return {
    task: TASK,
    ...((a.buyer ?? "").trim() === "" ? {} : { buyer: a.buyer }),
    pages: a.pages.map((page, n) => shown(page, `p${n + 1}`)),
    topics: a.topics.map((topic, n) => ({ ...shown(topic, `t${n + 1}`), ...(a.ask.has(topic.id) ? { ask: true } : {}) })),
  };
}

/** The pairs less any of two searches that name different products, which are never one question whatever was answered. */
export function oneProduct(pairs: Iterable<readonly [string, string]>, a: { topics: readonly Entry[]; pages: readonly Entry[]; products: (search: string) => string }): [string, string][] {
  const searches = new Map([...a.pages, ...a.topics].map((entry) => [entry.id, entry.search]));
  return [...pairs].flatMap(([topic, same]): [string, string][] => {
    const [x, y] = [searches.get(topic) ?? null, searches.get(same) ?? null];
    return x !== null && y !== null && a.products(x) !== a.products(y) ? [] : [[topic, same]];
  });
}

/** The answer's groups as pairs by the caller's ids: each asked topic to the group's page, else to its first other topic;
 *  less any that names an entry it was not shown. */
export function readGroups(groups: readonly { page: string | null; topics: readonly string[] }[], a: { ask: ReadonlySet<string>; topics: readonly Entry[]; pages: readonly Entry[] }): [string, string][] {
  const pages = new Map(a.pages.map((page, n) => [`p${n + 1}`, page.id])), topics = new Map(a.topics.map((topic, n) => [`t${n + 1}`, topic.id]));
  return groups.flatMap((group): [string, string][] => {
    const members = [...new Set(group.topics.flatMap((id) => topics.get(id) ?? []))], page = group.page === null ? undefined : pages.get(group.page);
    // A topic not asked about is already drafted, so it leads where no page does.
    const lead = page ?? members.find((id) => !a.ask.has(id)) ?? members[0];
    return lead === undefined ? [] : members.flatMap((id): [string, string][] => (id === lead || !a.ask.has(id) ? [] : [[id, lead]]));
  });
}

export async function judgeSameQuestion(
  c: CostContext,
  a: { ask: ReadonlySet<string>; topics: readonly Entry[]; pages: readonly Entry[]; buyer?: string | null }
): Promise<SameQuestion> {
  const same = new Map<string, string>(), judged = new Set<string>();
  const asked = a.topics.filter((topic) => a.ask.has(topic.id)).map((topic) => topic.id);
  if (a.pages.length + a.topics.length < 2) return { same, judged };
  for (let i = 0; i < asked.length; i += ASK_BATCH) {
    const batch = { ...a, ask: new Set(asked.slice(i, i + ASK_BATCH)) };
    const answer = await llm(c, { site: SAME_QUESTION_CALL_SITE, input: sameQuestionInput(batch), schema: SAME_QUESTION_SCHEMA, tier: "haiku" });
    if (answer.kind === "unmeasured") continue;
    for (const id of batch.ask) judged.add(id);
    for (const [topic, answeredBy] of readGroups(answer.value.groups, batch)) same.set(topic, answeredBy);
  }
  return { same, judged };
}
