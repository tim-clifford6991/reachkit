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
import { fitted, type ReadPage } from "@/lib/first-page/read";
import { insertVisit } from "@/lib/free-page/store";
import { takeLimits } from "@/lib/limits";
import { llm } from "@/lib/llm";
import { otherScript } from "@/lib/locale/read";
import { parseMarkup } from "@/lib/markup";
import { networkKeyOf } from "@/lib/scan/admission";
import { parseDomain } from "@/lib/scan/domain";
import { isDomainRemoved } from "@/lib/scan/removal";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { FACTS } from "./facts";
import { linesOf, tooFewWords, wordsIn } from "./lines";
import type { SitePage } from "./read";
import { pagesFor, readMore } from "./site";

export interface FaqItem {
  readonly question: string;
  /** Words of the website and the page that holds them; `null` where the pages read say nothing of it. */
  readonly answer: Passage | null;
}

export interface Faq {
  readonly url: string;
  /** `full`: the day's uses are taken, by this network or by everyone. `thin`: too little text to ask about.
   *  `closed`: its rules keep our reader out. */
  readonly state: "written" | "full" | "thin" | "closed" | "failed";
  readonly pages: number;
  readonly items: readonly FaqItem[];
}

/** Moves with the prompt, so a day's first result never outlives it. */
const VERSION = 2;
const QUESTION_MAX = 200;
/** Fewer words than this are no sentence that answers anything. */
const SENTENCE_WORDS = 4;

const SCHEMA = z.strictObject({
  answered: z.array(z.strictObject({ question: z.string(), url: z.string(), words: z.string() })),
  open: z.array(z.strictObject({ question: z.string(), near: z.string() })),
});
type Read = z.infer<typeof SCHEMA>;
/** The most of each list the prompt asks for and the page shows. */
const MOST = { answered: 5, open: 3 } as const;

const TASK = [
  `\`pages\` are the text of one business's website, each with its \`url\`. Read them all, then return two lists of what its buyers ask before they choose it, the most asked first, each a different need: \`answered\`, up to ${MOST.answered} questions these pages answer, and \`open\`, up to ${MOST.open} they do not.`,
  "Each `question` is said by the buyer to the business, as in \"Do you …?\" or \"How much is …?\": one plain sentence of at most 15 words, in words people outside the trade use, in the language the pages are in. It is about what the business sells, what it costs, where and when, how it works, what is included or what happens if something goes wrong. Never a slogan or a heading, and never about another business these pages show.",
  "In `answered`, `words` is the answer: one passage of at most 45 words, copied exactly, character for character, from the page at `url`. Never shorten it, join two passages or add a full stop. Somebody who reads only the question and `words` must have the answer: \"What is included …?\" needs the things included, \"How much …?\" a price, \"How do I …?\" the way to do it. Words that do not answer the question alone are no answer: a slogan, praise, a heading, a \"Yes\" to another question, a price, a time or a place given for something else, or what a customer says in a review. Then ask the question those words do answer, or leave it out.",
  "`open` are questions a buyer of this kind of business nearly always asks before buying, and that no page here answers. For each, look through every page first, the last one too. `near` is any words of these pages that answer it, even in part or in other words, copied; empty where nothing does. Words on the same subject that do not answer it are not `near`: \"How much …?\" needs a price, so words that name the service and give no price leave `near` empty. Leave a question out where it does not fit this business, or where you are unsure whether a page answers it. Return fewer, or none, rather than one these pages answer.",
].join(" ");

const pageOf = (page: SitePage): ReadPage => {
  const root = parseMarkup(page.html);
  return { url: page.url, title: root?.querySelector("title")?.text.trim() ?? "", h1: "", text: root === null ? "" : linesOf(root).join("\n"), readAt: "" };
};

export const faqPages = (pages: readonly SitePage[]): ReadPage[] => fitted(pages.map(pageOf), TOOL_FAQ.chars);

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Whether these words begin a sentence or a line somewhere on the page. */
function beginsThere(text: string, words: string): boolean {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) if (/(?:^|\n\s*|[.!?…]["”’)]*\s+)$/.test(text.slice(Math.max(0, at - 6), at))) return true;
  return false;
}

/** The answer as the page it names writes it; where that is not word for word, the longest whole sentence of it that is; else none. */
function standing({ url, words }: Passage, pages: readonly ReadPage[]): string | null {
  const page = pages.find((each) => each.url === url);
  if (page === undefined) return null;
  const on = (part: string) => found({ url, words: part }, [page], true)?.words;
  const sentences = [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(words)].map(({ segment }) => segment.trim());
  const whole = sentences.filter((each) => /[.!…]["”’)]*$/.test(each) && wordsIn(each) >= SENTENCE_WORDS).flatMap((each) => on(each) ?? []).filter((each) => beginsThere(page.text, each));
  const kept = on(words) ?? whole.sort((a, b) => b.length - a.length)[0];
  return kept === undefined || !/\p{L}|\p{N}/u.test(kept) || /\?\s*$/.test(kept) ? null : oneLine(kept);
}

/** Each question once. One whose answer does not stand on the page it names is left out, never shown as open: the page may well answer it.
 *  Open is only what the model found no words for. */
export function checkedItems(read: Read, pages: readonly ReadPage[]): FaqItem[] {
  const seen = new Set<string>();
  const isNew = (question: string): boolean => {
    const key = fold(question);
    return /\p{L}/u.test(question) && question.length <= QUESTION_MAX && !/:\/\/|www\./i.test(question) && !seen.has(key) && seen.add(key) !== undefined;
  };
  const answered = read.answered.flatMap(({ question, url, words }) => {
    const asked = oneLine(question), kept = standing({ url, words }, pages);
    // A question left out for its answer is not open either.
    return isNew(asked) && kept !== null ? [{ question: asked, answer: { url, words: kept } }] : [];
  });
  const open = read.open.flatMap(({ question, near }) => (isNew(oneLine(question)) && !/[\p{L}\p{N}]/u.test(near) ? [{ question: oneLine(question), answer: null }] : []));
  return [...answered.slice(0, MOST.answered), ...open.slice(0, MOST.open)];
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
  if (otherScript(pages.map((page) => page.text).join("\n"))) return none("failed");
  if (!(await mayBuy(requestHeaders))) return none("full");
  // The row its cost stands on, like a website entered for a free page: listed nowhere, and gone after the same days.
  const scanId = await insertVisit({ domain, network: null, ref: null, cameFrom: null });
  return withCostContext({ scanId, cap: "TOOL_FAQ", policyVersion: VERSION, rollUp: "add" }, async (c) => {
    const read = await llm(c, { site: "tool.faq", tier: "haiku", schema: SCHEMA, input: { task: TASK, pages: pages.map(({ url, title, text }) => ({ url, title, text })) } });
    if (read.kind === "unmeasured" && read.reason === "not_attempted") return none("full");
    // Kept whatever came of it: a call that was sent is this website's one of the day.
    const items = read.kind === "unmeasured" ? [] : checkedItems(read.value, pages);
    const faq: Faq = items.length === 0 ? none("failed") : { url: home.url, state: "written", pages: pages.length, items };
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
