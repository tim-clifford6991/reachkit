// SPEC §6 *Write targets in the buyer's words*.
//
// A market's category and synonyms are what ReachKit calls the market, not what its buyer types. One
// small-tier call a pass, before the fit judgement, writes the searches a buyer types for their needs around
// the job and their buying decisions, from the buyer, those needs and what the site's own pages state. An unavailable model or
// a reached cap writes none.
import type { Locale } from "@/lib/locale/locales";
import { z } from "zod";
import { BUYER_SEARCHES } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import type { MarketConclusion } from "@/lib/market/infer/types";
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

function shaped(text: string): string | null {
  const search = queryKey(text).replace(/[.?!"]+/g, "").replace(/\s+/g, " ").trim();
  const words = search === "" ? 0 : search.split(" ").length;
  return words < BUYER_SEARCHES.minWords ? null : search;
}

/**
 * The buyer's own searches for this market, problems first. Empty where
 * there is no market to write from or no answer came back. A search naming
 * one of `brands` is dropped: the product against a rival is `comparisonsOf`'s,
 * built from the rivals the market concluded.
 */
export async function writeBuyerSearches(
  c: CostContext,
  a: { market: MarketConclusion | null; knowledge: KnowledgeDigest | null; sells?: readonly string[]; covered: readonly string[]; brands: readonly string[]; locale?: Locale }
): Promise<string[]> {
  if (a.market === null) return [];
  const stated = (about: KnowledgePassage["about"]) => (a.knowledge ?? []).filter((passage) => passage.about === about).map((passage) => passage.text);
  const answer = await llm(c, {
    site: BUYER_SEARCHES_CALL_SITE,
    input: {
      task: WRITE_TASK,
      buyer: a.market.buyer,
      needs: (a.market.needs ?? []).map((need) => need.term),
      job: a.market.job,
      problems: stated("problem"),
      services: [...new Set([...stated("offering"), ...(a.sells ?? [])])],
      covered: [...new Set(a.covered.map(queryKey))].filter((text) => text !== "").slice(0, BUYER_SEARCHES.coveredMax),
    },
    schema: WRITTEN_SCHEMA,
    tier: "haiku",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  });
  if (answer.kind === "unmeasured") return [];

  const out: string[] = [];
  for (const text of [...answer.value.problems, ...answer.value.decisions]) {
    const search = shaped(text);
    if (search === null || out.includes(search) || out.length >= BUYER_SEARCHES.max) continue;
    const padded = ` ${search} `;
    if (a.brands.some((brand) => padded.includes(` ${brand} `))) continue;
    out.push(search);
  }
  return out;
}
