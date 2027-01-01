// SPEC §7 — what a hosted page tells a machine about itself: the share tags, the structured data,
// the feed link.
//
// **Hygiene, not a lever.** The structured data restates what the page
// visibly shows and nothing else: the title, the byline, the two dates, the
// business in the header, the three parts of the breadcrumb, and on the
// index the cards it lists. Markup that says more than the page does can be
// read as spam, on a domain that is not ours.
//
// Every address here is on the customer's own host. None names ReachKit.
import type { Metadata } from "next";
import { META_DESCRIPTION } from "@/lib/config/constants";
import type { Language } from "@/lib/locale/locales";
import { copy, copyInto, readerLanguage, readerTag } from "@/lib/presentation/copy/reader";
import type { HostedListing, HostedPage } from "@/lib/publish/destinations/hosted";
import { OG_SIZE, pictureVersion } from "@/app/(public)/_seo/picture";
import { indexPathOf, LOGO_PATH, mainSiteOf, phoneNumberOf, servesOf, type HostedBusiness } from "./chrome";
import { pageAuthorOf } from "./author";
import { FEED_PATH, indexHref } from "./present";

/** The generated share image (`../share.img`): the index's at the path
 *  itself, a page's one segment under it. The name carries a dot, which no
 *  page's address does, so it can never stand in front of a page. */
export const SHARE_IMAGE_PATH = "/share.img";

const FEED_TYPE = "application/rss+xml";
const SCHEMA_CONTEXT = "https://schema.org";

/** `https://{host}`, off an address already composed on that host. */
export function originOf(address: string): string {
  return new URL(address).origin;
}

/** The customer's icon on their own host (`../icon.img`): their kept logo where it is a square a
 * result can show, else the first letter of their name on a tile. Never ours, and never an address
 * that answers 404 on a host that serves a site. */
export const ICON_PATH = "/icon.img";

/** The shapes the share image is drawn in: the card a pasted link unfurls as, and the 16:9,
 * 4:3 and 1:1 that Google's article markup asks for, each at least 1,200 wide. The card's 1200×630
 * is not 16:9, so the article markup never offers it. */
export const SHARE_SHAPES = {
  wide: OG_SIZE,
  "16x9": { width: 1200, height: 675 },
  "4x3": { width: 1200, height: 900 },
  "1x1": { width: 1200, height: 1200 },
} as const;
export type ShareShape = keyof typeof SHARE_SHAPES;

/** The shapes `BlogPosting.image` offers: the article markup's three. */
const ARTICLE_SHAPES: readonly ShareShape[] = ["16x9", "4x3", "1x1"];

/** The query a shape other than the card's is asked with. */
export const SHARE_SHAPE_PARAM = "shape";

/** `says` is the title the picture draws, so a new title is a new address. */
export function shareImageUrl(origin: string, slug: string | null, says: string, shape: ShareShape = "wide"): string {
  const path =
    slug === null ? `${origin}${SHARE_IMAGE_PATH}` : `${origin}${SHARE_IMAGE_PATH}/${encodeURIComponent(slug)}`;
  const version = `v=${pictureVersion(says)}`;
  return shape === "wide" ? `${path}?${version}` : `${path}?${SHARE_SHAPE_PARAM}=${shape}&${version}`;
}

/** What every hosted head says to a crawler beside its canonical: its
 *  pictures may be shown large (Discover asks for it), and its icon is the
 *  customer's. */
export const HEAD_SIGNALS = {
  robots: { "max-image-preview": "large" },
  icons: { icon: ICON_PATH },
} satisfies Metadata;

/** The index's title, which is also the feed's name in a reader. A route
 *  that draws no page (the feed) names the site's language itself; a later
 *  page names itself, so no two pages of the list share one title. */
export function indexTitle(business: HostedBusiness, language: Language = readerLanguage(), paging = ""): string {
  return [copyInto(language, "hosted.index.heading"), paging, business.name].filter((part) => part !== "").join(" · ");
}

const ELLIPSIS = "…";

/** A line as one closed sentence: one space between words, a capital first,
 *  and a full stop where it ends on none. */
function sentenceOf(line: string): string {
  const text = line.replace(/\s+/g, " ").trim();
  if (text === "") return "";
  const closed = /[.!?]$/.test(text) ? text : `${text}.`;
  return closed.charAt(0).toUpperCase() + closed.slice(1);
}

/**
 * The index's description: what the business does, then what this page of it is, in 120–155
 * characters. It is written from the business's line and never from an answer to a setup question.
 * A line too long for a result is cut at a word; a business with no line has the one sentence it
 * can honestly have, and nothing is padded to reach the length.
 */
export function indexDescription(business: HostedBusiness, language: Language = readerLanguage(), paging = ""): string {
  // A later page's sentence is kept whole, so the rest gives up its room.
  const tail = paging === "" ? "" : ` ${sentenceOf(paging)}`;
  const max = META_DESCRIPTION.max - tail.length;
  const lead = copyInto(language, "hosted.index.description", { publisher: business.name });
  const does = sentenceOf(business.line ?? "");
  if (does === "") return `${lead}${tail}`;
  if (does.length > max) {
    const cut = does.slice(0, max - ELLIPSIS.length);
    return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:.]$/, "")}${ELLIPSIS}${tail}`;
  }
  const both = `${does} ${lead}`;
  return `${does.length < META_DESCRIPTION.min && both.length <= max ? both : does}${tail}`;
}

/** A schema object as a script body. Next's own JSON-LD guidance:
 *  `JSON.stringify` does not escape a `<`, and every value here is
 *  customer- or model-written text. */
export function jsonLd(schema: Record<string, unknown>): string {
  return JSON.stringify(schema).replace(/</g, "\\u003c");
}

/** The author the page prints. A page with no recorded byline prints the business's name, and is
 * authored by the publisher, named by its `@id` alone; a recorded one is the founder's own name,
 * with their line where they gave one, the business they work for as the one Organization the
 * publisher is, and the main site's page and profiles of theirs where it has them. */
function authorOf(byline: string | null, business: HostedBusiness): Record<string, unknown> {
  const person = pageAuthorOf(byline, business);
  if (person === null) {
    return { "@id": organizationIdOf(business) };
  }
  return {
    "@type": "Person",
    name: person.name,
    ...(person.jobTitle === null ? {} : { jobTitle: person.jobTitle }),
    ...(person.place === null ? {} : { workLocation: { "@type": "Place", name: person.place } }),
    worksFor: { "@id": organizationIdOf(business) },
    ...(person.url === null ? {} : { url: person.url }),
    ...(person.sameAs.length === 0 ? {} : { sameAs: person.sameAs }),
  };
}

/** The business's one entity (SPEC §7): the `@id` the main site's own markup declares, else
 * `{home}#organization`, so the content host and the main site name one Organization. */
export function organizationIdOf(business: HostedBusiness): string {
  return business.mainSite?.organization.id ?? `${mainSiteOf(business)}#organization`;
}

/** The business in the header, as the main site states it: its `@id` and
 *  type (`Plumber`), its canonical home, its own logo where its markup names
 *  one (else the kept logo), and the profiles the main site itself links to
 *  — never one it does not. Its line and the place it serves are the about
 *  card's, so a same-named business elsewhere is told apart by visible text. */
function publisherOf(business: HostedBusiness, origin: string): Record<string, unknown> {
  const declaredLogo = business.mainSite?.organization.logo ?? null;
  const place = servesOf(business);
  const sameAs = business.mainSite?.sameAs ?? [];
  // Every hosted page's header shows the stored number, written as here.
  const telephone = phoneNumberOf(business), address = business.own?.address ?? null;
  return {
    // Google asks a name and an address of a local business.
    "@type": business.mainSite?.organization.type ?? (address === null ? "Organization" : "LocalBusiness"),
    "@id": organizationIdOf(business),
    name: business.name,
    url: mainSiteOf(business),
    ...(business.line === null ? {} : { description: business.line }),
    ...(place === null ? {} : { areaServed: { "@type": "Place", name: place } }),
    ...(declaredLogo !== null
      ? { logo: { "@type": "ImageObject", url: declaredLogo } }
      : business.logoType === null
        ? {}
        : { logo: { "@type": "ImageObject", url: `${origin}${LOGO_PATH}` } }),
    ...(sameAs.length === 0 ? {} : { sameAs: [...sameAs] }),
    ...(telephone === null ? {} : { telephone }),
    ...(address === null ? {} : { address }),
  };
}

/** `BlogPosting`, on every article: what the page is, from what it states. It carries no
 * `description`: the meta description is written for a search result and the page does not print
 * it, so stating it here would be text the reader cannot see (SPEC §7). */
export function blogPostingSchema(a: {
  page: HostedPage;
  canonical: string;
  business: HostedBusiness;
}): string {
  const origin = originOf(a.canonical);
  return jsonLd({
    "@context": SCHEMA_CONTEXT,
    "@type": "BlogPosting",
    "@id": `${a.canonical}#article`,
    // The heading a reader sees; the `<title>` is the search form.
    headline: a.page.heading ?? a.page.title,
    url: a.canonical,
    mainEntityOfPage: a.canonical,
    // The dates the page itself prints (SPEC §7).
    datePublished: a.page.firstPublishedAt.toISOString(),
    dateModified: a.page.publishedAt.toISOString(),
    inLanguage: readerTag(),
    // The card in each shape the article markup asks for: 16:9, 4:3, 1:1.
    image: ARTICLE_SHAPES.map((shape) => shareImageUrl(origin, a.page.slug, a.page.title, shape)),
    author: authorOf(a.page.byline, a.business),
    publisher: publisherOf(a.business, origin),
  });
}

/** `WebPage` with its `Service`, on an offering page: the business's own page about what it
 * provides, so no posting and no person, and the dates are the two the page prints. `areaServed`
 * is the page's visible "Where and when" list, and absent where it draws none (E10). */
export function offeringSchema(a: {
  page: HostedPage;
  canonical: string;
  business: HostedBusiness;
  areas?: readonly string[];
}): string {
  const name = a.page.heading ?? a.page.title;
  const service = `${a.canonical}#service`;
  return jsonLd({
    "@context": SCHEMA_CONTEXT,
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${a.canonical}#webpage`,
        url: a.canonical,
        name,
        datePublished: a.page.firstPublishedAt.toISOString(),
        dateModified: a.page.publishedAt.toISOString(),
        inLanguage: readerTag(),
        mainEntity: { "@id": service },
        publisher: publisherOf(a.business, originOf(a.canonical)),
      },
      {
        "@type": "Service",
        "@id": service,
        name,
        url: a.canonical,
        provider: { "@id": organizationIdOf(a.business) },
        ...(a.areas === undefined || a.areas.length === 0 ? {} : { areaServed: [...a.areas] }),
      },
    ],
  });
}

/** The breadcrumb the article draws at its foot, part for part: the site,
 *  the blog and the page. */
export function breadcrumbSchema(a: {
  page: HostedPage;
  canonical: string;
  business: HostedBusiness;
}): string {
  const parts = [
    { name: a.business.name, item: mainSiteOf(a.business) },
    { name: copy("hosted.index.heading"), item: `${originOf(a.canonical)}${indexPathOf(a.business)}` },
    { name: a.page.title, item: a.canonical },
  ];
  return jsonLd({
    "@context": SCHEMA_CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: parts.map((part, index) => ({
      "@type": "ListItem",
      position: index + 1,
      ...part,
    })),
  });
}

/** The site as the host names it: Google's documented fallback where another site holds the business's name. */
const webSite = (business: HostedBusiness, root: string): Record<string, unknown> => ({
  "@type": "WebSite", "@id": `${root}#website`, url: root, name: business.name, alternateName: new URL(root).host, inLanguage: readerTag(),
});

/** What a homepage is, from what it draws: the business and its site. Hours are free text, so they are left out. */
export function homeSchema({ business, canonical }: { business: HostedBusiness; canonical: string }): string {
  return jsonLd({ "@context": SCHEMA_CONTEXT, "@graph": [webSite(business, canonical), publisherOf(business, originOf(canonical))] });
}

/** The name with its place, as a neighbour searches for it. */
export function homeTitle(business: HostedBusiness): string {
  const place = business.own?.place ?? null;
  return place === null ? business.name : copy("hosted.home.title", { publisher: business.name, place });
}

/** `Blog` with its `WebSite`, on the index: the business the index is
 *  headed by, and the pages this page of it lists — no others. */
export function blogSchema(a: {
  business: HostedBusiness;
  canonical: string;
  listed: readonly HostedListing[];
}): string {
  const origin = originOf(a.canonical);
  const site = webSite(a.business, `${origin}/`);
  return jsonLd({
    "@context": SCHEMA_CONTEXT,
    "@graph": [
      site,
      {
        "@type": "Blog",
        "@id": `${a.canonical}#blog`,
        url: a.canonical,
        name: a.business.name,
        description: indexDescription(a.business),
        inLanguage: readerTag(),
        isPartOf: { "@id": site["@id"] },
        publisher: publisherOf(a.business, origin),
        blogPost: a.listed.map((page) => ({
          "@type": "BlogPosting",
          headline: page.title,
          url: page.liveUrl,
          dateModified: page.publishedAt.toISOString(),
        })),
      },
    ],
  });
}

interface FeedAlternates {
  canonical: string;
  types: Record<string, { url: string; title: string }[]>;
}

/** The `<link rel="alternate">` to the feed, beside the canonical. */
export function alternatesOf(canonical: string, business: HostedBusiness): FeedAlternates {
  return {
    canonical,
    types: { [FEED_TYPE]: [{ url: `${originOf(canonical)}${FEED_PATH}`, title: indexTitle(business) }] },
  };
}

interface ShareTags {
  openGraph: {
    url: string;
    title: string;
    description?: string;
    siteName: string;
    locale: string;
    images: { url: string; width: number; height: number; alt: string }[];
  };
  twitter: { card: "summary_large_image"; title: string; description?: string; images: string[] };
}

/** The share tags both kinds of page carry: the card a pasted link draws. */
export function shareTags(a: {
  canonical: string;
  title: string;
  description: string | undefined;
  business: HostedBusiness;
  image: string;
}): ShareTags {
  const described = a.description === undefined ? {} : { description: a.description };
  return {
    openGraph: {
      url: a.canonical,
      title: a.title,
      ...described,
      siteName: a.business.name,
      locale: readerTag().replace("-", "_"),
      images: [{ url: a.image, ...OG_SIZE, alt: a.title }],
    },
    twitter: { card: "summary_large_image", title: a.title, ...described, images: [a.image] },
  };
}

/** The address one page of the index declares as its own. Each later page of the list is its own
 * canonical, as Google's guide to paging asks, so the pages it alone links to stay reachable; a
 * search is not a page of the blog and names the index. */
export function indexCanonical(root: string, query: string, page: number): string {
  return query !== "" || page === 1 ? root : new URL(indexHref("", page, new URL(root).pathname), root).toString();
}

export function indexMetadata(a: {
  /** The index's root on the customer's host. */
  canonical: string;
  business: HostedBusiness;
  query?: string;
  page?: number;
  /** How many pages the list runs to. */
  pageCount: number;
}): Metadata {
  const page = a.page ?? 1;
  // A search names the index, as its canonical does.
  const paging =
    (a.query ?? "") === "" && page > 1 ? copy("hosted.index.pageOf", { page: String(page), pages: String(a.pageCount) }) : "";
  const title = indexTitle(a.business, readerLanguage(), paging);
  const description = indexDescription(a.business, readerLanguage(), paging);
  const canonical = indexCanonical(a.canonical, a.query ?? "", page);
  const share = shareTags({
    canonical,
    title,
    description,
    business: a.business,
    image: shareImageUrl(originOf(a.canonical), null, a.business.name),
  });
  return {
    ...HEAD_SIGNALS,
    title,
    description,
    alternates: alternatesOf(canonical, a.business),
    openGraph: { ...share.openGraph, type: "website" },
    twitter: share.twitter,
  };
}
