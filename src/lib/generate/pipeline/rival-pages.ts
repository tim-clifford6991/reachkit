// Where a rival's own pages are, as its home page's links and its sitemap name them: no address is guessed.
import { RESEARCH } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import { pagePathAlternation } from "@/lib/locale/language";
import { anchorsOf, fetchBody } from "./read-page";
import { namedIn } from "./source-tier";

export type RivalPageKind = "rival_pricing" | "rival_features";
export const RIVAL_PAGE_KINDS: readonly RivalPageKind[] = ["rival_pricing", "rival_features"];
/** What the first segment of a rival's own address, or a link's whole
 *  label, has to say for the page to be its pricing page, or its product or
 *  features page. `/blog/pricing-update` is neither. */
const RIVAL_SEGMENT_RES = {
  rival_pricing: new RegExp(`^(?:pricing|prices?|plans?|${pagePathAlternation("pricing")})(?![a-z])`, "i"),
  rival_features: new RegExp(`^(?:features?|products?|platform|${pagePathAlternation("features", "product")})(?![a-z])`, "i"),
} as const;
/** The other pages a buyer weighs before paying: the terms, what it works with, how it delivers, its help. */
const BEFORE_PAYING_RE = /^(?:terms|refund|return|guarantee|warrant|faq|help|integration|connector|deliver|shipping|agb|garantie|rueckgabe|rückgabe|hilfe|integrationen|lieferung|versand)/i;
const PRICE_WORD_RE = new RegExp(`(?:^|-)(?:pricing|prices?|costs?|${pagePathAlternation("pricing")})(?:-|$)`, "i");
const RIVAL_LABEL_RES = {
  rival_pricing: new RegExp(`^(?:pricing|plans|${pagePathAlternation("pricing")})$`, "i"),
  rival_features: new RegExp(`^(?:features|product|platform|${pagePathAlternation("features", "product")})$`, "i"),
} as const;
const LOC_RE = /<loc>\s*(?:<!\[CDATA\[\s*)?([^<\]\s]+)/gi;
const FILE_RE = /\.(?!html?$)[a-z0-9]{2,5}$/i;

/**
 * The rival's own page of this kind, as the rival names it: among the links of its home page and
 * then the addresses of its sitemap, the one on its own host whose first path segment — or whose
 * link's label — names the kind. `/pricing` is taken before `/pricing-agencies`, a shallower
 * address before a deeper one, and a link before a sitemap entry. `null` where the rival names
 * none: no address is guessed.
 */
export function rivalPage(
  kind: RivalPageKind,
  domain: string,
  home: { html: string; url: string } | null,
  sitemap: readonly string[]
): string | null {
  let best: { url: string; rank: number } | null = null;
  for (const { url, segments, label } of ownAddresses(domain, home, sitemap)) {
    const first = segments[0]!, named = RIVAL_SEGMENT_RES[kind].exec(first);
    if (named === null && !RIVAL_LABEL_RES[kind].test(label)) continue;
    const rank = (named !== null && named[0].length === first.length ? 0 : 100) + Math.min(segments.length, 99);
    if (best === null || rank < best.rank) best = { url, rank };
  }
  return best?.url ?? null;
}

/** The pages on a rival's own host, its home page's links before its sitemap's addresses, each with the link's label. */
function ownAddresses(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[]): { url: string; segments: string[]; label: string }[] {
  const hosts = new Set([domain, ...(home === null ? [] : [hostOf(home.url)])]);
  return [...(home === null ? [] : anchorsOf(home.html)), ...sitemap.map((href) => ({ href, label: "" }))].flatMap(({ href, label }) => {
    if (!URL.canParse(href, home?.url ?? `https://${domain}/`)) return [];
    const url = new URL(href, home?.url ?? `https://${domain}/`), segments = url.pathname.split("/").filter(Boolean);
    return segments.length === 0 || !hosts.has(hostOf(url.href)) || FILE_RE.test(url.pathname) ? [] : [{ url: `${url.origin}${url.pathname}`, segments, label }];
  });
}

/** A rival's own article on its prices, read where its pricing page states none; never one that names another product. */
export function priceArticle(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[], others: readonly { domain: string; name?: string | null }[]): string | null {
  return ownAddresses(domain, home, sitemap).find(({ segments }) => segments.length > 1 && PRICE_WORD_RE.test(segments.at(-1)!) && !/(?:^|-)(?:vs|versus|alternatives?|alternativen?)(?:-|$)/i.test(segments.at(-1)!) && namedIn(segments.at(-1)!, others).length === 0)?.url ?? null;
}

/** The pages a buyer weighs before paying, for a comparison with this one rival: the shallowest first, one of each kind. */
export function beforePaying(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[]): string[] {
  const kinds = new Map<string, { url: string; depth: number }>();
  for (const { url, segments, label } of ownAddresses(domain, home, sitemap)) {
    const kind = (BEFORE_PAYING_RE.exec(segments[0]!) ?? BEFORE_PAYING_RE.exec(label))?.[0].toLowerCase();
    // The terms say what is given back and what is added to the price, however deep they stand.
    const depth = kind === undefined || !/^(?:terms|refund|return|agb|rueckgabe|rückgabe)/.test(kind) ? segments.length : 0;
    if (kind !== undefined && depth < (kinds.get(kind)?.depth ?? Infinity)) kinds.set(kind, { url, depth });
  }
  return [...new Set([...kinds.values()].sort((x, y) => x.depth - y.depth).map((page) => page.url))].slice(0, RESEARCH.beforePaying);
}

/** The addresses a rival's sitemap lists: `/sitemap.xml`, else the one its
 *  `robots.txt` names; an index is followed into its first few sitemaps on
 *  the rival's own host. Empty where it publishes none. */
async function sitemapOf(home: string): Promise<string[]> {
  const locs = (xml: string): string[] => [...xml.matchAll(LOC_RE)].map((match) => match[1]!.replace(/&amp;/g, "&"));
  let first = await fetchBody(new URL("/sitemap.xml", home).href);
  if (first === null || !/<(?:urlset|sitemapindex)\b/i.test(first.html)) {
    const robots = await fetchBody(new URL("/robots.txt", home).href);
    const named = robots === null ? undefined : /^[ \t]*sitemap:[ \t]*(\S+)/im.exec(robots.html)?.[1];
    first = named === undefined ? null : await fetchBody(named);
  }
  if (first === null) return [];
  if (!/<sitemapindex\b/i.test(first.html)) return locs(first.html).slice(0, RESEARCH.sitemapUrls);
  const host = hostOf(first.url);
  const children = locs(first.html).filter((url) => hostOf(url) === host).slice(0, RESEARCH.sitemaps);
  const read = await Promise.all(children.map((url) => fetchBody(url)));
  return read.flatMap((child) => (child === null ? [] : locs(child.html))).slice(0, RESEARCH.sitemapUrls);
}

/** A rival's home page and its sitemap's addresses, the sitemap asked for where the home page opened. */
export async function rivalSite(domain: string): Promise<[home: Awaited<ReturnType<typeof fetchBody>>, sitemap: string[]]> {
  const asked = `https://${domain}/`, home = await fetchBody(asked, true);
  return [home, await sitemapOf(home?.openedAt ?? asked)];
}
