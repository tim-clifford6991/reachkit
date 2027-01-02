// What ChatGPT answers a buyer who asks about one business: the free page's own ChatGPT step, asked once. What the visitor typed goes
// into one quoted place of a fixed question, after code has kept it to the letters of a name. It is in no link and no log line.
import { CAPS, FREE_DAY_C } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { withCostContext } from "@/lib/costs";
import { readFreeDaySpendCents } from "@/lib/costs/daily";
import { chatGptAnswer } from "@/lib/first-page/chatgpt";
import { answerWords } from "@/lib/first-page/answer-words";
import { insertVisit } from "@/lib/free-page/store";
import { takeLimits } from "@/lib/limits";
import { resolveLocale } from "@/lib/locale/locales";
import { isOwnDomain } from "@/lib/market/rivals/domains";
import { failureCode } from "@/lib/ops/events";
import { copy } from "@/lib/presentation/copy";
import { networkKeyOf } from "@/lib/scan/admission";
import { isDomainRemoved } from "@/lib/scan/removal";
import { isTestCustomer } from "@/lib/test-customer/mark";

export interface Said {
  readonly business: string;
  readonly town: string;
  /** `YYYY-MM-DD`. */
  readonly askedOn: string;
  readonly text: string;
  readonly sources: readonly string[];
  /** The answer names the business, and not only to say it could not find it. */
  readonly known: boolean;
}

export type Saying = Said | "limit" | "full" | "failed";

/** What the cost row of a business with no website stands under; `.invalid` can be no one's address. */
const NO_WEBSITE = "no-website.invalid";
const VERSION = 1;
const NAME_MAX = 60;
const SOURCES_SHOWN = 5;

/** A name as typed, on one line; `null` where it holds what no name does, such as a quote that would end its place in the question. */
export function nameOf(raw: string): string | null {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  return name.length <= NAME_MAX && /[\p{L}\p{N}]/u.test(name) && /^[\p{L}\p{M}\p{N} &'’.,+\-–/()!|@#*°]+$/u.test(name) ? name : null;
}

export const questionOf = (a: { business: string; town: string }): string => copy("tools.says.question", a);

/** Only letters, numbers and single spaces, without accents: "joes cafe" is "Joe’s Café". */
const plain = (text: string): string => text.normalize("NFKD").replace(/[\p{M}'’]/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const NOT_FOUND =
  /(?:^| )(?:cannot|cant|couldnt|could not|didnt|did not|unable to|not able to|dont have|do not have|no|not)(?: \S+){0,3}? (?:find|locate|identify|familiar|aware|information|details|record|listing|trace)(?: (?!reviews? |ratings? |prices? |pricing |menus? |hours |photos? )\S+){0,8}? $/;

/** Whether an answer knows the business. The question holds its name, so an answer that only repeats it to say it found none does not. */
export function knows(text: string, business: string): boolean {
  const name = plain(business);
  for (const sentence of answerWords(text).split(/(?<=[.!?])\s+|\n+/)) {
    const said = ` ${plain(sentence)} `, at = said.indexOf(` ${name} `);
    // "Joe’s Café’s menu" speaks of it, whatever it could not find there.
    if (said.includes(` ${name}s `)) return true;
    if (at >= 0) return !NOT_FOUND.test(said.slice(0, at + 1));
  }
  return false;
}

/** Counts this use before it is bought, and a count nobody can read lets nothing through; the day must still hold a whole free page after it. */
async function refused(requestHeaders: Pick<Headers, "get">): Promise<"limit" | "full" | null> {
  if (!(await takeLimits("tool_check", { network: networkKeyOf(requestHeaders) }, false))) return "limit";
  const spent = await readFreeDaySpendCents(now());
  return spent !== null && spent + CAPS.TOOL_CHATGPT_C + CAPS.FIRST_PAGE_C <= FREE_DAY_C && (await takeLimits("tool_chatgpt_day", {}, false)) ? null : "full";
}

async function ask(a: { business: string; town: string; website?: string }, requestHeaders: Pick<Headers, "get">): Promise<Saying> {
  const { business, town } = a, domain = a.website ?? NO_WEBSITE;
  if (isTestCustomer(domain) || (await isDomainRemoved(domain))) return "failed";
  const no = await refused(requestHeaders);
  if (no !== null) return no;
  // The question is English, so only the country is the visitor's.
  const { locale } = resolveLocale({ country: requestHeaders.get("x-vercel-ip-country"), language: "en" });
  const askedOn = now().toISOString().slice(0, 10);
  // The row its cost stands on: listed nowhere, and gone with its answer after the same days as a website entered for a free page.
  const scanId = await insertVisit({ domain, network: null, ref: null, cameFrom: null });
  return withCostContext({ scanId, cap: "TOOL_CHATGPT", policyVersion: VERSION, rollUp: "add" }, async (c) => {
    const answer = await chatGptAnswer(c, questionOf(a), { name: business, domain, ...locale }, askedOn);
    if (answer === null) return c.degraded() ? "full" : "failed";
    const sources = [...new Set(answer.citedDomains.map((host) => host.replace(/^www\./, "")))].filter((host) => host !== "").slice(0, SOURCES_SHOWN);
    return { business, town, askedOn, text: answerWords(answer.text).trim(), sources, known: knows(answer.text, business) || answer.citedDomains.some((host) => isOwnDomain(host, domain)) };
  });
}

/** One business's answer: the day's first for it, or a new one while the day has room. Never throws. */
export async function saidOf(a: { business: string; town: string; website?: string }, requestHeaders: Pick<Headers, "get">): Promise<Saying> {
  return ask(a, requestHeaders).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "tool_chatgpt_failed", reason: failureCode(error) }));
    return "failed";
  });
}
