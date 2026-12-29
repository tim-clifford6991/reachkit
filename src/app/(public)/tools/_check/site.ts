// What the two tools about a whole website read beside its home page: the rules in its robots.txt, a few more of its
// pages, and whether it has a sitemap. All through `safeFetch`, robots.txt respected; nothing is stored or paid for.
import { readRobots, safeFetch, type FetchOutcome } from "@/lib/egress";
import { robotsBlock } from "@/lib/egress/robots";
import { withRobotsMemo } from "@/lib/egress/robots-memo";
import type { RobotsPolicy } from "@/lib/egress/types";
import { hostOf } from "@/lib/host";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { parseMarkup } from "@/lib/markup";
import { notTheSiteOf } from "@/lib/measure/challenge";
import { dedupeKey, inScopeUrl } from "@/lib/site-profile/crawl-address";
import { isGone } from "@/lib/site-profile/crawl-reader";
import { derivePurpose } from "@/lib/site-profile/purpose";
import type { Fact, ReaderRule, ShutBy } from "./facts";
import { linksOf } from "./lines";
import type { SitePage } from "./read";

export type SiteRules = RobotsPolicy | { readonly ok: false; readonly reason: string };

/** The most pages read beside the home page, and how long they may take together. */
const MORE_PAGES = 4;
const MORE_MS = 8_000;

const fetchOne = (url: string, signal: AbortSignal): Promise<FetchOutcome> => safeFetch(url, { userAgent: "reachkit-measure", timeoutMs: MORE_MS, signal });

export const rulesOf = (url: string): Promise<SiteRules> => readRobots(new URL(url).origin);

/** A rule may be as long as its file; this much names it. */
const RULE_SHOWN = 80;

/** The line in the site's rules that keeps a reader from this address, as written there. Rules that could not be read shut nobody out. */
export function shutBy(rules: SiteRules, agent: string, url: string): ShutBy | null {
  const { pathname, search } = new URL(url);
  const block = rules.ok ? robotsBlock(rules, [agent], `${pathname}${search}`) : null;
  if (block === null) return null;
  const pattern = block.pattern.length > RULE_SHOWN ? `${block.pattern.slice(0, RULE_SHOWN)}…` : block.pattern;
  return { line: `Disallow: ${pattern}`, group: `User-agent: ${block.agent === "*" ? "*" : agent}` };
}

export const letsIn = (rules: SiteRules, agent: string, url: string): boolean => shutBy(rules, agent, url) === null;

/** The reader each AI beside ChatGPT searches with, by its maker's own page, each read 2026-12-29. The Gemini app is left
 *  out: Google names no reader for it, only a token that Googlebot's reading is used under.
 *  https://support.claude.com/en/articles/8896518
 *  https://docs.perplexity.ai/docs/resources/perplexity-crawlers
 *  https://developers.google.com/search/docs/fundamentals/gen-ai-controls
 *  https://blogs.bing.com/webiq/2026/11/web-iq-is-now-broadly-available-build-better-agents-that-keep-up-with-the-world/ */
const OTHER_READERS = { claude: "Claude-SearchBot", perplexity: "PerplexityBot", google: "Googlebot", copilot: "Bingbot" } as const;

/** What the rules say to each of them; nothing where the rules could not be read. */
export function otherReaders(rules: SiteRules, url: string): ReaderRule[] {
  if (!rules.ok) return [];
  return (["claude", "perplexity", "google", "copilot"] as const).map((ai) => ({ ai, shut: shutBy(rules, OTHER_READERS[ai], url) }));
}

/** Whether what came back is an error or a protection's page, and none of the site's own. */
export const notTheSite = (page: SitePage): boolean => notTheSiteOf(page) !== null;

/** The pages worth reading for what the home page did not say, from its own links: the page named for a missing fact
 *  first, then the site's top pages in the order it links them, which serves a language we hold no words of. */
export function pagesFor(home: SitePage, missing: readonly Fact[]): string[] {
  if (missing.length === 0) return [];
  const site = registrableDomain(home.url);
  const reach = missing.some((fact) => fact === "where" || fact === "contact" || fact === "hours");
  const wanted = new Map<string, number>();
  const root = parseMarkup(home.html);
  for (const { href, label } of root === null ? [] : linksOf(root)) {
    const url = inScopeUrl(href, home.url, site);
    const key = url === null ? null : dedupeKey(url);
    if (url === null || key === null || key === dedupeKey(home.url) || hostOf(url) !== hostOf(home.url)) continue;
    const rank = rankOf(url, label, { reach, prices: missing.includes("prices") });
    if (rank !== null && rank < (wanted.get(key) ?? Infinity)) wanted.set(key, rank);
  }
  return [...wanted].sort(([, a], [, b]) => a - b).slice(0, MORE_PAGES).map(([url]) => url);
}

function rankOf(url: string, label: string, wants: { reach: boolean; prices: boolean }): number | null {
  const { pathname, search } = new URL(url);
  // A German legal notice must name the business and its address, so it is read; no other legal page is.
  if (/impressum|imprint/i.test(pathname)) return wants.reach ? 1 : null;
  const purpose = derivePurpose({ url, title: label, h1: "" });
  if (purpose === "legal" || purpose === "blog") return null;
  if (purpose === "pricing") return wants.prices ? 0 : null;
  // One stem names this page in most languages of Europe: contact, contacto, contatti, kontakt.
  if (purpose === "contact" || /[ck]onta[ck]?t/i.test(pathname)) return wants.reach ? 0 : null;
  if (search !== "" || pathname.split("/").filter((part) => part !== "").length > 2) return null;
  return purpose === "other" ? 3 : 2;
}

/** The pages of `urls` that opened, in their order; two links may lead to one page. */
export async function readMore(urls: readonly string[]): Promise<SitePage[]> {
  const signal = AbortSignal.timeout(MORE_MS);
  const read = await withRobotsMemo(() => Promise.all(urls.map((url) => fetchOne(url, signal))));
  const pages = read.flatMap((page) => (page.ok && !notTheSite(page) ? [page] : []));
  return [...new Map(pages.map((page) => [dedupeKey(page.url), page])).values()];
}

/** Whether the site has no list of its pages: none named in robots.txt and none at the usual address. A read that failed says nothing. */
export async function lacksSitemap(home: SitePage, rules: SiteRules): Promise<boolean> {
  if (!rules.ok || rules.sitemaps.length > 0) return false;
  return isGone(await fetchOne(new URL("/sitemap.xml", home.url).toString(), AbortSignal.timeout(MORE_MS)));
}

