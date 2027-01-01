// One page's reading of where it stands in search and in AI answers, stored
// on `publications.search_reading` once a week and read by the Overview
// tiles, the ladder, the verdict and the Monday mail alike.
//
// The place is decided once, here, from stored rows: the page's own Google
// result (the twelve's SERP, or one a past week bought for its question), then Search Console,
// then the keyword database's own ranked rows. Every reader asks this
// file, so a page at #7 on its own result is on the first page everywhere.
//
// Pure. Nothing is bought, and a field nothing measured is `null`, never 0.
import { EARNING, FIRST_PAGE_PLACES, TRACKED_DEPTH, VARIANTS_MAX, VENDOR } from "@/lib/config/constants";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { googleStateOf, onGoogleSince } from "./ladder";
import { measured, measuredZero, unmeasured, type Measured } from "./measured";

/** One address a week read on a search, and the place it held. */
export interface PlacedUrl {
  readonly url: string;
  readonly position: number;
  /** The title Google showed for it, where the stored row kept one. */
  readonly title?: string;
}

/**
 * What one week read for one search. `serp` is the page's own Google result
 * (one of the twelve, or its page question's), `null` where none was read;
 * `ranked` is the site's own keyword-database rows for it; `complete` says
 * whether a page in neither holds no place at all.
 */
export interface SearchRows {
  readonly serp: readonly PlacedUrl[] | null;
  readonly ranked: readonly PlacedUrl[];
  readonly complete: boolean;
}

/** Why a page question's Google result was not bought: where the page stands is Search Console's to say. */
export const CONSOLE_READ = "search_console";

/** An answer cell as the reading reads it: whether it named the site, and the page addresses it linked. */
interface LinkCell {
  kind: string;
  namesCustomer?: boolean;
  named?: true;
  ownUrls?: readonly string[];
  citedDomains?: readonly string[];
  because?: string;
}

/** The parts of a stored report a page's place is read from. Structural, so
 *  the screens that read a reading never load the report's module. */
export interface PlaceReport {
  questions: Measured<readonly { search: { keyword: string } }[]>;
  serps: readonly Measured<{ organic: readonly PlacedUrl[] }>[];
  ownRanked: Measured<number>;
  ownRankedRows: readonly { keyword: string; url: string; position: number }[];
  pageQuestions: {
    rows: readonly {
      publicationId: string;
      question: { search: string; wording?: { text: string } };
      cell: LinkCell;
      engines: readonly { engine: string; cell: LinkCell; rivals?: readonly string[] }[];
      organic?: readonly PlacedUrl[] | null;
      depth?: number;
    }[];
  } | null;
  verdict: { measuredAt: Date };
}

/** One page's address as two readings of it compare: tracking parameters,
 *  the fragment, the scheme, `www.` and a trailing slash dropped, lower-cased. */
export function addressOf(url: string): string {
  return canonicalUrl(withoutTracking(url));
}

/** The canonical form of an address; a query string stays part of it. */
export function canonicalUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/#.*$/, "")
    .replace(/\/+$/, "");
}

function withoutTracking(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) if (key.toLowerCase().startsWith("utm_")) parsed.searchParams.delete(key);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

/** One spelling of a search: case and spacing aside. */
export function normalised(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

function rankedRowsFor(report: PlaceReport, query: string): PlacedUrl[] {
  const wanted = normalised(query);
  return (report.ownRankedRows ?? [])
    .filter((row) => normalised(row.keyword) === wanted)
    .map((row) => ({ url: row.url, position: row.position }));
}

/** Whether the ranked rows are every search the site ranks for. A stored `zero` is a site the database does not hold. */
export function rankedComplete(report: Pick<PlaceReport, "ownRanked" | "ownRankedRows">): boolean {
  return report.ownRanked.kind === "measured" && report.ownRanked.value <= (report.ownRankedRows ?? []).length;
}

/**
 * What the week read for one search. One of the twelve reads its SERP;
 * any other reads the Google result a past week bought for a page's own question, then
 * the ranked rows. `tracked` says the keyword database measures the search,
 * so its silence there is a measured zero.
 */
export function searchRowsFor(report: PlaceReport, query: string, opts: { tracked: boolean }): Measured<SearchRows> {
  const at = report.verdict.measuredAt;
  const questions = report.questions.kind === "unmeasured" ? [] : report.questions.value;
  let index = -1;
  questions.forEach((question, i) => {
    if (question.search.keyword === query) index = i;
  });
  if (index !== -1) {
    const serpAt = report.serps[index];
    if (serpAt === undefined) return unmeasured<SearchRows>("not_attempted", at);
    if (serpAt.kind === "unmeasured") return unmeasured<SearchRows>(serpAt.reason, at);
    return measured<SearchRows>(
      {
        serp: serpAt.value.organic.map((row) => ({ url: row.url, position: row.position, ...(row.title ? { title: row.title } : {}) })),
        ranked: report.ownRanked.kind === "unmeasured" ? [] : rankedRowsFor(report, query),
        // A ten-deep SERP cannot say a page is not at 11–20.
        complete: VENDOR.serpDepth >= TRACKED_DEPTH || rankedComplete(report),
      },
      at
    );
  }

  const key = normalised(query);
  let serp: readonly PlacedUrl[] | null = null;
  let deep = false;
  for (const row of report.pageQuestions?.rows ?? []) {
    if (serp !== null || row.organic == null || normalised(row.question.search) !== key) continue;
    serp = row.organic;
    // A result read past the verdict's line says a page absent from it is not there.
    deep = (row.depth ?? VENDOR.serpDepth) >= TRACKED_DEPTH;
  }
  if (report.ownRanked.kind === "unmeasured") {
    if (serp === null) return unmeasured<SearchRows>(report.ownRanked.reason, at);
    return measured<SearchRows>({ serp, ranked: [], complete: deep }, at);
  }
  return measured<SearchRows>({ serp, ranked: rankedRowsFor(report, query), complete: deep || (opts.tracked && rankedComplete(report)) }, at);
}

/** The page's best row on its own result, with the title Google showed there, else in the ranked rows. */
export function ownPlaceIn(rows: SearchRows, addresses: readonly string[]): { value: number; source: "serp" | "labs"; shownAs?: string } | null {
  const own = new Set(addresses.map(addressOf));
  const best = (list: readonly PlacedUrl[]): PlacedUrl | null => {
    let found: PlacedUrl | null = null;
    for (const row of list) if (own.has(addressOf(row.url)) && (found === null || row.position < found.position)) found = row;
    return found;
  };
  const serp = best(rows.serp ?? []);
  if (serp !== null) return { value: serp.position, source: "serp", ...(serp.title ? { shownAs: serp.title } : {}) };
  const labs = best(rows.ranked);
  return labs === null ? null : { value: labs.position, source: "labs" };
}

/** The page's place as the verdict counts it: a page in no row is a measured
 *  zero where the rows are complete, and not measured where they are not. */
export function placeOf(reading: Measured<SearchRows>, addresses: readonly string[]): Measured<number> {
  if (reading.kind === "unmeasured") return unmeasured<number>(reading.reason, reading.at, reading.because);
  const place = ownPlaceIn(reading.value, addresses);
  if (place !== null) return measured(place.value, reading.at);
  return reading.value.complete ? measuredZero(0, reading.at) : unmeasured<number>("undeterminable", reading.at);
}

/** The search a page is read on: a `top20` test's query, else its topic's. */
export function pageSearchOf(acceptance: unknown, targetQuery: string | null | undefined): string | null {
  const test = acceptance as { form?: unknown; query?: unknown } | null | undefined;
  if (test?.form === "top20" && typeof test.query === "string" && test.query.trim() !== "") return test.query;
  return typeof targetQuery === "string" && targetQuery.trim() !== "" ? targetQuery.trim() : null;
}

// ── The stored reading ────────────────────────────────────────────────────

export type PlaceSource = "serp" | "labs" | "gsc";

export interface Place {
  value: number;
  source: PlaceSource;
  query: string;
  /** The title Google showed for the page there; absent where the row kept none. */
  shownAs?: string;
}

/** Another search the page was seen on. */
interface Variant {
  query: string;
  place: number;
  source?: "serp" | "labs";
  /** Its place there on the reading before, from the same source; absent where the two do not compare. */
  prev?: number;
  /** Weekly readings in a row at this place. */
  weeks?: number;
}

/** The best search other than its own a page earns on. */
export interface OtherSearch {
  query: string;
  place: number;
  source: PlaceSource;
  /** Its impressions over the window, where Search Console placed it. */
  impressions?: number;
}

/** The date each step was first reached; a step not yet reached is absent. */
export interface Reached {
  found?: string;
  showing?: string;
  /** Added by Google or shown in a search (`googleStateOf`). */
  onGoogle?: string;
  firstPage?: string;
  readByAi?: string;
  linkedByAi?: string;
  aiVisit?: string;
}

/** What URL Inspection says of one page; a field Google leaves out is absent, never "". */
export interface Inspection {
  indexed: boolean;
  lastCrawl: string | null;
  coverageState?: string;
  googleCanonical?: string;
  userCanonical?: string;
}
const INSPECTION_FIELDS = ["coverageState", "googleCanonical", "userCanonical"] as const;
type Stated = Partial<Pick<Inspection, (typeof INSPECTION_FIELDS)[number]>>;

/** The fields of `value` URL Inspection stated, each a non-empty string. */
export function statedOf(value: Record<string, unknown> | null | undefined): Stated {
  return Object.fromEntries(INSPECTION_FIELDS.flatMap((key) => (typeof value?.[key] === "string" && value[key] !== "" ? [[key, value[key]]] : [])));
}

const coverageKey = (google: Stated | null | undefined): string => (google?.coverageState ?? "").toLowerCase().replace(/\s*[-\u2013\u2014]\s*/g, " - ");
/** Google crawled or found the page and keeps it out of the index; `null` where no coverage line was read. */
export function keptOut(google: Stated | null | undefined): boolean | null {
  return google?.coverageState === undefined ? null : /^(crawled|discovered) - currently not indexed$/.test(coverageKey(google));
}
/** Google has not crawled the page: it does not know it, or only found it. */
export const uncrawled = (google: Stated | null | undefined): boolean => /^(discovered - currently not indexed|url is unknown to google)$/.test(coverageKey(google));

export interface EngineReading extends Stated {
  /** URL Inspection's verdict; `null` where the engine states none. */
  indexed: boolean | null;
  lastCrawl: string | null;
  /** Impressions and clicks over the window, anonymised queries included. */
  impressions: number;
  clicks: number;
  /** The best place over the window on the page's own search only. */
  bestPlace: number | null;
  bestQuery: string | null;
  /** Google showed the page for its own search in the last `SEARCH_SHOWN_LATELY_D` dates, or did not; absent where it was not asked. */
  shownLately?: boolean;
  /** Its searches over the window, most impressions first, at most `EARNING.kept`; absent on a reading stored before. */
  queries?: { query: string; impressions: number; clicks: number; position: number }[];
  /** Set where URL Inspection was not read; the figures still stand. */
  unread?: "inspect_unread";
  /** Impressions by day (`YYYY-MM-DD`) over the window; a day Google shows nothing on is absent. */
  days?: Record<string, number>;
}

/** Why Google was not read for a page this week. */
export const GOOGLE_UNREAD = ["no_credentials", "bad_credentials", "pool_full", "no_token", "verify_refused", "sitemap_refused", "performance_unread", "inspect_unread", "not_in_property", "property_new"] as const;
export type GoogleUnread = (typeof GOOGLE_UNREAD)[number];

/** A reason is not a reading: it carries no impressions, clicks or place, only URL Inspection's facts where they were read. */
export type GoogleReading = EngineReading | ({ unread: GoogleUnread; indexed?: boolean | null; lastCrawl?: string | null } & Stated);

/** The figures of a Google reading, or `null` where it holds only a reason. */
export function googleRead(google: GoogleReading | null | undefined): EngineReading | null {
  return google == null || !("impressions" in google) ? null : google;
}

/** The reading's place where it is Search Console's and Google showed the page for its search lately; a 28-day place alone is not this week's. */
export function consolePlace(reading: Pick<PageReading, "place" | "google"> | null | undefined): Place | null {
  return reading?.place?.source === "gsc" && googleRead(reading.google)?.shownLately === true ? reading.place : null;
}

/** Search Console was read for the page and holds no place of this week on its search: the page is not there, where no other row places it. */
export function consoleAbsent(reading: Pick<PageReading, "google"> | null | undefined): boolean {
  const google = googleRead(reading?.google);
  return google !== null && (google.bestPlace === null || google.shownLately === false);
}

/** A page's Google reading from its Search Analytics totals (page only), its rows by query and its URL Inspection. */
export function engineReadingOf(
  totals: readonly { page: string; date?: string; impressions: number; clicks: number }[],
  rows: readonly { page: string; query: string; impressions: number; clicks: number; position: number }[],
  url: string,
  search: string | null,
  inspected: Inspection | null,
  lately: readonly { page: string; query: string; impressions: number }[] | null = null
): EngineReading {
  const own = rows.filter((row) => addressOf(row.page) === addressOf(url));
  const total = totals.filter((row) => addressOf(row.page) === addressOf(url));
  const key = search === null ? null : normalised(search);
  let top: { position: number; query: string } | null = null;
  for (const row of own) if (normalised(row.query) === key && row.position > 0 && (top === null || row.position < top.position)) top = row;
  // Google rows one day once per form of the address (`www.`, a tracking parameter), so a day's rows are added.
  const days: Record<string, number> = {};
  for (const row of total) if (row.date) days[row.date] = (days[row.date] ?? 0) + row.impressions;
  return {
    indexed: inspected?.indexed ?? null,
    lastCrawl: inspected?.lastCrawl ?? null,
    impressions: total.reduce((sum, row) => sum + row.impressions, 0),
    clicks: total.reduce((sum, row) => sum + row.clicks, 0),
    bestPlace: top === null ? null : Math.round(top.position * 10) / 10,
    bestQuery: top?.query ?? null,
    ...(lately === null ? {} : { shownLately: lately.some((row) => row.impressions > 0 && normalised(row.query) === key && addressOf(row.page) === addressOf(url)) }),
    queries: [...own].sort((x, y) => y.impressions - x.impressions).slice(0, EARNING.kept).map(({ query, impressions, clicks, position }) => ({ query, impressions, clicks, position })),
    days,
    ...(inspected === null ? { unread: "inspect_unread" as const } : statedOf({ ...inspected })),
  };
}

/** `publications.search_reading`, as the weekly pass writes it. */
export interface PageReading {
  at: string;
  /** A verified Googlebot hit was counted on the page, ever; `null` on a
   *  reading stored before only Google counted, whose crawl and Found step
   *  may be Bing's and so are not carried forward. */
  googlebot: boolean | null;
  /** This week's place on the page's own search; `null` where no row held it. */
  place: Place | null;
  first: { at: string; place: number } | null;
  best: { place: number; at: string } | null;
  /** The place the reading before this one held, from the same source; `null` where that source did not place it. */
  prev: number | null;
  /** The answer engines whose answer to the page's own question linked it;
   *  `null` where that question was not asked. */
  linkedBy: string[] | null;
  /** AI fetches to answer someone over the reads kept (28 days); `null` off a hosted page. */
  aiReads: number | null;
  /** Other searches the page was seen on, best first. */
  variants: Variant[];
  /** The best other search it holds `TRACKED_DEPTH` or better on, never one naming the business; absent where none does. */
  other?: OtherSearch;
  reached: Reached;
  google: GoogleReading | null;
  /** Weekly readings in a row whose coverage line kept the page out of the index; absent is none. */
  unindexedWeeks?: number;
  /** When the page, still not crawled a week after going live, was announced again; it is announced again once. */
  reannounced?: string;
}

const REACHED_KEYS = ["found", "showing", "onGoogle", "firstPage", "readByAi", "linkedByAi", "aiVisit"] as const;
const PLACE_SOURCES: readonly PlaceSource[] = ["serp", "labs", "gsc"];

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";

function engineOf(value: unknown): GoogleReading | null {
  const e = value as Partial<EngineReading> | null | undefined;
  if (typeof e !== "object" || e === null) return null;
  if (!isNumber(e.impressions)) {
    const unread = e.unread as unknown;
    if (!(GOOGLE_UNREAD as readonly unknown[]).includes(unread)) return null;
    return { unread: unread as GoogleUnread, indexed: typeof e.indexed === "boolean" ? e.indexed : null, lastCrawl: isText(e.lastCrawl) ? e.lastCrawl : null, ...statedOf({ ...e }) };
  }
  return {
    ...(e.unread === "inspect_unread" ? { unread: e.unread } : {}),
    indexed: typeof e.indexed === "boolean" ? e.indexed : null,
    lastCrawl: isText(e.lastCrawl) ? e.lastCrawl : null,
    impressions: e.impressions,
    clicks: isNumber(e.clicks) ? e.clicks : 0,
    bestPlace: isNumber(e.bestPlace) ? e.bestPlace : null,
    bestQuery: isText(e.bestQuery) ? e.bestQuery : null,
    ...(typeof e.shownLately === "boolean" ? { shownLately: e.shownLately } : {}),
    ...(Array.isArray(e.queries) ? { queries: e.queries.filter((q) => isText(q?.query) && isNumber(q.impressions) && isNumber(q.clicks) && isNumber(q.position)) } : {}),
    ...(typeof e.days === "object" && e.days !== null ? { days: Object.fromEntries(Object.entries(e.days).filter(([, shown]) => isNumber(shown))) } : {}),
    ...statedOf({ ...e }),
  };
}

/** The stored JSON, read defensively; `null` for a page never read. */
export function readingOf(value: unknown): PageReading | null {
  const r = value as Record<string, unknown> | null | undefined;
  if (typeof r !== "object" || r === null || !isText(r.at)) return null;
  const place = r.place as Partial<Place> | null | undefined;
  const first = r.first as { at?: unknown; place?: unknown } | null | undefined;
  const best = r.best as { at?: unknown; place?: unknown } | null | undefined;
  const other = r.other as Partial<OtherSearch> | null | undefined;
  const reached: Reached = {};
  const storedReached = (typeof r.reached === "object" && r.reached !== null ? r.reached : {}) as Record<string, unknown>;
  for (const key of REACHED_KEYS) {
    const at = storedReached[key];
    if (isText(at)) reached[key] = at;
  }
  return {
    at: r.at,
    googlebot: typeof r.googlebot === "boolean" ? r.googlebot : null,
    place:
      place != null && isNumber(place.value) && PLACE_SOURCES.includes(place.source as PlaceSource) && isText(place.query)
        ? { value: place.value, source: place.source as PlaceSource, query: place.query, ...(isText(place.shownAs) ? { shownAs: place.shownAs } : {}) }
        : null,
    first: first != null && isText(first.at) && isNumber(first.place) ? { at: first.at, place: first.place } : null,
    best: best != null && isText(best.at) && isNumber(best.place) ? { place: best.place, at: best.at } : null,
    prev: isNumber(r.prev) ? r.prev : null,
    linkedBy: Array.isArray(r.linkedBy) ? r.linkedBy.filter(isText) : null,
    aiReads: isNumber(r.aiReads) ? r.aiReads : null,
    variants: Array.isArray(r.variants)
      ? r.variants
          .filter((v): v is Variant => isText((v as { query?: unknown })?.query) && isNumber((v as { place?: unknown })?.place))
          .slice(0, VARIANTS_MAX)
      : [],
    ...(other != null && isText(other.query) && isNumber(other.place) && PLACE_SOURCES.includes(other.source as PlaceSource)
      ? { other: { query: other.query, place: other.place, source: other.source as PlaceSource, ...(isNumber(other.impressions) ? { impressions: other.impressions } : {}) } }
      : {}),
    reached,
    google: engineOf(r.google),
    ...(isNumber(r.unindexedWeeks) && r.unindexedWeeks > 0 ? { unindexedWeeks: r.unindexedWeeks } : {}),
    ...(isText(r.reannounced) ? { reannounced: r.reannounced } : {}),
  };
}

/** Whether the stored JSON says Google has the page, in a whole reading or in one holding only the daily step's facts. */
export const storedIndexed = (stored: unknown): boolean => (stored as { google?: { indexed?: unknown } | null } | null)?.google?.indexed === true;

/** The day a page was first read as indexed, kept once; absent for a page on Google before any day was kept. */
export function indexedOnOf(stored: unknown, indexed: boolean | null | undefined, now: Date): { indexedOn?: string } {
  const kept = (stored as { indexedOn?: unknown } | null)?.indexedOn;
  if (isText(kept)) return { indexedOn: kept };
  const already = storedIndexed(stored) || onGoogleSince(readingOf(stored)) !== null;
  return indexed === true && !already ? { indexedOn: now.toISOString().slice(0, 10) } : {};
}

/** The stored JSON with Google's index fields replaced and nothing else; with no `at`, a page never read stays not measured. */
export function withInspection(stored: unknown, inspected: Inspection, now: Date): Record<string, unknown> {
  const before = (stored ?? {}) as { google?: Record<string, unknown> | null };
  const google = Object.fromEntries(Object.entries(before.google ?? {}).filter(([key]) => !(INSPECTION_FIELDS as readonly string[]).includes(key)));
  return { ...before, google: { ...google, ...inspected }, ...indexedOnOf(stored, inspected.indexed, now) };
}

/** The answer engines whose answer to the page's own question linked its
 *  address; `null` where no engine was read for the page's question. */
export function linkedByIn(report: Pick<PlaceReport, "pageQuestions"> | null, publicationId: string, liveUrl: string): string[] | null {
  const rows = (report?.pageQuestions?.rows ?? []).filter((row) => row.publicationId === publicationId);
  const page = addressOf(liveUrl);
  let read = false;
  const engines = new Set<string>();
  for (const row of rows) {
    const cells = row.engines.length === 0 ? [{ engine: "ai_overview", cell: row.cell }] : row.engines;
    for (const { engine, cell } of cells) {
      if (cell.kind !== "unmeasured") read = true;
      const urls = cell.kind === "answered" ? (cell.ownUrls ?? []) : [];
      if (urls.some((url) => addressOf(url) === page)) engines.add(engine);
    }
  }
  return read ? [...engines] : null;
}

/** The other searches the page holds a row on, best place first. */
function variantsIn(report: PlaceReport, search: string | null, addresses: readonly string[]): Variant[] {
  const own = new Set(addresses.map(addressOf));
  const skip = search === null ? null : normalised(search);
  const best = new Map<string, Variant>();
  const add = (query: string, url: string, place: number, source: "serp" | "labs"): void => {
    const key = normalised(query);
    if (key === skip || !own.has(addressOf(url))) return;
    const held = best.get(key);
    if (held === undefined || place < held.place) best.set(key, { query, place, source });
  };
  const questions = report.questions.kind === "unmeasured" ? [] : report.questions.value;
  questions.forEach((question, i) => {
    const serp = report.serps[i];
    if (serp?.kind !== "unmeasured") for (const row of serp?.value.organic ?? []) add(question.search.keyword, row.url, row.position, "serp");
  });
  for (const row of report.pageQuestions?.rows ?? []) for (const hit of row.organic ?? []) add(row.question.search, hit.url, hit.position, "serp");
  for (const row of report.ownRankedRows ?? []) add(row.keyword, row.url, row.position, "labs");
  return [...best.values()].sort((a, b) => a.place - b.place || a.query.localeCompare(b.query));
}

/** The best of the stored rows and Search Console's searches at `TRACKED_DEPTH` or better; one impression at a place is no earning. */
function otherSearchOf(rows: readonly Variant[], page: PageFacts): OtherSearch | undefined {
  const { named } = page;
  if (named === undefined) return undefined;
  const own = page.search === null ? null : normalised(page.search);
  const shown = (googleRead(page.google)?.queries ?? []).filter((row) => row.position > 0 && row.impressions >= EARNING.offered.impressions);
  return [
    ...rows.map(({ query, place, source }): OtherSearch => ({ query, place, source: source ?? "serp" })),
    ...shown.map(({ query, position, impressions }): OtherSearch => ({ query, place: Math.round(position), source: "gsc", impressions })),
  ]
    .filter((row) => row.place <= TRACKED_DEPTH && normalised(row.query) !== own && !named(row.query))
    .sort((a, b) => a.place - b.place || (b.impressions ?? 0) - (a.impressions ?? 0) || a.query.localeCompare(b.query))[0];
}

/** A search's place beside the one the reading before held for that same search. */
function comparedWith(before: PageReading | null, now: Variant, sameWeek: boolean): Variant {
  const was = before?.variants.find((v) => normalised(v.query) === normalised(now.query));
  // A search missing from the reading before may not have been read, so it is never called new.
  if (was === undefined || was.source !== now.source) return now;
  const prev = sameWeek ? was.prev : was.place;
  return { ...now, ...(prev === undefined ? {} : { prev }), weeks: prev === now.place ? (was.weeks ?? 1) + (sameWeek ? 0 : 1) : 1 };
}

/** What the weekly pass knows of one page beside the stored report. */
export interface PageFacts {
  id: string;
  liveUrl: string;
  /** The search the page is read on; `null` where it has none. */
  search: string | null;
  /** A verified Googlebot hit counted on it now. */
  crawled: boolean;
  /** AI fetches to answer someone, and AI visits, over the reads kept; `null` off a hosted page. */
  aiReads: number | null;
  aiVisits: number | null;
  google: GoogleReading | null;
  /** Whether a search names the business; absent where its names are not known, and then no other search is counted. */
  named?: (query: string) => boolean;
}

/** Two readings nearer than this are of one week. */
export const SAME_WEEK_MS = 6 * DAY_MS;

/**
 * This week's reading of one page, carried forward from the one before it:
 * the first place, the best place and every step's first date are kept,
 * since the rows behind them are not kept for ever.
 */
export function assembleReading(a: { before: PageReading | null; report: PlaceReport | null; page: PageFacts; now: Date }): PageReading {
  const { before, report, page } = a;
  const nowIso = a.now.toISOString();

  let place: Place | null = null;
  if (report !== null && page.search !== null) {
    const rows = searchRowsFor(report, page.search, { tracked: false });
    const own = rows.kind === "unmeasured" ? null : ownPlaceIn(rows.value, [page.liveUrl]);
    if (own !== null) place = { value: own.value, source: own.source, query: page.search, ...(own.shownAs === undefined ? {} : { shownAs: own.shownAs }) };
  }
  const google = googleRead(page.google);
  // Search Console's place counts only on the page's own search, and before the keyword database's estimate.
  if (place?.source !== "serp" && google?.bestPlace != null && page.search !== null) {
    place = { value: Math.round(google.bestPlace), source: "gsc", query: page.search };
  }

  // A second read in the same week keeps the week before as `prev`; a place is never differenced across two sources.
  const sameWeek = before !== null && a.now.getTime() - Date.parse(before.at) < SAME_WEEK_MS;
  const sameSource = place !== null && before?.place?.source === place.source;
  const prev = !sameSource ? null : sameWeek ? before!.prev : before!.place!.value;
  const best = place !== null && (before?.best == null || place.value < before.best.place) ? { place: place.value, at: nowIso } : (before?.best ?? null);
  const linkedBy = report === null ? null : linkedByIn(report, page.id, page.liveUrl);
  const seen = report === null ? [] : variantsIn(report, page.search, [page.liveUrl]);
  const variants = seen.slice(0, VARIANTS_MAX).map((v) => comparedWith(before, v, sameWeek));
  const other = otherSearchOf(seen, page);
  const googlebot = before?.googlebot === true || page.crawled;
  // A week with no coverage line read keeps the count: not measured is not a reset.
  const out = keptOut(page.google);
  const weeksBefore = before?.unindexedWeeks ?? 0;
  const unindexedWeeks = out === null ? weeksBefore : !out ? 0 : sameWeek ? Math.max(weeksBefore, 1) : weeksBefore + 1;

  const state = googleStateOf({ place, variants, google: page.google }, false);
  const now: Record<(typeof REACHED_KEYS)[number], boolean> = {
    found: googlebot || page.google?.lastCrawl != null || page.google?.indexed === true,
    showing: state.shown === true,
    onGoogle: state.on,
    firstPage: place !== null && place.value <= FIRST_PAGE_PLACES,
    readByAi: (page.aiReads ?? 0) > 0,
    linkedByAi: (linkedBy ?? []).length > 0,
    aiVisit: (page.aiVisits ?? 0) > 0,
  };
  const reached: Reached = {};
  for (const key of REACHED_KEYS) {
    const kept = key === "found" && before?.googlebot === null ? undefined : key === "onGoogle" ? (onGoogleSince(before) ?? undefined) : before?.reached[key];
    const at = kept ?? (now[key] ? nowIso : undefined);
    if (at !== undefined) reached[key] = at;
  }

  return {
    at: nowIso,
    googlebot,
    place,
    first: before?.first ?? (place === null ? null : { at: nowIso, place: place.value }),
    best,
    prev,
    linkedBy,
    aiReads: page.aiReads,
    variants,
    ...(other === undefined ? {} : { other }),
    reached,
    google: page.google,
    ...(unindexedWeeks > 0 ? { unindexedWeeks } : {}),
    ...(before?.reannounced === undefined ? {} : { reannounced: before.reannounced }),
  };
}
