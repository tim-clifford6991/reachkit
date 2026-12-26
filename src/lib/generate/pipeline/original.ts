// SPEC §7 *Two pools of facts*: a statistic is cited to its original publisher.
//
// A page that repeats a statistic and links where it came from (the survey, the study, the vendor's own docs) is
// followed to that link with a free, cached page read. Where the linked page states the statistic's figures, the
// claim is cited there in the original's own sentence, and the repeating page is kept only as `via`, a supporting
// source. Where the original is not found, a figure the page only repeats is left out of the page's research. Every
// other claim is kept as read. No model call: 0¢.
import { parseMarkup } from "@/lib/markup";
import { RESEARCH, RIVAL_PRICE_MAX_AGE_D } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import { isPlatformDomain, registrableDomain } from "@/lib/market/rivals/domains";
import { visibleText } from "@/lib/measure/parse";
import { isAccountPage } from "@/lib/site-profile/knowledge/priority";
import { derivePurpose } from "@/lib/site-profile/purpose";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { aged, squash, statisticYear } from "./claims";
import { datesOf } from "./dated";
import type { PackClaim } from "./pack";
import type { ReadPage } from "./read-page";
import type { MarketFact } from "./research";
import { topicWords } from "@/lib/opportunities/intent";
import { quotable, quotationsIn } from "../rules/people";
import { namedIn, repeats } from "./source-tier";

/** A passage of a read page with the outside pages it links: where a statistic says it came from. */
export interface SourcedBlock {
  text: string;
  hrefs: string[];
}

/** A page read at 0¢, cache first, with its own dates; `null` where it does not read. */
export type ReadOriginal = (url: string) => Promise<ReadPage | null>;

/** A page another party published, as the page that reports it links it. */
export interface ReportedPage {
  url: string;
  label: string;
  /** What the reporting page says where it links it, so the picking call sees which fact it holds. */
  said?: string;
  /** The reporting page is about it: its title names the publisher, and the link says what the title says. */
  subject: boolean;
}

/** A host where a platform itself speaks ("developers.google.com"), never its users or its listings. */
const OWN_VOICE_RE = /^(?:about|blog|business|developers?|engineering|help|news|newsroom|press|status|support|transparency)\./i;
/** Whether an address is somebody's profile, post or listing on a platform, which publishes nothing of its own. */
export const listingOnly = (url: string): boolean => isPlatformDomain(hostOf(url)) && !OWN_VOICE_RE.test(hostOf(url));

const BLOCKS = "p, li, blockquote, td, figcaption";
const MOST_BLOCKS = 60;
const MOST_READ = 5;

/** The passages of a page that state a figure or quote someone and link another site, each with those links in order. */
export function sourcedBlocks(html: string, pageUrl: string): SourcedBlock[] {
  const own = registrableDomain(pageUrl);
  const out: SourcedBlock[] = [];
  let read = 0;
  for (const block of parseMarkup(html)?.querySelectorAll(BLOCKS) ?? []) {
    const inner = block.innerHTML;
    // Nested blocks are read again inside each other; an ordinary page reads under its own length in all.
    read += inner.length;
    if (read > MOST_READ * html.length) break;
    const text = squash(visibleText(inner));
    if (!/\d/.test(text) && quotationsIn(text).length === 0) continue;
    const hrefs = block.querySelectorAll("a[href]").flatMap((a) => {
      try {
        const url = new URL(a.getAttribute("href") ?? "", pageUrl);
        const domain = registrableDomain(url.hostname);
        return /^https?:$/.test(url.protocol) && domain !== null && domain !== own && !listingOnly(url.href) ? [url.href] : [];
      } catch {
        return [];
      }
    });
    if (hrefs.length > 0) out.push({ text, hrefs: [...new Set(hrefs)] });
    if (out.length >= MOST_BLOCKS) break;
  }
  return out;
}

/** The outside pages this one reports on: linked beside their publisher's name, the nearest to its title first. */
export function reportedPages(html: string, page: { url: string; title: string }): ReportedPage[] {
  const own = registrableDomain(page.url), about = topicWords(page.title);
  const found = new Map<string, ReportedPage & { shared: number }>();
  let read = 0;
  for (const block of parseMarkup(html)?.querySelectorAll(BLOCKS) ?? []) {
    const inner = block.innerHTML;
    read += inner.length;
    if (read > MOST_READ * html.length) break;
    const links = block.querySelectorAll("a[href]").flatMap((a) => {
      const href = a.getAttribute("href") ?? "", url = URL.canParse(href, page.url) ? new URL(href, page.url) : null;
      const domain = url === null || !/^https?:$/.test(url.protocol) || url.pathname === "/" ? null : registrableDomain(url.hostname);
      return url === null || domain === null || domain === own || found.has(url.href) ? [] : [{ url, domain, a }];
    });
    if (links.length === 0) continue;
    // Once a block, for all its links: a name is looked for in the whole of the block's words.
    const domains = [...new Set(links.map((link) => link.domain))].map((domain) => ({ domain }));
    const words = squash(visibleText(inner)), titled = new Set(namedIn(page.title, domains)), said = new Set(namedIn(words, domains));
    for (const { url, domain, a } of links) {
      if (found.has(url.href) || (!titled.has(domain) && !said.has(domain))) continue;
      const label = squash(visibleText(a.innerHTML));
      const shared = [...topicWords(`${label} ${url.pathname.replace(/[^\p{L}\p{N}]+/gu, " ")}`)].filter((word) => about.has(word)).length;
      if (shared > 0) found.set(url.href, { url: url.href, label, said: words.slice(Math.max(0, words.indexOf(label) - 120)), subject: titled.has(domain) && shared >= 2, shared });
    }
  }
  return [...found.values()].sort((x, y) => Number(y.subject) - Number(x.subject) || y.shared - x.shared).slice(0, RESEARCH.reported).map(({ url, label, said, subject }) => ({ url, label, said, subject }));
}

/** The most pages followed from the repeating one toward the publisher. */
const HOPS = 3;

const FIGURE_RE = /\d+(?:[.,]\d+)*\s?%?/g;
const YEAR_ONLY_RE = /^(?:19|20)\d{2}$/;

/** A passage's figures, years aside, written one way: "12,000" and "12 000" are one figure. */
function figuresOf(text: string): string[] {
  return [...new Set([...text.matchAll(FIGURE_RE)].map((match) => match[0].replace(/[\s,]/g, "")).filter((figure) => !YEAR_ONLY_RE.test(figure)))];
}

/** A figure that names one finding: a share, or a number of three digits or more. "12" alone could be anything. */
const telling = (figure: string): boolean => figure.endsWith("%") || figure.replace(/\D/g, "").length >= 3;

/** The original's own sentence that holds the passage's quotation, else states the most of its figures, one of them telling; `null` where none does. */
function originalSentence(passage: string, text: string): string | null {
  const wanted = figuresOf(passage), quoted = quotationsIn(passage);
  let best: { sentence: string; held: number } | null = null;
  for (const sentence of text.split(/(?<=[.!?])\s+(?!\p{Ll})|\n+/u).map(squash)) {
    if (sentence.length < 20 || sentence.length > 400) continue;
    if (quoted.some((words) => quotable(sentence).includes(words))) return sentence;
    const held = figuresOf(sentence).filter((figure) => wanted.includes(figure));
    if (held.some(telling) && (best === null || held.length > best.held)) best = { sentence, held: held.length };
  }
  return best?.sentence ?? null;
}

/** Each quotation the claims call judged repeated, cited to the first linked page that says it, else kept as second-hand; and each figure it judged so, or left unjudged as a dated statistic beside a link, cited to the first
 *  linked page that states it as its own, else left out; one judged the page's own is kept as read. `reported` is how the
 *  language attributes a finding, for the original's sentence, which no call reads. A page two claims share is read once,
 *  and no read is waited for past `RESEARCH.followMs`, so the step keeps its time. The claims keep their order. */
export async function toOriginals(
  facts: readonly MarketFact[],
  pages: readonly { url: string; sourced?: readonly SourcedBlock[] }[],
  reported: RegExp, read: ReadOriginal
): Promise<MarketFact[]> {
  const reads = new Map<string, ReturnType<ReadOriginal>>();
  let late = false, timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<null>((resolve) => { timer = setTimeout(() => { late = true; resolve(null); }, RESEARCH.followMs); });
  const once: ReadOriginal = (url) => {
    const held = reads.get(url) ?? (late ? over : Promise.race([read(url), over]));
    reads.set(url, held);
    return held;
  };
  const follow = async (fact: MarketFact): Promise<MarketFact | null> => {
    const figured = figuresOf(fact.passage).length > 0, borrowed = repeats(fact) && figured, quotes = repeats(fact) && quotationsIn(fact.passage).length > 0;
    // A news story's figure stays its report where no original states it.
    const reports = fact.kind === "recent" && fact.judged?.ownFinding === false && figured;
    const hrefs = fact.product === undefined && fact.judged?.ownFinding !== true && (borrowed || reports || quotes || statisticYear(fact.passage, null) !== null) ? linkedFrom(fact, pages) : [];
    for (const href of hrefs.slice(0, 2)) {
      const found = await publisherOf(fact.passage, href, once);
      if (found !== null && !reported.test(found.sentence)) return citedAt(fact, found);
    }
    return borrowed || (hrefs.length > 0 && !reports && !quotes) ? null : fact;
  };
  const followed: (MarketFact | null)[] = [], queue = [...facts.entries()];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) followed[next[0]] = await follow(next[1]);
  };
  await Promise.all(Array.from({ length: RESEARCH.followAtOnce }, worker)).finally(() => clearTimeout(timer));
  const out: MarketFact[] = [];
  for (const fact of followed) if (fact !== null && (fact.via === undefined || !out.some((held) => held.passage === fact.passage))) out.push(fact);
  return out;
}

/** The claim in its original's own sentence. The original's own date ranks it, never the repeating page's. */
function citedAt(fact: MarketFact, { page, sentence }: { page: ReadPage; sentence: string }): MarketFact {
  return {
    url: page.url, title: page.title, readAt: new Date(page.readAt), passage: sentence, kind: fact.kind, via: fact.url,
    ...(fact.about === undefined ? {} : { about: fact.about }),
    ...aged({ ...datesOf(page), passage: sentence, timeliness: fact.timeliness, eventOn: fact.eventOn }),
  };
}

/** The page's sentence for the passage, looked for past the claims call's cut where the words before it hold none. */
const statedOn = (page: ReadPage, passage: string): string | null =>
  originalSentence(passage, page.text) ?? (page.rest === undefined ? null : originalSentence(passage, `${page.text} ${page.rest}`));

/** The page `href` leads to that states the passage's figures in its own sentence: a linked page that repeats it in
 *  turn, linking its own source beside it, is followed toward the publisher. `null` where the first does not state it. */
async function publisherOf(passage: string, href: string, read: ReadOriginal): Promise<{ page: ReadPage; sentence: string } | null> {
  const first = await read(href);
  const said = first === null ? null : statedOn(first, passage);
  if (first === null || said === null) return null;
  let found = { page: first, sentence: said };
  for (let hop = 1; hop < HOPS; hop++) {
    const next = found.page.sourced?.find((block) => block.text.includes(found.sentence))?.hrefs[0];
    const deeper = next === undefined ? null : await read(next);
    const stated = deeper === null ? null : statedOn(deeper, passage);
    if (deeper === null || stated === null) break;
    found = { page: deeper, sentence: stated };
  }
  return found;
}

/** The outside pages the passage's own block links on the page it was read from. */
function linkedFrom(fact: MarketFact, pages: readonly { url: string; sourced?: readonly SourcedBlock[] }[]): string[] {
  const blocks = pages.find((page) => page.url === fact.url)?.sourced ?? [];
  return blocks.find((block) => block.text.includes(fact.passage) || fact.passage.includes(block.text))?.hrefs ?? [];
}

/** The addresses a page's sources count: a page whose only claims are second-hand is a supporting source. */
export function sourcingUrls(claims: readonly Pick<PackClaim, "url" | "secondHand">[]): string[] {
  return [...new Set(claims.filter((claim) => claim.secondHand !== true).map((claim) => claim.url))];
}

/** Whether a claim is a rival's price read too long ago to state: more than `RIVAL_PRICE_MAX_AGE_D`
 * days before `now`. A date that cannot be read is not an age. */
export function staleRivalPrice(claim: Pick<PackClaim, "kind" | "readAt">, now: Date): boolean {
  if (claim.kind !== "rival_pricing") return false;
  const read = Date.parse(claim.readAt);
  return !Number.isNaN(read) && now.getTime() - read > RIVAL_PRICE_MAX_AGE_D * DAY_MS;
}

/** Whether an address may never be a page's grounding or one of its sources, on any site: a
 * sign-in, account, basket, checkout or legal page (SPEC §7). The read of the customer's own pages
 * leaves them out already (`./grounding.ts`); this holds the same line for everything else the
 * pack carries an address for. A competitor's own terms (`product`) are what its refund and tax are read off. */
export function neverASource(url: string, product?: string): boolean {
  return isAccountPage(url) || (product === undefined && derivePurpose({ url, title: "", h1: "" }) === "legal");
}
