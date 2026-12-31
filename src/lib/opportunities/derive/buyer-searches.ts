// SPEC §6 *Where topics come from*.
//
// A market's category and synonyms are what ReachKit calls the market, not what its buyer types. One
// small-tier call a pass, before the fit judgement, writes the searches a buyer types for their needs around
// the job and their buying decisions, from the buyer, those needs and what the site's own pages state. An unavailable model or
// a reached cap writes none. Beside it, one judgement-tier call for each of a few kinds of buyer the site's own pages
// name writes the searches whose answer differs for that kind.
import type { Locale } from "@/lib/locale/locales";
import { z } from "zod";
import { BUYER_KINDS, BUYER_SEARCHES, TYPING_RESERVE_C, WEEK_AFTER_C } from "@/lib/config/constants";
import { CAP_VALUES, type CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { stemKey } from "@/lib/market/questions/select";
import type { KnowledgeDigest, KnowledgePassage } from "@/lib/site-profile/knowledge/read";
import { queryKey } from "../cluster";

export const BUYER_SEARCHES_CALL_SITE = "topic-buyer-searches";

const WRITTEN_SCHEMA = z.strictObject({
  problems: z.array(z.string()),
  decisions: z.array(z.string()),
});

const WRITE_TASK = [
  "Write the searches this business's buyers type into Google, or ask an AI assistant, in the buyer's own words, for what they have to solve around what it sells.",
  "Start from `needs`, what this `buyer` has to solve: spread the searches over them, one on each before a second on any. Then the `job` they hire it for, and `problems` and `services`, which the business's own pages state. Never several ways to say one.",
  "`covered` is what the business's pages already answer or will: write nothing one of those answers.",
  `Give at least ${BUYER_SEARCHES.minProblems} \`problems\`: a how-to or a why about the need itself, as someone who has never heard of this business would type it, naming the everyday things they use. Put first at least ${BUYER_SEARCHES.minTasks} tasks they do themselves around what they buy, each a short whole how-to such as 'how to stop a tap dripping' or 'how to keep bread fresh', and fewer only where they do none. What such a job costs, and why, is one of their problems wherever \`services\` or \`problems\` hold what answers it.`,
  "Give `decisions`, at least one on each: what they type to decide what to buy, before they pick a seller — the types there are, how those differ, what to look for, what it costs, how long it takes, whether to do it themselves or hire, the mistakes to avoid, how to choose — naming what they are buying in their everyday words.",
  `At most ${BUYER_SEARCHES.max} in all. Each is ${BUYER_SEARCHES.minWords} to ${BUYER_SEARCHES.aimWords} lowercase words, never a sentence about their situation, names neither the product nor a rival, and no two ask the same question.`,
].join(" ");

const KIND_SCHEMA = z.strictObject({ differs: z.string(), searches: z.array(z.string()) });

const KIND_TASK = [
  "`audience` is one kind of buyer the business's own pages name; `others` are its other buyers. First say in `differs` what this kind of buyer must do, pay, choose, prove or avoid around `services` that the others need not: a duty, a rule, an amount, a deadline, a set-up of their own. It has to be true of them in general, in `country`.",
  "Where the others would be given the same answer, `differs` is empty and so is `searches`. That is a normal answer.",
  "Else give in `searches` one to three searches this kind of buyer types into Google or asks an AI assistant about exactly that, in their own words and in `language`: 3 to 8 lowercase words, a whole question or how-to where they would type one, naming this buyer or what only they have. Each has another answer than the same search from the others. Never the business's name, never two ways to ask one thing, nothing `covered` answers.",
].join(" ");

function shaped(text: string): string | null {
  const search = queryKey(text).replace(/[.?!"]+/g, "").replace(/\s+/g, " ").trim();
  const words = search === "" ? 0 : search.split(" ").length;
  return words < BUYER_SEARCHES.minWords ? null : search;
}

/** The answer's searches as a pass keeps them: shaped, each once, none naming one of `brands`, at most `max`. */
function keptOf(texts: readonly string[], brands: readonly string[], max: number): string[] {
  const named = (search: string) => brands.some((brand) => ` ${search} `.includes(` ${brand} `));
  return [...new Set(texts.flatMap((text) => shaped(text) ?? []))].filter((search) => !named(search)).slice(0, max);
}

interface Asking { market: MarketConclusion | null; knowledge: KnowledgeDigest | null; sells?: readonly string[]; covered: readonly string[]; brands: readonly string[]; locale?: Locale }

const statedIn = (a: Asking, about: KnowledgePassage["about"]) => (a.knowledge ?? []).filter((passage) => passage.about === about).map((passage) => passage.text);
const servicesOf = (a: Asking) => [...new Set([...statedIn(a, "offering"), ...(a.sells ?? [])])];
const coveredOf = (a: Asking) => [...new Set(a.covered.map(queryKey))].filter((text) => text !== "").slice(0, BUYER_SEARCHES.coveredMax);

/**
 * The buyer's own searches for this market, problems first. Empty where
 * there is no market to write from or no answer came back. A search naming
 * one of `brands` is dropped: the product against a rival is `comparisonsOf`'s,
 * built from the rivals the market concluded.
 */
export async function writeBuyerSearches(c: CostContext, a: Asking): Promise<string[]> {
  if (a.market === null) return [];
  const answer = await llm(c, {
    site: BUYER_SEARCHES_CALL_SITE,
    input: {
      task: WRITE_TASK,
      buyer: a.market.buyer,
      needs: (a.market.needs ?? []).map((need) => need.term),
      job: a.market.job,
      problems: statedIn(a, "problem"),
      services: servicesOf(a),
      covered: coveredOf(a),
    },
    schema: WRITTEN_SCHEMA,
    tier: "haiku",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  });
  if (answer.kind === "unmeasured") return [];
  return keptOf([...answer.value.problems, ...answer.value.decisions], a.brands, BUYER_SEARCHES.max);
}

/** Whether a passage only says the market's one buyer again; where the pages name `several` kinds, a buyer that lists them
 *  restates none. */
function restatesBuyer(kind: string, buyer: string, several: boolean, locale?: Locale): boolean {
  if (several && /[,;&/]|\b(?:and|or|und|oder)\b/i.test(buyer)) return false;
  const words = (text: string) => stemKey(text, locale?.language).split(" ");
  return words(kind).every((word) => words(buyer).includes(word));
}

/** How many kinds the pass can ask with the fit judgement's reserve still whole after them. */
function kindsAffordable(c: CostContext): number {
  const left = CAP_VALUES[c.cap] - (c.cap === "WEEK" ? WEEK_AFTER_C : 0) - TYPING_RESERVE_C - c.spentCents();
  return Math.min(BUYER_KINDS.max, Math.max(0, Math.floor(left / BUYER_KINDS.callC)));
}

/**
 * The searches of the kinds of buyer the site's pages name whose answer differs from the others', and the kinds that
 * answered. `asked` is every kind earlier passes asked, oldest first: those asked longest ago go first. What is said to
 * differ is the model's own claim, so it is dropped here: a page finds its own sources.
 */
export async function writeKindSearches(c: CostContext, a: Asking & { asked: readonly string[] }): Promise<{ searches: string[]; kinds: string[] }> {
  const { market } = a;
  if (market === null) return { searches: [], kinds: [] };
  const named = [...new Set(statedIn(a, "audience"))], before = a.asked.map(queryKey);
  const kinds = named
    .filter((kind) => !restatesBuyer(kind, market.buyer, named.length > 1, a.locale))
    .sort((x, y) => before.lastIndexOf(queryKey(x)) - before.lastIndexOf(queryKey(y)))
    .slice(0, kindsAffordable(c));
  const answers = await Promise.all(kinds.map((audience) => llm(c, {
    site: BUYER_SEARCHES_CALL_SITE,
    input: {
      task: KIND_TASK,
      audience,
      others: [...named.filter((kind) => kind !== audience), market.buyer],
      country: a.locale?.country,
      services: servicesOf(a),
      job: market.job,
      covered: coveredOf(a),
    },
    schema: KIND_SCHEMA,
    tier: "sonnet",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  })));
  const read = answers.map((answer) => (answer.kind === "unmeasured" ? null : answer.value));
  return {
    searches: [...new Set(read.flatMap((answer) => (answer === null || answer.differs.trim() === "" ? [] : keptOf(answer.searches, a.brands, BUYER_KINDS.searches))))],
    kinds: kinds.filter((_, n) => read[n] !== null),
  };
}
