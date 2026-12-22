// SPEC §6 *Topics by business fit*: a search's stored top ten, and whether it asks for a provider's own page. The reading
// of each result is the rivals' own (`market/rivals/domains`). Pure, and stored evidence only: it buys nothing.
import { SHAPES } from "@/lib/locale/language";
import type { BusinessKind } from "@/lib/market/kinds";
import {
  isJobRow,
  isMarketplaceHost,
  isPublicHost,
  pageClass,
  titleWords as words,
  type PageClass,
} from "@/lib/market/rivals/domains";
import type { Place } from "@/lib/locale/locales";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** The business as this reads it: its kind, and the one place it serves
 *  (`MarketConclusion.serves`), `null` where it sells everywhere. */
export interface KindOfBusiness {
  kind?: BusinessKind | null;
  serves?: unknown;
  /** The market's category and its other names, as one string (issue
   *  1561): what a local search names the service by. */
  words?: string;
}

/** How old a stored SERP may be to say anything of its search. */
const TOP_TEN_MAX_AGE_DAYS = 30;

/** A stored top ten and when its SERP was bought. */
export interface TopTenRead {
  at: Date;
  rows: readonly TopTenRow[];
  /** Whether the SERP showed a local pack. Absent reads as none. */
  localPack?: boolean;
}

/** A stored top ten still young enough to say anything at `now`, or `null`. */
export function freshRead(read: TopTenRead | null | undefined, now: Date): TopTenRead | null {
  if (read == null) return null;
  return now.getTime() - read.at.getTime() <= TOP_TEN_MAX_AGE_DAYS * DAY_MS ? read : null;
}

export interface TopTenRow {
  domain: string;
  url?: string;
  title?: string;
}

/** The one place the business serves, or `null`. */
export function servedPlace(business: KindOfBusiness | null | undefined): Place | null {
  const serves = business?.serves;
  return typeof serves === "object" && serves !== null && typeof (serves as Place).name === "string" ? (serves as Place) : null;
}

/** The drafted thresholds of an offering results page (SEO ruling on
 *  issue 1618, 2026-10-20); the owner may correct them. */
export const OFFERING_TOP_TEN = Object.freeze({
  /** Fewer organic results than this say nothing. */
  minRows: 6,
  /** More job pages than this make it a job seeker's search. */
  maxJobs: 2,
  /** Providers' own pages, and more of them than articles. */
  minProviders: 4,
  /** Beside a local pack, at most this many articles. */
  maxArticlesBesidePack: 3,
});

/** What one top-ten result is: a job page, a public body or a school, or
 *  what its page is (`pageClass`). A marketplace lists others here. */
export type ResultClass = "job" | "public" | PageClass;

export function resultClass(row: TopTenRow): ResultClass {
  if (isJobRow(row)) return "job";
  if (isPublicHost(row.domain)) return "public";
  return isMarketplaceHost(row.domain) ? "third_party" : pageClass(row);
}

/**
 * Whether a stored results page asks for the business's own offering page:
 * at least `minRows` results, not a job seeker's search, not a search to
 * learn something, and either providers' own pages outnumber articles, or
 * a local pack, for a business that serves one place, on a search that is
 * not a list, beside few articles. Directories, social and public pages
 * count for neither side.
 */
export function offeringTopTen(read: Pick<TopTenRead, "rows" | "localPack">, business: KindOfBusiness | null, query: string): boolean {
  const rows = read.rows.slice(0, 10);
  if (rows.length < OFFERING_TOP_TEN.minRows) return false;
  const classes = rows.map(resultClass);
  const count = (kind: ResultClass) => classes.filter((each) => each === kind).length;
  if (count("job") > OFFERING_TOP_TEN.maxJobs) return false;
  const text = words(query);
  if ([SHAPES.howTo, SHAPES.guide, SHAPES.informational, SHAPES.insights].some((shape) => shape.test(text))) return false;
  const providers = count("provider");
  const articles = count("article");
  if (providers >= OFFERING_TOP_TEN.minProviders && providers > articles) return true;
  return read.localPack === true && servedPlace(business) !== null && !SHAPES.listicle.test(text) && articles <= OFFERING_TOP_TEN.maxArticlesBesidePack;
}
