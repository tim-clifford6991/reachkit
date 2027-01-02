// Asks ChatGPT the page's question once, through the reader the paid scan uses, and reads which businesses it names.
import { z } from "zod";
import { FIRST_PAGE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measuredPair } from "@/lib/locale/locales";
import { isOwnDomain } from "@/lib/market/rivals/domains";
import { namesSite } from "@/lib/measure/drivers";
import { llmScraper } from "@/lib/vendors/dataforseo";
import type { ChatGptAnswer, FirstPageBusiness } from "./types";

const NAMES_TASK =
  "`answer` is what ChatGPT replied to `question`. List in `names` each business, shop, product or professional it offers the person as a choice, in its order, each once and spelled exactly as in `answer`. Leave out places, publications, directories and review sites. An empty list where it names none.";

/** `asOf` keeps an answer to its day, so a reused one never carries a later date. The answer as given, or `null` where none came in time: nobody waits longer, and a later run asks for the same answer unpaid. */
export async function chatGptAnswer(c: CostContext, question: string, business: Pick<FirstPageBusiness, "name" | "domain" | "country" | "language">, asOf?: string): Promise<Omit<ChatGptAnswer, "names"> | null> {
  const got = await llmScraper(c, { query: question, mode: "std", scope: { domain: business.domain }, locale: measuredPair(business.country, business.language), untilMs: Date.now() + FIRST_PAGE.chatGptMs, ...(asOf === undefined ? {} : { asOf }) });
  if (got.kind === "unmeasured" || !got.value.answered || got.value.text.trim() === "") return null;
  const { text, citedDomains } = got.value;
  return {
    askedAt: got.at.toISOString(),
    question,
    text,
    citedDomains: [...citedDomains],
    namesBusiness: namesSite(text, business.name, business.domain) || citedDomains.some((host) => isOwnDomain(host, business.domain)),
  };
}

/** The same answer, with the businesses it names. */
export async function askChatGpt(c: CostContext, question: string, business: FirstPageBusiness): Promise<ChatGptAnswer | null> {
  const answer = await chatGptAnswer(c, question, business);
  if (answer === null) return null;
  const read = await llm(c, { site: "first-page.names", tier: "haiku", schema: z.strictObject({ names: z.array(z.string()) }), input: { task: NAMES_TASK, question, answer: answer.text } });
  // Only what the answer says: a name the model adds is no name of ChatGPT's.
  const names = read.kind === "unmeasured" ? [] : [...new Set(read.value.names.map((name) => name.trim()))].filter((name) => name !== "" && answer.text.includes(name));
  return { ...answer, names };
}
