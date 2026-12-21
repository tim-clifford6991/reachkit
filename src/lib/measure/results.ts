// SPEC §4 *Overview's four tiles* — each tile's figure, what its one line says
// and its 6-week series where it has one, from stored rows. Overview's tiles and the Monday
// mail's results both read it. Pure; a week no healthy pass read is a gap, never 0.
import { PROPERTY_NEW_D } from "@/lib/config/constants";
import { googleStateOf } from "@/lib/measure/ladder";
import { addressOf, FIRST_PAGE_PLACES, googleRead, linkedByIn, ownPlaceIn, searchRowsFor, type PlaceReport } from "@/lib/measure/page-reading";
import { contentOf, countedBy, standingAt, type ContentModel, type PublishedPage, type PublishedRead } from "@/lib/measure/published";
import { anotherCarries, classifyReferences, namesOrLinks, namesSite as textNamesSite } from "@/lib/measure/drivers";
import { newestSet } from "@/lib/market/prompts/rate";
import type { PromptsSection } from "@/lib/scan/report";
import type { Visits } from "@/lib/publish/reads/visits";

export const TILE_KEYS = ["pages", "google", "ai", "visits"] as const;
export type TileKey = (typeof TILE_KEYS)[number];

/** The weeks a tile's line draws. */
export const TILE_WEEKS = 6;
/** AI answers are pooled over four weeks, so the sample is large enough to read. */
export const AI_WINDOW_WEEKS = 4;
const WEEK_MS = 7 * 86_400_000;

/** One weekly pass: its Monday, when it ran, whether its health checks passed, and its report. */
export interface TilePass {
  weekStart: string;
  at: string;
  healthy: boolean;
  report: PlaceReport;
  /** Each main search it asked: whether it put the site on Google's first page, `null` where its top ten was not read; `null` where it read none. */
  firstPage: ReadonlyMap<string, boolean | null> | null;
  /** Its tracked buyer prompts; absent or `null` where it asked none. */
  prompts?: PromptsSection | null;
  /** The twelve's AI Overview cells, the only panel items a pass reads one for; absent or `null` where it read none. */
  overview?: readonly { search: string; cell: unknown }[] | null;
}

/** One publication ever published. */
export interface TilePage {
  id: string;
  liveUrl: string | null;
  publishedAt: string;
  unpublishedAt: string | null;
  /** The search its place is read on. */
  search: string | null;
  /** That search's searches a month; `null` where never measured. */
  volume?: number | null;
  /** The first reading it was on Google (`onGoogleSince`); `null` where none was. */
  onGoogle?: string | null;
}

/** On Google's line: how often Google showed the live pages, or why that is not read yet. */
export type GoogleShown =
  | { kind: "shown"; n: number }
  | { kind: "waiting"; visited: number; start: string | null }
  | { kind: "no-console" };

/** The site's Search Console property: `null` where it has none (WordPress, or never verified). */
export interface GoogleConsole {
  sitemapAt: string | null;
}

/** On Google's counts over the live pages: every page, those on Google (the figure), those nothing has read yet, and the line beneath. */
export interface GoogleCounts {
  live: number;
  on: number;
  unchecked: number;
  shown: GoogleShown;
}

/** This week's counts, taken by the functions that build the lists the tiles open. */
export interface TileLists {
  /** The rows of This Week's *Live pages* (`contentOf`). */
  live: number;
  /** `googlePagesOf`: the live pages, those on Google, those not checked yet, and the line beneath. */
  google: { live: number; on: number; unchecked: number; shown: GoogleShown };
}

/** On Google's times shown against last Monday's check, or a latest pass that could not be read. */
export type TileChange = { kind: "up" | "down"; n: number } | { kind: "same" } | { kind: "unread" };

export interface Tile {
  key: TileKey;
  /** `null` is not counted yet, drawn as a dash. */
  n: number | null;
  /** What the figure is read against: a count of live pages (on Google, with those not checked yet and those on the first page, which its
   *  detail states), none for Pages Live, or why there is no figure; on Visits, its window (from `since` while shorter than 28 days). */
  of:
    | { kind: "count"; m: number; u?: number; first?: number }
    | { kind: "all" }
    | { kind: "due" }
    | { kind: "none" }
    | { kind: "window"; since: Date | null }
    | { kind: "unread" }
    | { kind: "wordpress" };
  /** Pages Live's line: the addresses that first went live in the last seven days. */
  fresh?: number;
  /** On Google's line. */
  shown?: GoogleShown;
  /** Visits' line: those that came from Google. */
  fromGoogle?: number;
  /** Visits' clicks through, which its detail states; `null` while clicks are off. */
  clicks?: number | null;
  /** `pageAnswersOf`; absent before the first healthy pass read an answer. */
  mentioned?: { k: number; n: number };
  change: TileChange | null;
  /** Oldest first; `null` is a week with no healthy pass, or on Visits and AI four weeks with no row. */
  series: readonly (number | null)[] | null;
  /** The line's second reading lands a week after the next check, since this Monday's 28 days hold no weekly row. */
  later?: true;
}

/** The addresses Linked by AI counts over its weeks: `aiPagesFor` turns them into the rows every AI count is taken from. */
export interface AiWindow {
  weeks: number;
  asked: readonly string[];
  linked: readonly string[];
  /** Asked, never linked, and an answer named the site. */
  mentioned: readonly string[];
}

export interface TilesModel {
  /** The Monday the last point of every line stands on. */
  week: string;
  tiles: readonly Tile[];
}

const isLive = (page: TilePage, t: number): boolean =>
  page.liveUrl !== null && Date.parse(page.publishedAt) <= t && (page.unpublishedAt === null || Date.parse(page.unpublishedAt) > t);

/** The pages live at `t`, one per address. */
function liveAt(pages: readonly TilePage[], t: number): Map<string, TilePage> {
  const out = new Map<string, TilePage>();
  for (const page of pages) if (isLive(page, t)) out.set(addressOf(page.liveUrl!), page);
  return out;
}

function diff(now: number, before: number): Extract<TileChange, { kind: "up" | "down" | "same" }> {
  return now > before ? { kind: "up", n: now - before } : now < before ? { kind: "down", n: before - now } : { kind: "same" };
}

/** The Monday `k` weeks before `week`. */
export function weeksBefore(week: string, k: number): string {
  return new Date(Date.parse(`${week}T12:00:00Z`) - k * WEEK_MS).toISOString().slice(0, 10);
}

/** A week's value over the window's weeks; a week no healthy pass read is a gap. */
function seriesOf(passes: readonly TilePass[], week: string, value: (pass: TilePass) => number | null): (number | null)[] {
  return Array.from({ length: TILE_WEEKS }, (_, i) => {
    const pass = passes.find((p) => p.weekStart === weeksBefore(week, TILE_WEEKS - 1 - i));
    return pass?.healthy === true ? value(pass) : null;
  });
}

/** The rows standing at `at`, every version; `addresses` counts them as the live list does. */
const standing = (pages: readonly TilePage[], at: number): TilePage[] => pages.filter((page) => standingAt(page, new Date(at)));
const keyOf = (page: TilePage): string => countedBy({ id: page.id, url: page.liveUrl });
const addresses = (pages: readonly TilePage[]): number => new Set(pages.map(keyOf)).size;

/** The pages standing at a pass that were on Google by then; `null` before any page's first count, so those weeks are gaps. */
function onGoogleIn(pass: TilePass, pages: readonly TilePage[]): number | null {
  const at = Date.parse(pass.at);
  const since = pages.flatMap((page) => (page.onGoogle == null ? [] : [Date.parse(page.onGoogle)]));
  if (since.length === 0 || Math.min(...since) > at) return null;
  return addresses(standing(pages, at).filter((page) => page.onGoogle != null && Date.parse(page.onGoogle) <= at));
}

/** A stored answer cell names the site: the mention the AI detail's marks and count read. The name is another company's where
 *  the answer cites that company's domain and never the site's. */
export function namesSite(cell: unknown, domain: string, siteName: string | null): boolean {
  const c = cell as { kind?: string; citedDomains?: readonly string[]; named?: boolean } | null;
  if (c?.kind !== "answered" || c.named !== true) return false;
  const cited = c.citedDomains ?? [];
  return classifyReferences(cited, domain).cited || !anotherCarries(cited, domain, siteName);
}

/** The Competitors view's count: the window's answered, unbranded panel answers on AI Overview, AI Mode and ChatGPT, and those that mentioned or
 *  linked the site; `named` is the sites each of those answers named or cited, which the competitors' counts read over the same N. */
export interface AiAnswers {
  k: number;
  n: number;
  named: readonly (readonly string[])[];
}

/** A healthy pass in the AI window ending at `week`: the only weeks that count toward "asked". */
export const inAiWindow = (pass: TilePass, week: string): boolean => pass.healthy && pass.weekStart >= weeksBefore(week, AI_WINDOW_WEEKS - 1) && pass.weekStart <= week;

type QuestionRow = NonNullable<PlaceReport["pageQuestions"]>["rows"][number];

/** A pass's page questions that do not name the site: one that does proves nothing. */
function unbrandedOf(pass: TilePass, domain: string): QuestionRow[] {
  const siteName = pass.prompts?.siteName ?? null;
  return (pass.report.pageQuestions?.rows ?? []).filter(({ question }) => ![question.search, question.wording?.text ?? ""].some((text) => textNamesSite(text, siteName, domain)));
}

// A row stored before per-engine cells carries the AI Overview's cell alone.
const cellsOf = (row: QuestionRow): QuestionRow["cell"][] => (row.engines.length === 0 ? [row.cell] : row.engines.map((e) => e.cell));

/** The customer's AI count: the window's answers to the pages' own unbranded questions, and those that name or link the site;
 *  `null` where no healthy pass in it read one. */
export function pageAnswersOf(passes: readonly TilePass[], week: string, domain: string): { k: number; n: number } | null {
  let k = 0;
  let n = 0;
  for (const pass of passes.filter((p) => inAiWindow(p, week))) {
    for (const cell of unbrandedOf(pass, domain).flatMap(cellsOf)) {
      if (cell.kind !== "answered") continue;
      n += 1;
      const { namesCustomer = false, ownUrls = [] } = cell as { namesCustomer?: boolean; ownUrls?: readonly string[] };
      if (namesOrLinks({ namesCustomer, ownUrls }) || namesSite(cell, domain, pass.prompts?.siteName ?? null)) k += 1;
    }
  }
  return n === 0 ? null : { k, n };
}

/** The pages asked over the weeks ending at `week`, those an answer linked, and those only named. */
export function aiWindowOf(passes: readonly TilePass[], pages: readonly TilePage[], week: string, domain: string): { asked: Set<string>; linked: Set<string>; mentioned: Set<string> } {
  const asked = new Set<string>();
  const linked = new Set<string>();
  const named = new Set<string>();
  for (const pass of passes) {
    if (!inAiWindow(pass, week)) continue;
    const unbranded = unbrandedOf(pass, domain);
    for (const [address, page] of liveAt(pages, Date.parse(pass.at))) {
      const by = linkedByIn(pass.report, page.id, page.liveUrl!);
      if (by === null) continue;
      asked.add(address);
      if (by.length > 0) linked.add(address);
      if (unbranded.some((row) => row.publicationId === page.id && cellsOf(row).some((cell) => namesSite(cell, domain, pass.prompts?.siteName ?? null)))) named.add(address);
    }
  }
  return { asked, linked, mentioned: new Set([...named].filter((address) => !linked.has(address))) };
}

/** The window ending at `week`'s panel answers, over the weeks that asked its newest set; `null` where no healthy pass in it read one.
 *  A question that names the site proves nothing, so it is left out; a page's own question is the customer's count (`pageAnswersOf`), never the panel's. */
export function aiAnswersOf(passes: readonly TilePass[], week: string, domain: string): AiAnswers | null {
  let k = 0;
  const named: (readonly string[])[] = [];
  const window = passes.filter((pass) => inAiWindow(pass, week)).sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  for (const pass of newestSet(window, (p) => p.prompts)) {
    const prompts = pass.prompts ?? null;
    const kinds = new Map((prompts?.asked ?? []).map((prompt) => [prompt.id, prompt.kind]));
    for (const answer of prompts?.answers ?? []) {
      const kind = kinds.get(answer.promptId);
      // Only a panel item counts: a template week's prompts, branded ones included, are no panel answer.
      if (kind !== "search") continue;
      named.push(answer.rivals);
      if (namesOrLinks({ namesCustomer: answer.linked, ...(answer.named ? { named: true as const } : {}) })) k += 1;
    }
    for (const { search, cell } of pass.overview ?? []) {
      const c = cell as { kind?: string; citedDomains?: readonly string[] };
      if (c.kind !== "answered" || textNamesSite(search, prompts?.siteName ?? null, domain)) continue;
      named.push(c.citedDomains ?? []);
      if (namesOrLinks(cell as Parameters<typeof namesOrLinks>[0])) k += 1;
    }
  }
  return named.length === 0 ? null : { k, n: named.length, named };
}

/** How many of the panel's answers named or cited each domain: the competitors' AI counts, on the panel's N. */
export function namedCount(answers: AiAnswers, domain: string): number {
  return answers.named.filter((hosts) => classifyReferences(hosts, domain).cited).length;
}

export function tilesOf(a: {
  passes: readonly TilePass[];
  pages: readonly TilePage[];
  /** The site's visits; `null` where unread, `"wordpress"` where no page is hosted, absent where not read at all. */
  visits?: Visits | "wordpress" | null;
  lists: TileLists;
  now: Date;
  /** This site-local week's Monday. */
  week: string;
  /** The site's domain, which an AI answer and a branded question are read against. */
  domain: string;
}): TilesModel {
  const passes = [...a.passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  const t = a.now.getTime();
  const live = a.lists.live;
  const latest = passes.at(-1);

  // Every line is the tile's figure at each Monday's check, oldest first; the last point is the figure on the tile.
  const mondays = Array.from({ length: TILE_WEEKS - 1 }, (_, i) => weeksBefore(a.week, TILE_WEEKS - 1 - i));
  const checkAt = (week: string): number => Date.parse(passes.find((pass) => pass.weekStart === week)?.at ?? `${week}T12:00:00Z`);
  const lineOf = (n: number | null, at: (week: string) => number | null): (number | null)[] => [...mondays.map(at), n];

  // An update is not a new page: an address is new once, on its first go-live.
  const born = new Map<string, number>();
  for (const page of a.pages) born.set(keyOf(page), Math.min(born.get(keyOf(page)) ?? Infinity, Date.parse(page.publishedAt)));
  const fresh = new Set(standing(a.pages, t).map(keyOf).filter((key) => born.get(key)! > t - WEEK_MS)).size;
  const pages: Tile =
    live === 0
      ? { key: "pages", n: 0, of: { kind: "none" }, change: null, series: null }
      : { key: "pages", n: live, of: { kind: "all" }, fresh, change: null, series: lineOf(live, (week) => addresses(standing(a.pages, checkAt(week)))) };

  const none = (key: TileKey): Tile => ({ key, n: null, of: { kind: "none" }, change: null, series: null });
  const due = (key: TileKey): Tile => ({ key, n: null, of: { kind: "due" }, change: null, series: null });

  const v = a.visits;
  const g = a.lists.google;
  // Pages on the first page for their own search at the latest healthy Monday check, of those still live now, so it never exceeds {m}.
  const checked = passes.filter((pass) => pass.healthy).at(-1);
  const first = checked === undefined ? null : pagesOnPageOne(checked, a.pages.filter((page) => standingAt(page, a.now)));
  // A pass stores its reading on the UTC week closed before it ran, which east of UTC is a week earlier than its own Monday's.
  const closedBefore = (at: number): string => new Date(at - (((new Date(at).getUTCDay() + 6) % 7) + 7) * 86_400_000).toISOString().slice(0, 10);
  const shownAt = (week: string): number | null => {
    const rows = v == null || v === "wordpress" ? [] : v.shownByWeek.filter((row) => row.week === closedBefore(checkAt(week)));
    return rows.length === 0 ? null : rows.reduce((sum, row) => sum + row.shown, 0);
  };
  const unread = latest?.healthy === false;
  // Without Search Console nothing counts how often a page is shown, so the line is the figure's own.
  const googleSeries =
    g.shown.kind === "shown" ? lineOf(unread ? null : g.shown.n, shownAt) : g.shown.kind === "no-console" ? seriesOf(passes, a.week, (pass) => (pass === latest ? g.on : onGoogleIn(pass, a.pages))) : null;
  const shownBefore = g.shown.kind === "shown" ? googleSeries?.at(-2) : null;
  const google: Tile =
    g.live === 0
      ? none("google")
      : g.unchecked === g.live
        ? { ...due("google"), shown: g.shown }
        : {
            key: "google",
            n: g.on,
            of: { kind: "count", m: g.live, u: g.unchecked, ...(first === null ? {} : { first }) },
            shown: g.shown,
            change: unread ? { kind: "unread" } : g.shown.kind === "shown" && shownBefore != null ? diff(g.shown.n, shownBefore) : null,
            series: googleSeries,
          };

  // Visits and AI: a Monday's point is read from the weekly rows of the 28 days before it; four weeks with no row are a gap, never 0.
  const rowsBefore = (week: string) => (v == null || v === "wordpress" ? [] : v.byWeek.filter((row) => row.week >= weeksBefore(week, 4) && row.week < week));
  const visitsAt = (week: string): number | null => {
    const rows = rowsBefore(week);
    return rows.length === 0 ? null : rows.reduce((sum, row) => sum + row.visits, 0);
  };
  const visits: Tile =
    live === 0
      ? none("visits")
      : v === "wordpress"
        ? { key: "visits", n: null, of: { kind: "wordpress" }, change: null, series: null }
        : v == null
          ? { key: "visits", n: null, of: { kind: "unread" }, change: null, series: null }
          : {
              key: "visits",
              n: v.n,
              of: { kind: "window", since: v.since === null ? null : new Date(`${v.since}T12:00:00Z`) },
              fromGoogle: v.bySource.google,
              clicks: v.clicks,
              change: null,
              series: lineOf(v.n, visitsAt),
              ...(rowsBefore(a.week).length === 0 ? { later: true as const } : {}),
            };

  // Read by AI: the standing live pages an AI app fetched in 28 days.
  const aiAt = (week: string): number | null => {
    const rows = rowsBefore(week);
    const read = new Set(rows.flatMap((row) => row.aiRead));
    return rows.length === 0 ? null : addresses(standing(a.pages, checkAt(week)).filter((page) => read.has(page.id)));
  };
  const aiN = v == null || v === "wordpress" ? null : addresses(standing(a.pages, t).filter((page) => v.aiRead.includes(page.id)));
  const answers = latest === undefined ? null : pageAnswersOf(passes, latest.weekStart, a.domain);
  const ai: Tile =
    live === 0
      ? none("ai")
      : {
          key: "ai",
          n: aiN,
          of: v === "wordpress" ? { kind: "wordpress" } : v == null ? { kind: "unread" } : { kind: "count", m: live },
          ...(answers === null ? {} : { mentioned: answers }),
          change: null,
          series: aiN === null ? null : lineOf(aiN, aiAt),
          ...(rowsBefore(a.week).length === 0 ? { later: true as const } : {}),
        };

  return { week: a.week, tiles: [pages, google, ai, visits] };
}

/** The first Monday check on or after the property is old enough to be asked for impressions; `null` before the sitemap went in. */
export function countsStartOf(gsc: GoogleConsole, newDays: number): string | null {
  if (gsc.sitemapAt === null) return null;
  const day = new Date(Date.parse(gsc.sitemapAt) + newDays * 86_400_000);
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7));
  return day.toISOString().slice(0, 10);
}

/** The pages live at the latest healthy pass that it read their own search's result page for. */
export function serpReadOf(passes: readonly TilePass[], pages: readonly TilePage[]): ReadonlySet<string> {
  const healthy = [...passes].filter((pass) => pass.healthy).sort((x, y) => x.weekStart.localeCompare(y.weekStart)).at(-1);
  if (healthy === undefined) return new Set();
  // A result read before the page went live says nothing of the page.
  const at = new Date(healthy.at);
  return new Set(pages.flatMap((page) => (standingAt(page, at) && page.search !== null && searchRowsFor(healthy.report, page.search, { tracked: false }).kind !== "unmeasured" ? [page.id] : [])));
}

/** How many pages live at a pass its own results-page reads hold on Google's first page for their own search; `null` where it read none.
 *  The stored weekly read alone, no Search Console, so a hosted and a WordPress site count alike. */
function pagesOnPageOne(pass: TilePass, pages: readonly TilePage[]): number | null {
  const at = new Date(pass.at);
  const on = new Set<string>();
  const read = new Set<string>();
  for (const page of pages) {
    if (!standingAt(page, at) || page.search === null || page.liveUrl === null) continue;
    const rows = searchRowsFor(pass.report, page.search, { tracked: false });
    if (rows.kind === "unmeasured" || rows.value.serp === null) continue;
    read.add(keyOf(page));
    const place = ownPlaceIn({ ...rows.value, ranked: [] }, [page.liveUrl]);
    if (place !== null && place.value <= FIRST_PAGE_PLACES) on.add(keyOf(page));
  }
  return read.size === 0 ? null : on.size;
}

/** On Google's counts: the rule each row of its detail is also given (`googleStateOf`). */
export function googleCountsOf(pages: readonly PublishedPage[], serpRead: ReadonlySet<string>, gsc: GoogleConsole | null, start: string | null): GoogleCounts {
  const states = pages.map((page) => googleStateOf(page.reading ?? null, serpRead.has(page.id)));
  const read = pages.flatMap((page) => googleRead(page.reading?.google) ?? []);
  const visited = pages.filter((page) => page.reading?.googlebot === true || page.reading?.google?.lastCrawl != null).length;
  const shown: GoogleShown =
    read.length > 0
      ? { kind: "shown", n: read.reduce((sum, google) => sum + google.impressions, 0) }
      : gsc === null
        ? { kind: "no-console" }
        : { kind: "waiting", visited, start };
  return { live: pages.length, on: states.filter((state) => state.on).length, unchecked: states.filter((state) => !state.checked).length, shown };
}

/** Every version's counts under the one the live list names at its address. */
function visitsByListed(v: Visits, all: readonly PublishedPage[], listed: readonly PublishedPage[]): Visits {
  const named = new Map(listed.map((page) => [countedBy(page), page.id]));
  const to = new Map(all.map((page) => [page.id, named.get(countedBy(page)) ?? page.id]));
  const pages: Record<string, number> = {};
  for (const [id, n] of Object.entries(v.pages)) pages[to.get(id) ?? id] = (pages[to.get(id) ?? id] ?? 0) + n;
  return { ...v, pages, aiRead: [...new Set(v.aiRead.map((id) => to.get(id) ?? id))] };
}

/** The tiles from the stored reads, with the live list they count and On Google's counts start; `null` where the pages were not read. */
export function resultsOf(a: {
  published: PublishedRead;
  passes: readonly TilePass[];
  rows: readonly TilePage[];
  visits?: Visits | "wordpress" | null;
  gsc: GoogleConsole | null;
  week: string;
  domain: string;
}): { model: TilesModel; pages: ContentModel; visits: Visits | "wordpress" | null; start: string | null; firstLive: Date | null } | null {
  const pages = contentOf(a.published);
  if (pages === null) return null;
  const now = a.published.now;
  // A start that has passed is no longer known: the line then gives no date.
  const begins = a.gsc === null ? null : countsStartOf(a.gsc, PROPERTY_NEW_D);
  const start = begins !== null && begins >= now.toISOString().slice(0, 10) ? begins : null;
  const live = pages.pages.filter((page) => page.publishedAt <= now);
  const google = googleCountsOf(live, serpReadOf(a.passes, a.rows), a.gsc, start);
  const all = a.published.pages ?? [];
  const visits = a.visits == null || a.visits === "wordpress" ? (a.visits ?? null) : visitsByListed(a.visits, all, pages.pages);
  const model = tilesOf({ ...a, visits, pages: a.rows, lists: { live: pages.pages.length, google }, now });
  return { model, pages, visits, start, firstLive: all.length === 0 ? null : new Date(Math.min(...all.map((page) => page.publishedAt.getTime()))) };
}
