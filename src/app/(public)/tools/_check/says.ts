// What ChatGPT answers a buyer who asks about one business: the free page's own ChatGPT step, asked once. What the visitor typed goes
// into the two quoted places of a fixed question, after code has kept it to the letters of a name. It is in no link and no log line.
import { isbot } from "isbot";
import { CAPS, FREE_DAY_C } from "@/lib/config/constants";
import { now } from "@/lib/config/now";
import { withCostContext } from "@/lib/costs";
import { readFreeDaySpendCents } from "@/lib/costs/daily";
import { chatGptAnswer } from "@/lib/first-page/chatgpt";
import { answerWords } from "@/lib/first-page/answer-words";
import { insertVisit } from "@/lib/free-page/store";
import { takeLimits } from "@/lib/limits";
import { resolveLocale } from "@/lib/locale/locales";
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

/** Counts this use before it is bought, and a count nobody can read lets nothing through; the day must still hold a whole free page after it. */
async function refused(requestHeaders: Pick<Headers, "get">): Promise<"limit" | "full" | null> {
  // A reader that follows links spends nothing.
  if (isbot(requestHeaders.get("user-agent"))) return "full";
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
    return { business, town, askedOn, text: answerWords(answer.text).trim(), sources };
  });
}

/** One business's answer: the day's first for it, or a new one while the day has room. Never throws. */
export async function saidOf(a: { business: string; town: string; website?: string }, requestHeaders: Pick<Headers, "get">): Promise<Saying> {
  return ask(a, requestHeaders).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "tool_chatgpt_failed", reason: failureCode(error) }));
    return "failed";
  });
}
