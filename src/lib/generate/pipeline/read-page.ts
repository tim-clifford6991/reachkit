// SPEC §7 *Two pools of facts* — the one reader of outside pages: the ledger first, then the network, at 0¢. What it
// reads is kept whole, so a page read once is used until `RESEARCH.freshnessDays` pass, whether or not it still answers.
import { parseMarkup } from "@/lib/markup";
import { HEADINGS_PER_PAGE, RESEARCH, RESEARCH_READ } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { safeFetch } from "@/lib/egress";
import { hostOf } from "@/lib/host";
import { isPlatformDomain, nameLetters, registrableDomain } from "@/lib/market/rivals/domains";
import { brandOf } from "@/lib/market/questions/select";
import { elementsOf, visibleText, withoutElements } from "@/lib/measure/parse";
import { openSite } from "@/lib/site-address";
import { datedOf, datesOf, type PageDates } from "./dated";
import { reportedPages, sourcedBlocks, type SourcedBlock } from "./original";

/** The `fetches.source` of every outside page read. */
export const RESEARCH_READ_SOURCE = "generate.research.read";

export interface ReadPage extends PageDates {
  url: string;
  title: string;
  /** Its first `RESEARCH.readWords` words. */
  text: string;
  /** The words after them. */
  rest?: string;
  readAt: string;
  /** Its H2 and H3 headings. */
  headings?: string[];
  /** Its passages that state a figure and link another site. */
  sourced?: SourcedBlock[];
  /** The pages of other publishers it reports on. */
  reports?: string[];
  /** The products it links by name. */
  links?: ProductLink[];
}

/** A product a page links by words that spell the product's own domain. */
interface ProductLink {
  domain: string;
  name: string;
}

/** What an address answered with, or `null` where it did not answer. A home page is asked for as `openSite` does.
 *  Nothing is thrown: a page that cannot be read is not a fact. */
export async function fetchBody(url: string, home = false): Promise<{ url: string; html: string; readAt: Date; type: string; openedAt?: string } | null> {
  try {
    const ask = (at: string) => safeFetch(at, { userAgent: "reachkit-measure", timeoutMs: RESEARCH.readTimeoutMs });
    const { outcome, openedAt } = home ? await openSite(url, ask) : { outcome: await ask(url), openedAt: undefined };
    return outcome.ok ? { ...(openedAt === undefined ? {} : { openedAt }), url: outcome.url, html: outcome.html, readAt: outcome.readAt, type: outcome.headers["content-type"] ?? "" } : null;
  } catch {
    return null;
  }
}

/** HTML by its stated type, or by its markup where it states none: a PDF decoded as text is no page. */
const isHtml = (body: { html: string; type: string }): boolean => (body.type === "" ? /<(?:!doctype html|html|body)\b/i.test(body.html) : /html/i.test(body.type));


/** A page's own content: its `<main>`, else every `<article>`, where it has one, without navigation, header, footer or sidebar. */
function contentOf(html: string): string {
  const articles = elementsOf(html, ["article"]).map((each) => each.inner);
  const scoped = elementsOf(html, ["main"])[0]?.inner ?? (articles.length > 0 ? articles.join("\n") : html);
  return withoutElements(scoped, ["nav", "header", "footer", "aside"]);
}

/**
 * The H2 and H3 headings of a page, in order, read off its own content. Each once, as a reader sees it.
 * Code only: the page was already read.
 */
function headingsOf(html: string): string[] {
  const body = contentOf(html);
  const seen = new Set<string>();
  const headings: string[] = [];
  for (const heading of elementsOf(body, ["h2", "h3"])) {
    const text = visibleText(heading.inner).replace(/\s+/g, " ").trim();
    const key = text.toLowerCase();
    if (text === "" || text.length > 120 || seen.has(key)) continue;
    seen.add(key);
    headings.push(text);
    if (headings.length >= HEADINGS_PER_PAGE) break;
  }
  return headings;
}

/** Every `<a href>` of a page and the words it carries; an empty or in-page `#…` address goes nowhere. */
export function anchorsOf(html: string): { href: string; label: string }[] {
  const anchors = (parseMarkup(html)?.querySelectorAll("a[href]") ?? []).map((a) => ({ href: a.getAttribute("href")?.trim() ?? "", label: visibleText(a.innerHTML).trim() }));
  return anchors.filter((anchor) => anchor.href !== "" && !anchor.href.startsWith("#"));
}

/** The shortest run of a link's words that spells the product: its domain's
 *  own label ("Wix", "Visit Wix") or the whole domain ("Peec AI" for
 *  peec.ai). `null` where no run of it does. */
function productName(label: string, domain: string): string | null {
  const words = label.split(/\s+/).filter(Boolean), spelled = new Set([brandOf(domain), nameLetters(domain)]);
  for (let from = 0; from < words.length; from++) {
    const best = [4, 3, 2, 1].map((size) => words.slice(from, from + size).join(" ")).find((run) => spelled.has(nameLetters(run)));
    if (best !== undefined) return best.replace(/[.,:;!?)]+$/, "");
  }
  return null;
}

/** The products a page links by name, each once: never its own site, a listing site or a platform. */
function productLinks(html: string, pageUrl: string): ProductLink[] {
  const site = registrableDomain(pageUrl) ?? hostOf(pageUrl);
  const found = new Map<string, string>();
  for (const link of anchorsOf(html)) {
    let url: URL;
    try {
      url = new URL(link.href, pageUrl);
    } catch {
      continue;
    }
    const domain = /^https?:$/.test(url.protocol) ? registrableDomain(url.hostname) : null;
    if (domain === null || domain === site || found.has(domain) || brandOf(domain).length < 3 || isPlatformDomain(domain)) continue;
    const name = productName(link.label, domain);
    if (name !== null) found.set(domain, name);
  }
  return [...found].map(([domain, name]) => ({ domain, name }));
}

/** One page off the network, dated from its own markup, or `null` where it did not answer with enough HTML to read. */
export async function fetchPage(url: string): Promise<ReadPage | null> {
  const body = await fetchBody(url);
  if (body === null || !isHtml(body)) return null;
  const split = (html: string): string[] => visibleText(html).split(/\s+/).filter(Boolean);
  // A menu is no text to cite: a guide's own words are what the limit counts, unless its markup marks too few to be the page.
  const own = split(contentOf(body.html)), whole = own.length < RESEARCH_READ.words, words = whole ? split(body.html) : own;
  if (words.length < RESEARCH.minWords) return null;
  const root = parseMarkup(body.html);
  if (root === null) return null;
  const title = visibleText(root.querySelector("title")?.innerHTML ?? "").trim();
  return {
    url: body.url,
    title: title.length === 0 ? hostOf(body.url) : title,
    text: words.slice(0, RESEARCH.readWords).join(" "),
    ...(words.length > RESEARCH.readWords ? { rest: words.slice(RESEARCH.readWords).join(" ") } : {}),
    readAt: body.readAt.toISOString(),
    headings: headingsOf(body.html),
    sourced: sourcedBlocks(body.html, body.url),
    reports: reportedPages(whole ? body.html : contentOf(body.html), { url: body.url, title }),
    links: productLinks(body.html, body.url),
    ...datesOf(datedOf(body.html, { url: body.url, readAt: body.readAt })),
  };
}

class Unread extends Error {}

/** A page as the ledger holds it, else read now and ledgered under the address asked for; `null` where it does not
 *  read. A page that states no date takes `serp`, the day its search result gave it. */
export async function readPage(c: CostContext, url: string, serp?: string): Promise<ReadPage | null> {
  const row = await c.recordFetch<ReadPage>({
    source: RESEARCH_READ_SOURCE,
    cacheKey: url,
    freshnessDays: RESEARCH.freshnessDays,
    costCents: 0,
    // A row without its links, or whose reports are not addresses, was kept in an older shape and cannot stand in for a read.
    unusable: (payload) => (payload as ReadPage).links === undefined || (payload as ReadPage).reports?.some((url) => typeof url !== "string") === true,
    run: async () => {
      const page = await fetchPage(url);
      if (page === null) throw new Unread(url);
      return page;
    },
  }).catch((error: unknown) => {
    if (error instanceof Unread) return null;
    throw error;
  });
  if (row === null || "skipped" in row) return null;
  const page = row.payload;
  return serp === undefined || page.datedBy !== undefined ? page : { ...page, ...datedOf("", { url: page.url, readAt: new Date(page.readAt), serp }) };
}
