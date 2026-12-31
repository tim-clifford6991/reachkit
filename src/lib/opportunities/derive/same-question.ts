// SPEC §6 *One URL per question*: a pass's one judgement names which planned searches ask another's question in
// other words; the collapse joins by it. It cannot add, drop or re-target a search, and no answer is no judgement.
// Every new page's topic is asked alone on its day, against the live pages, before its page is written, whatever a pass said.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { openingTextOf } from "@/lib/presentation/first-lines";
import type { StoredReport } from "@/lib/scan/report";
import { apartOf, queryKey } from "../cluster";
import { livePagesOf } from "../readiness";
import type { OwnLivePage } from "../refresh";
import { opportunityStore } from "../store";
import type { Evidence, Opportunity } from "../types";
import { brandsOf, productsNamed } from "./topics";

export const SAME_QUESTION_CALL_SITE = "topic-same-question";

/** A site's first pass whose previous completed scan predates this asks about every live page once (the backfill). */
export const LIVE_ASK_FROM = new Date("2026-12-14T00:00:00Z");

/** Searches and hinted pairs one call asks. Each call carries the whole list and is answered for most of it, asked or not,
 *  so fewer, larger calls cost less. */
const ASKED_A_CALL = 160;

/** How much of a live page's opening answer is shown beside its title. */
const OPENING_CHARS = 360;

/** A live page's angle: its title and how its stored body opens, or the title alone where no opening can be read. */
export const liveAngle = (title: string, markdown: string | undefined): string => {
  const opening = openingTextOf(markdown ?? "").slice(0, OPENING_CHARS).trim();
  return opening === "" ? title : `${title} - ${opening}`;
};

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
  "An audience that is the market's own buyer (`buyer`, where given) is the same question; a different audience or a different product is a different question, and so is a thing's price against the thing itself.",
  "An abbreviation and its full form are the same words: 'hvac repair' and 'heating, ventilation and air conditioning repair' are one search.",
  "Two comparisons of the same two things are one question in either order, also when asked as the difference between them: 'x vs y', 'y vs x' and 'what is the difference between x and y' are one. A comparison is a different question from either thing alone and from a comparison of other things.",
  "Two wordings of one price are the same question: 'acme pricing', 'acme cost' and 'how much is acme' are one.",
  "Where a topic has an `angle`, the page it would be and, after a dash, how a live page opens, judge by what that page answers for the buyer: two angles that answer one question are the same question however their searches are worded, and a list of tools, a page of software and a 'best' page for one category are one.",
].join(" ");

/** Raised with any change to the model, the task or what a topic is shown by: a pair an older version judged one question is asked again. */
const JUDGEMENT = 2;

/** Said only where a stopped topic is shown. */
const STOPPED_TASK = "An entry marked `stopped` is a page the customer refused: where a search asks the same question, name it also, beside any other topic you name for that search.";

type Asked = { search: string; alike: readonly string[] };

/** `asked` in order, each batch at most `max` searches and hinted pairs. */
function batchesOf(asked: readonly Asked[], max: number): Asked[][] {
  const batches: Asked[][] = [];
  let size = max;
  for (const one of asked) {
    if (size + 1 + one.alike.length > max) {
      batches.push([]);
      size = 0;
    }
    size += 1 + one.alike.length;
    batches.at(-1)!.push(one);
  }
  return batches;
}

/** `same`: `search → sameAs`, by `queryKey`, for each of `searches` judged to ask another topic's question. `apart`: each
 *  hinted pair judged two questions, `both` each judged one, in either direction. Topics are shown by index and a search is never offered itself, as two lists of
 *  strings drew self-pairs. `stops`: each `stopped` topic a search was judged to ask, never for
 *  a live page and never in `same`, so a wrong one hides no other. `read`: each search whose call answered. */
export async function judgeSameQuestion(
  c: CostContext,
  a: { searches: readonly string[]; topics: readonly string[]; buyer?: string | null; angles?: ReadonlyMap<string, string>; live?: Pick<ReadonlySet<string>, "has">; alike?: ReadonlyMap<string, readonly string[]>; stopped?: Pick<ReadonlySet<string>, "has" | "size"> }
): Promise<{ same: Map<string, string>; apart: Map<string, string[]>; both: Map<string, string[]>; stops: Map<string, string[]>; read: Set<string> }> {
  const asked = new Set(a.searches.map(queryKey));
  const topics = [...new Set([...a.searches, ...a.topics].map(queryKey))];
  const same = new Map<string, string>(), apart = new Map<string, string[]>(), both = new Map<string, string[]>(), stops = new Map<string, string[]>(), read = new Set<string>(), judged = { same, apart, both, stops, read };
  if (asked.size === 0 || topics.length < 2) return judged;

  const hinted = (x: string, y: string) => a.alike?.get(x)?.includes(y) === true || a.alike?.get(y)?.includes(x) === true;
  const pairs: { i: number; sameAs: number }[] = [], parted: { i: number; from: number }[] = [];
  const ask = async (batch: readonly Asked[]): Promise<boolean> => {
    const mine = new Map(batch.map((one) => [one.search, one.alike] as const));
    const answer = await llm(c, {
      site: SAME_QUESTION_CALL_SITE,
      input: {
        task: a.stopped !== undefined && a.stopped.size > 0 ? `${TASK} ${STOPPED_TASK}` : TASK,
        ...((a.buyer ?? "").trim() === "" ? {} : { buyer: a.buyer }),
        topics: topics.map((search, i) => ({ i, search, ...(a.angles?.has(search) ? { angle: a.angles.get(search) } : {}), ...((mine.get(search)?.length ?? 0) > 0 ? { alike: mine.get(search)!.map((other) => topics.indexOf(other)) } : {}), ...(a.live?.has(search) ? { live: true } : {}), ...(a.stopped?.has(search) ? { stopped: true } : {}), ...(mine.has(search) && asked.has(search) ? { ask: true } : {}) })),
      },
      schema: SAME_QUESTION_SCHEMA,
      tier: "sonnet",
    });
    if (answer.kind === "unmeasured") return answer.because === "cut_off";
    for (const { search } of batch) read.add(search);
    // A search another call asks is that call's to pair, unless the pair was hinted.
    pairs.push(...answer.value.pairs.filter(({ i, sameAs }) => mine.has(topics[i] ?? "") || hinted(topics[i] ?? "", topics[sameAs] ?? "")));
    parted.push(...answer.value.apart);
    return false;
  };
  // One at a time, so each reservation is settled before the next. A cut-off call is asked again once, in halves.
  const units = [...new Set([...asked, ...(a.alike?.keys() ?? [])])].map((search) => ({ search, alike: a.alike?.get(search) ?? [] }));
  for (const batch of batchesOf(units, ASKED_A_CALL)) {
    if (!(await ask(batch)) || batch.length < 2) continue;
    const half = Math.ceil(batch.reduce((sum, one) => sum + 1 + one.alike.length, 0) / 2);
    for (const part of batchesOf(batch, half)) await ask(part);
  }

  const add = (to: Map<string, string[]>, x: string, y: string) => to.set(x, [...(to.get(x) ?? []), y]);
  for (const pair of pairs) {
    const [search, sameAs] = [topics[pair.i], topics[pair.sameAs]];
    if (search !== undefined && sameAs !== undefined && hinted(search, sameAs)) for (const [x, y] of [[search, sameAs], [sameAs, search]] as const) add(both, x, y);
    if (search === undefined || sameAs === undefined || search === sameAs || !asked.has(search)) continue;
    if (a.stopped?.has(sameAs) !== true) same.set(search, sameAs);
    else if (a.live?.has(search) !== true) add(stops, search, sameAs);
  }
  for (const { i, from } of parted) {
    const [x, y] = [topics[i], topics[from]].map((topic) => topic ?? "") as [string, string];
    if (hinted(x, y) && both.get(x)?.includes(y) !== true) add(apart, x, y);
  }
  return judged;
}

type Standing = { search: string; title?: string | null | undefined; url?: string | undefined };

const MARK = `v${JUDGEMENT}\n\n`;

/** A judged pair as both then stood: its answer holds until a search, a title, the live page behind it or the judgement changes. */
export const pairAs = (x: Standing, y: Standing): string => MARK + [x, y].map((one) => [one.search, one.title ?? "", one.url ?? ""].join("\n")).sort().join("\n\n");

/** The searches an older judgement read as this topic's own question. */
export const heldByOlder = (o: Pick<Opportunity, "evidence">): string[] => Object.entries(o.evidence.judged ?? {}).flatMap(([other, one]) => (one.same && !one.as.startsWith(MARK) ? [other] : []));

/** Whether the row plans a new page, never a change of a live one. */
export const isNewPage = (row: Pick<Opportunity, "family">): boolean => row.family === "write" || row.family === "earn";

/** What the live pages say of a topic: one answers it, none does, or nothing could be read. */
export type LiveAnswer = "repeat" | "apart" | "unread";

interface LiveStanding { pages: readonly OwnLivePage[]; as: string; answer?: Exclude<LiveAnswer, "unread"> }

/** The live pages a new page's topic is asked against, the mark of both as they stand, and the day's own answer where it
 *  was given of exactly these by the judgement in force. `null` where the pages cannot be read. */
export async function liveStanding(topic: Opportunity): Promise<LiveStanding | null> {
  const search = queryKey(topic.targetQuery ?? ""), read = await livePagesOf(topic.siteId);
  if (read === null) return null;
  const pages = read.filter((page) => page.row.id !== topic.id && queryKey(page.row.targetQuery ?? "") !== "");
  if (search === "" || pages.length === 0) return { pages, as: "", answer: "apart" };
  const both = pages.map((page) => pairAs({ search, title: topic.title }, { search: queryKey(page.row.targetQuery ?? ""), title: page.title || page.row.title, url: page.url }));
  const as = createHash("sha256").update(both.sort().join("\n\n")).digest("hex").slice(0, 16), asked = topic.evidence.asked;
  return { pages, as, ...(asked?.as === as ? { answer: asked.repeat ? ("repeat" as const) : ("apart" as const) } : {}) };
}

/** Asks of one topic, alone, whether a live page of ours answers it, once more where the first call gave no answer, and
 *  stores the answer, so readiness holds a repeat and an older judgement's hold goes where no page is named. */
export async function repeatsLivePage(c: CostContext, a: { report: StoredReport; topic: Opportunity; standing: LiveStanding }): Promise<LiveAnswer> {
  const { topic, standing: { pages, as } } = a, search = queryKey(topic.targetQuery ?? ""), store = opportunityStore();
  const { market } = await store.marketFor(topic.siteId);
  const { rivals } = brandsOf({ report: a.report, market }), products = (query: string) => productsNamed(query, { market, rivals }), parted = apartOf(topic);
  const live = new Map(pages.map((page) => [queryKey(page.row.targetQuery ?? ""), { title: page.title || page.row.title, url: page.url, markdown: page.markdown }] as const).filter(([other]) => !parted.includes(other) && products(other) === products(search)));
  const angles = new Map([[search, topic.title] as const, ...[...live].map(([other, { title, markdown }]) => [other, title && liveAngle(title, markdown)] as const)].flatMap(([key, title]) => (title ? [[key, title] as const] : [])));
  // A live page written for the very search needs no asking, nor does a topic with no page left to compare.
  let page = live.has(search) ? search : undefined;
  if (page === undefined && live.size > 0) {
    const ask = () => judgeSameQuestion(c, { searches: [search], topics: [...live.keys()], live, buyer: market?.buyer ?? null, angles });
    let answer = await ask();
    if (!answer.read.has(search)) answer = await ask();
    if (!answer.read.has(search)) return "unread";
    page = answer.same.get(search);
  }
  const older = heldByOlder(topic), { judged: had = {}, uncovered = [], ...evidence } = topic.evidence;
  // An answer replaces every older hold: with no page named, each live page that held the topic is judged not to answer it.
  const judged = { ...Object.fromEntries(Object.entries(had).filter(([other]) => !older.includes(other))), ...(page === undefined ? {} : { [page]: { same: true, as: pairAs({ search, title: topic.title }, { search: page, ...live.get(page) }) } }) };
  const ours = new Set(pages.map((one) => queryKey(one.row.targetQuery ?? ""))), apart = [...new Set([...uncovered, ...(page === undefined ? older.filter((other) => ours.has(other)) : [])])];
  await store.setEvidence(topic.id, { ...evidence, ...(Object.keys(judged).length > 0 ? { judged } : {}), ...(apart.length > 0 ? { uncovered: apart } : {}), asked: { as, repeat: page !== undefined } } as Evidence);
  return page === undefined ? "apart" : "repeat";
}

/** The live searches a pass at `at` asks about, by when each first went live: those since the previous completed scan, or
 *  every one on the backfill. A pass before `LIVE_ASK_FROM`, or whose previous scan could not be read, asks none, so the
 *  backfill runs once: on the first pass from that date. */
export function liveAsk(live: ReadonlyMap<string, Date>, previous: Date | null | undefined, at: Date): { searches: string[]; backfill: boolean } {
  if (at < LIVE_ASK_FROM || previous === undefined) return { searches: [], backfill: false };
  const backfill = previous === null || previous < LIVE_ASK_FROM;
  return { searches: [...live].flatMap(([search, first]) => (backfill || first > previous! ? [search] : [])), backfill };
}
