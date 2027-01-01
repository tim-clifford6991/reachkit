// Where a rival's own pages are, as its home page's links and its sitemap name them: no address is guessed.
import { RESEARCH } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import { pagePathAlternation } from "@/lib/locale/language";
import { topicWords } from "@/lib/opportunities/intent";
import { derivePurpose } from "@/lib/site-profile/purpose";
import { anchorsOf, fetchBody } from "./read-page";
import { namedIn } from "./source-tier";

type RivalPageKind = "rival_pricing" | "rival_features";
/** A page is named by a whole name, `/pricing` or "Plans & pricing", never by one a longer name begins with. */
const whole = (words: string): RegExp => new RegExp(`^(?:(?:our|all|unsere)-)?(?:${words})(?:-(?:and-|und-)?(?:${words}))*$`, "i");
const NAMES = {
  pricing: whole(`pricing|prices?|plans?|price-list|${pagePathAlternation("pricing")}`),
  features: whole(`features?|products?|platform|products-(?:and-)?services|${pagePathAlternation("features", "product")}`),
  /** What a business with no product page sells: a tradesperson's or an agency's services, a shop's shelves, a café's menu. */
  offer: whole("services?|solutions?|what-we-do|treatments|practice-areas|menus?|shop|store|collections?|catalog(?:ue)?"),
  about: whole(`about|about-us|our-story|who-we-are|${pagePathAlternation("about")}`),
} as const;
/** The other pages a buyer weighs before paying: the terms, what it works with, how it delivers, its help. */
const BEFORE_PAYING_RE = /^(?:terms|refund|return|guarantee|warrant|faq|help|integration|connector|deliver|shipping|agb|garantie|rueckgabe|rückgabe|hilfe|integrationen|lieferung|versand)/i;
const PRICE_WORD_RE = new RegExp(`(?:^|-)(?:pricing|prices?|costs?|${pagePathAlternation("pricing")})(?:-|$)`, "i");
const LOC_RE = /<loc>\s*(?:<!\[CDATA\[\s*)?([^<\]\s]+)/gi;
const FILE_RE = /\.(?!html?$)[a-z0-9]{2,5}$/i;

/**
 * A rival's main pages, as its home page's links and then its sitemap name them: its pricing page and its product or
 * features page, a shallower address before a deeper one and an address before a link's label. On a page that compares,
 * `market` holds the market's words, and a company with no product page is read from the offer nearest them, else its
 * home page. Of the one competitor a comparison is with (`paired`), its home page and what a buyer weighs before paying
 * are read too; where it has no one product page, so are two offers and its about page.
 */
export function mainPages(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[], market: readonly string[] | null, paired: boolean): { kind: RivalPageKind; url: string }[] {
  // A post is no main page, whatever its link's label opens on.
  const own = ownAddresses(domain, home, sitemap).filter(({ url }) => derivePurpose({ url, title: "", h1: "" }) !== "blog"), wanted = topicWords((market ?? []).join(" "));
  const named = (name: RegExp, nearest = paired) =>
    own
      .flatMap(({ url, segments, label }) => {
        const by = name.test(segments[0]!) ? 0 : name.test(label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")) ? 1 : null;
        return by === null ? [] : [{ url, by, depth: segments.length, near: [...topicWords(segments.join(" ").replace(/-/g, " "))].filter((word) => wanted.has(word)).length }];
      })
      .sort((x, y) => x.by - y.by || x.depth - y.depth || (nearest ? y.near - x.near : 0));
  const features = named(NAMES.features)[0];
  const offers = onePerPage(named(NAMES.offer, true)), homes = home === null ? [] : [home];
  const ofPaired = () => [...(features?.depth === 1 ? [] : [...offers.slice(0, RESEARCH.offerPages - (features === undefined ? 0 : 1)), ...named(NAMES.about).slice(0, 1)]), ...homes, ...beforePaying(own)];
  const asFeatures = [...(features === undefined ? [] : [features]), ...(paired ? ofPaired() : market === null || features !== undefined ? [] : [...offers, ...homes].slice(0, 1))];
  // One page that is both is read once.
  return onePerPage([...named(NAMES.pricing).slice(0, 1).map(({ url }) => ({ kind: "rival_pricing" as const, url })), ...asFeatures.map(({ url }) => ({ kind: "rival_features" as const, url }))]);
}

function onePerPage<T extends { url: string }>(pages: readonly T[]): T[] {
  const bare = (url: string): string => url.replace(/\/$/, "");
  return pages.filter((page, index) => pages.findIndex((other) => bare(other.url) === bare(page.url)) === index);
}

interface OwnAddress { url: string; segments: string[]; label: string }
/** The pages on a rival's own host, its home page's links before its sitemap's addresses, each with the link's label and
 *  its path's names: without a file ending, or the `/pages/` a shop system files every page under. */
function ownAddresses(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[]): OwnAddress[] {
  const hosts = new Set([domain, ...(home === null ? [] : [hostOf(home.url)])]);
  return [...(home === null ? [] : anchorsOf(home.html)), ...sitemap.map((href) => ({ href, label: "" }))].flatMap(({ href, label }) => {
    if (!URL.canParse(href, home?.url ?? `https://${domain}/`)) return [];
    const url = new URL(href, home?.url ?? `https://${domain}/`), segments = url.pathname.replace(/\.html?$/i, "").replace(/^\/pages(?=\/.)/, "").split("/").filter(Boolean);
    return segments.length === 0 || !hosts.has(hostOf(url.href)) || FILE_RE.test(url.pathname) ? [] : [{ url: `${url.origin}${url.pathname}`, segments, label }];
  });
}

/** A rival's own article on its prices, read where its pricing page states none; never one that names another product. */
export function priceArticle(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[], others: readonly { domain: string; name?: string | null }[]): string | null {
  return ownAddresses(domain, home, sitemap).find(({ segments }) => segments.length > 1 && PRICE_WORD_RE.test(segments.at(-1)!) && !/(?:^|-)(?:vs|versus|alternatives?|alternativen?)(?:-|$)/i.test(segments.at(-1)!) && namedIn(segments.at(-1)!, others).length === 0)?.url ?? null;
}

/** The pages a buyer weighs before paying: the shallowest first, one of each kind. */
function beforePaying(own: readonly OwnAddress[]): { url: string }[] {
  const kinds = new Map<string, { url: string; depth: number }>();
  for (const { url, segments, label } of own) {
    const kind = (BEFORE_PAYING_RE.exec(segments[0]!) ?? BEFORE_PAYING_RE.exec(label))?.[0].toLowerCase();
    // The terms say what is given back and what is added to the price, however deep they stand.
    const depth = kind === undefined || !/^(?:terms|refund|return|agb|rueckgabe|rückgabe)/.test(kind) ? segments.length : 0;
    if (kind !== undefined && depth < (kinds.get(kind)?.depth ?? Infinity)) kinds.set(kind, { url, depth });
  }
  return onePerPage([...kinds.values()].sort((x, y) => x.depth - y.depth)).slice(0, RESEARCH.beforePaying);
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
