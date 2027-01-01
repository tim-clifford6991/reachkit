// SPEC §6 *One URL per question*: every new page's topic is asked alone, by what it means, against the live pages, before its
// page is written and again before it is published, whatever the week's judgement said. No answer is no judgement.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { openingTextOf } from "@/lib/presentation/first-lines";
import type { StoredReport } from "@/lib/scan/report";
import { queryKey } from "../cluster";
import { livePagesOf } from "../readiness";
import type { OwnLivePage } from "../refresh";
import { opportunityStore } from "../store";
import type { Evidence, Opportunity } from "../types";
import { brandsOf, productsNamed } from "./topics";

export const SAME_QUESTION_CALL_SITE = "topic-same-question";

/** How much of a live page's opening answer is shown beside its title. */
const OPENING_CHARS = 360;

/** A live page's angle: its title and how its stored body opens, or the title alone where no opening can be read. */
export const liveAngle = (title: string, markdown: string | undefined): string => {
  const opening = openingTextOf(markdown ?? "").slice(0, OPENING_CHARS).trim();
  return opening === "" ? title : `${title} - ${opening}`;
};

const ANSWER = z.strictObject({ same: z.number().int().nullable() });
const ANSWER_WITH_STOPS = ANSWER.extend({ stops: z.array(z.number().int()) });

const TASK = [
  "`asked` is the search a new page would be written for. Each entry of `topics` is another search with its index `i`. In `same`, name the index of the one entry that asks the same question as `asked` in different words: the one page written for that entry would fully answer `asked` too, and leave its reader nothing to look up. Where several do, name the closest; where none does, answer null.",
  "Being about the same thing is not enough. Why something fails, how to do it, what it is, what it costs, which tools there are and whom to hire are different questions.",
  "An entry marked `live` is a page already published: name it also where that page answers most of what `asked` asks.",
  "An audience that is the market's own buyer (`buyer`, where given) is the same question; a different audience or a different product is a different question, and so is a thing's price against the thing itself.",
  "An abbreviation and its full form are the same words: 'hvac repair' and 'heating, ventilation and air conditioning repair' are one search.",
  "Two comparisons of the same two things are one question in either order, also when asked as the difference between them: 'x vs y', 'y vs x' and 'what is the difference between x and y' are one. A comparison is a different question from either thing alone and from a comparison of other things.",
  "Two wordings of one price are the same question: 'acme pricing', 'acme cost' and 'how much is acme' are one.",
  "Where a search has an `angle`, the page it would be and, after a dash, how a live page opens, judge by what that page answers for the buyer: two angles that answer one question are the same question however their searches are worded, and a list of tools, a page of software and a 'best' page for one category are one.",
].join(" ");

/** Raised with any change to the model, the task or what a topic is shown by: an answer an older version gave is asked again. */
const JUDGEMENT = 3;

/** Said only where a stopped topic is shown. */
const STOPPED_TASK = "An entry marked `stopped` is a page the customer refused: never name it in `same`. In `stops`, name the index of each stopped entry that asks the same question as `asked`, or none.";

/** Which of `topics` asks the same question as `search`, each by its `queryKey`: `same` an open or live one, `stops` the ones
 *  the customer stopped, never in `same`, so a wrong one hides no other. `null` where the call gave no answer. */
export async function judgeSameQuestion(
  c: CostContext,
  a: { search: string; topics: readonly string[]; buyer?: string | null; angles?: ReadonlyMap<string, string>; live?: Pick<ReadonlySet<string>, "has">; stopped?: Pick<ReadonlySet<string>, "has"> }
): Promise<{ same: string | null; stops: string[] } | null> {
  const asked = queryKey(a.search), topics = [...new Set(a.topics.map(queryKey))].filter((topic) => topic !== asked);
  if (topics.length === 0) return { same: null, stops: [] };
  const isStopped = (topic: string) => a.stopped?.has(topic) === true, anyStopped = topics.some(isStopped);
  const shown = (search: string) => ({ search, ...(a.angles?.has(search) ? { angle: a.angles.get(search) } : {}) });
  const answer = await llm<{ same: number | null; stops?: number[] }>(c, {
    site: SAME_QUESTION_CALL_SITE,
    input: {
      task: anyStopped ? `${TASK} ${STOPPED_TASK}` : TASK,
      ...((a.buyer ?? "").trim() === "" ? {} : { buyer: a.buyer }),
      asked: shown(asked),
      topics: topics.map((topic, i) => ({ i, ...shown(topic), ...(a.live?.has(topic) ? { live: true } : {}), ...(isStopped(topic) ? { stopped: true } : {}) })),
    },
    schema: anyStopped ? ANSWER_WITH_STOPS : ANSWER,
    tier: "sonnet",
  });
  if (answer.kind === "unmeasured") return null;
  // An index it was not shown names nothing.
  const same = topics[answer.value.same ?? -1], named = [same, ...(answer.value.stops ?? []).map((i) => topics[i])];
  return { same: same === undefined || isStopped(same) ? null : same, stops: topics.filter((topic) => isStopped(topic) && named.includes(topic)) };
}

type Standing = { search: string; title?: string | null | undefined; url?: string | undefined };

/** A pair as both then stood: its answer holds until a search, a title, the live page behind it or the judgement changes. */
const pairAs = (x: Standing, y: Standing): string => `v${JUDGEMENT}\n\n${[x, y].map((one) => [one.search, one.title ?? "", one.url ?? ""].join("\n")).sort().join("\n\n")}`;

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
 *  stores the answer with the page that does, so readiness holds a repeat and frees one no page answers. */
export async function repeatsLivePage(c: CostContext, a: { report: StoredReport; topic: Opportunity; standing: LiveStanding }): Promise<LiveAnswer> {
  const { topic, standing: { pages, as } } = a, search = queryKey(topic.targetQuery ?? ""), store = opportunityStore();
  const { market } = await store.marketFor(topic.siteId);
  const { rivals } = brandsOf({ report: a.report, market }), products = (query: string) => productsNamed(query, { market, rivals });
  // Two searches that name different products are never one question.
  const live = new Map(pages.map((page) => [queryKey(page.row.targetQuery ?? ""), { title: page.title || page.row.title, url: page.url, markdown: page.markdown }] as const).filter(([other]) => products(other) === products(search)));
  const angles = new Map([[search, topic.title] as const, ...[...live].map(([other, { title, markdown }]) => [other, title && liveAngle(title, markdown)] as const)].flatMap(([key, title]) => (title ? [[key, title] as const] : [])));
  // A live page written for the very search needs no asking, nor does a topic with no page left to compare.
  let page = live.has(search) ? search : undefined;
  if (page === undefined && live.size > 0) {
    const ask = () => judgeSameQuestion(c, { search, topics: [...live.keys()], live, buyer: market?.buyer ?? null, angles });
    const answer = (await ask()) ?? (await ask());
    if (answer === null) return "unread";
    page = answer.same ?? undefined;
  }
  await store.setEvidence(topic.id, { ...topic.evidence, same: page === undefined ? undefined : (live.get(page)?.url ?? page), asked: { as, repeat: page !== undefined } } as Evidence);
  return page === undefined ? "apart" : "repeat";
}
