// What a website's buyers ask, answered in its own words: one Haiku call reads the home page and a few more, and code keeps an answer
// only where its words stand on the page it names. The one tool that costs money, so each use is counted before it is bought.
import { isbot } from "isbot";
import { z } from "zod";
import { CAPS, FREE_DAY_C, TOOL_FAQ } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { withCostContext } from "@/lib/costs";
import { readCache } from "@/lib/costs/cache";
import { readFreeDaySpendCents } from "@/lib/costs/daily";
import { failureCode } from "@/lib/ops/events";
import { fold, found, type Passage } from "@/lib/first-page/question";
import { fitted, otherScript, type ReadPage } from "@/lib/first-page/read";
import { insertVisit } from "@/lib/free-page/store";
import { takeLimits } from "@/lib/limits";
import { llm } from "@/lib/llm";
import { parseMarkup } from "@/lib/markup";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { isDomainRemoved } from "@/lib/scan/removal";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { FACTS } from "./facts";
import { linesOf, tooFewWords } from "./lines";
import type { SitePage } from "./read";
import { pagesFor, readMore } from "./site";

export interface FaqItem {
  readonly question: string;
  /** Words of the website and the page that holds them; `null` where the pages read do not say it. */
  readonly answer: Passage | null;
}

export interface Faq {
  readonly url: string;
  /** `full`: the day's uses are taken, by this network or by everyone. `thin`: too little text to ask about. */
  readonly state: "written" | "full" | "thin" | "failed";
  readonly pages: number;
  readonly items: readonly FaqItem[];
}

/** Moves with the prompt, so a day's first result never outlives it. */
const VERSION = 1;
const QUESTION_MAX = 200;

const SCHEMA = z.strictObject({ questions: z.array(z.strictObject({ question: z.string(), url: z.string(), words: z.string() })) });

const TASK = [
  "`pages` are the text of one business's website, each with its `url`. Return `questions`: up to eight things its buyers ask before they choose it, the most asked first, each a different need.",
  "`question` is said by the buyer to the business, as in \"Do you …?\" or \"How much is …?\": one plain sentence of at most 15 words, in words people outside the trade use, in the language the pages are in. It is about what the business sells, what it costs, where and when, how it works, what is included or what happens if something goes wrong. Never a slogan or a heading, and never about another business these pages show.",
  "`url` and `words` are the answer. `words` is one passage of at most 45 words, copied exactly, character for character, from the page at `url`. Read alone it answers exactly that question, and the business says it of itself: what a customer says in a review is no answer, nor is a price, a time or a place given for something else.",
  "Where no page says it, `url` and `words` are both empty. Never answer from what is usual or from what you know. Include what buyers of this kind of business nearly always ask and these pages leave open.",
].join(" ");

const pageOf = (page: SitePage): ReadPage => {
  const root = parseMarkup(page.html);
  return { url: page.url, title: root?.querySelector("title")?.text.trim() ?? "", h1: "", text: root === null ? "" : linesOf(root).join("\n"), readAt: "" };
};

export const faqPages = (pages: readonly SitePage[]): ReadPage[] => fitted(pages.map(pageOf), TOOL_FAQ.chars);

/** Each question once. An answer that is not on the very page it names, or is itself a question, leaves its question open. */
export function checkedItems(questions: z.infer<typeof SCHEMA>["questions"], pages: readonly ReadPage[]): FaqItem[] {
  const seen = new Set<string>();
  return questions.flatMap(({ question, url, words }) => {
    const asked = question.replace(/\s+/g, " ").trim(), key = fold(asked);
    if (!/\p{L}/u.test(asked) || asked.length > QUESTION_MAX || /:\/\/|www\./i.test(asked) || seen.has(key)) return [];
    seen.add(key);
    const at = found({ url, words }, pages.filter((page) => page.url === url), true);
    return [{ question: asked, answer: at === null || !/\p{L}|\p{N}/u.test(at.words) || /\?\s*$/.test(at.words) ? null : { url: at.url, words: at.words.replace(/\s+/g, " ") } }];
  });
}

/** Counts this use before it is bought. The network is asked first, so one that is over never takes from everyone's; the day must
 *  still hold a whole free page after it; and a count nobody can read lets nothing through. */
async function mayBuy(requestHeaders: Pick<Headers, "get">): Promise<boolean> {
  if (!(await takeLimits("tool_faq", { network: networkKeyOf(requestHeaders) }, false))) return false;
  const spent = await readFreeDaySpendCents(now());
  return spent !== null && spent + CAPS.TOOL_FAQ_C + CAPS.FIRST_PAGE_C <= FREE_DAY_C && (await takeLimits("tool_faq_day", {}, false));
}

async function write(home: SitePage, domain: string, requestHeaders: Pick<Headers, "get">): Promise<Faq> {
  const none = (state: Faq["state"]): Faq => ({ url: home.url, state, pages: 0, items: [] });
  const today = { source: "tool.faq_result", cacheKey: `${domain}|${now().toISOString().slice(0, 10)}`, freshnessDays: 1 };
  if (isTestCustomer(domain) || (await isDomainRemoved(domain))) return none("failed");
  const first = await readCache({ ...today, policyVersion: VERSION });
  if (first !== null) return first.payload as Faq;
  // A reader that follows links spends nothing.
  if (isbot(requestHeaders.get("user-agent"))) return none("full");
  const pages = faqPages([home, ...(await readMore(pagesFor(home, FACTS)))]);
  if (tooFewWords(pages.map((page) => page.text).join("\n"))) return none("thin");
  if (otherScript(pages)) return none("failed");
  if (!(await mayBuy(requestHeaders))) return none("full");
  // The row its cost stands on, like a website entered for a free page: listed nowhere, and gone after the same days.
  const scanId = await insertVisit({ domain, network: null, ref: null, cameFrom: null });
  return withCostContext({ scanId, cap: "TOOL_FAQ", policyVersion: VERSION, rollUp: "add" }, async (c) => {
    const read = await llm(c, { site: "tool.faq", tier: "haiku", schema: SCHEMA, input: { task: TASK, pages: pages.map(({ url, title, text }) => ({ url, title, text })) } });
    if (read.kind === "unmeasured") return none(read.reason === "not_attempted" ? "full" : "failed");
    const items = checkedItems(read.value.questions, pages);
    if (items.length === 0) return none("failed");
    const faq: Faq = { url: home.url, state: "written", pages: pages.length, items };
    const kept = await c.recordFetch<Faq>({ ...today, costCents: 0, run: async () => faq });
    return "payload" in kept ? kept.payload : faq;
  });
}

/** The questions of one website: the day's first result for it, or a new one while the day has room. Never throws. */
export async function faqOf(home: SitePage, requestHeaders: Pick<Headers, "get">): Promise<Faq> {
  const parsed = parseDomain(home.url);
  const failed: Faq = { url: home.url, state: "failed", pages: 0, items: [] };
  if (!parsed.ok) return failed;
  return write(home, parsed.domain, requestHeaders).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "tool_faq_failed", reason: failureCode(error) }));
    return failed;
  });
}
