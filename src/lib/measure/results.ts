// SPEC §4 *Overview's four tiles* — each tile's figure, what its one line says
// and its 6-week series, from stored rows. Overview's tiles and the Monday
// mail's results both read it. Pure; a week with no reading is drawn at 0 and marked unread.
import { ANSWER_RATE_WEEKS, FIRST_PAGE_PLACES, PROPERTY_NEW_D, TILE_WEEKS } from "@/lib/config/constants";
import { googleStateOf } from "@/lib/measure/ladder";
import { addressOf, googleRead, linkedByIn, normalised, ownPlaceIn, searchRowsFor, type PlaceReport } from "@/lib/measure/page-reading";
import { contentOf, countedBy, standingAt, type ContentModel, type PublishedPage, type PublishedRead } from "@/lib/measure/published";
import { classifyReferences, namesOrLinks, namesSite as textNamesSite } from "@/lib/measure/drivers";
import { newestSet } from "@/lib/market/prompts/rate";
import type { PromptsSection } from "@/lib/scan/report";
import type { Visits } from "@/lib/publish/reads/visits";
import { addDays, localDay, mondayOf, WEEK_MS } from "@/lib/scan/weekly/week";

export const TILE_KEYS = ["pages", "google", "ai", "visits"] as const;
export type TileKey = (typeof TILE_KEYS)[number];

/** One weekly pass: its Monday, when it ran, whether its health checks passed, and its report. */
export interface TilePass {
  weekStart: string;
  at: string;
  healthy: boolean;
  /** Whether its Google results were read: false only where too many timed out, whatever else its checks failed. */
  googleRead: boolean;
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
  /** The place Search Console holds it at on that search (`consolePlace`); `null` where it has none. */
  consolePlace?: number | null;
}

/** On Google's line: how often Google showed the live pages, or why that is not read yet. */
export type GoogleShown =
  | { kind: "shown"; n: number }
  | { kind: "waiting"; visited: number; start: string | null }
  | { kind: "no-console" };

/** The site's Search Console property: `null` where it has none (never verified). */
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

/** What Google showed over 28 days, of one page or of every live page: each figure `null` where not read, never 0. */
export interface GoogleFigures {
  impressions: number | null;
  clicks: number | null;
  /** Impressions against the Monday check before; `null` where either was not read. */
  change: TileChange | null;
  /** Impressions by `seriesOf`: each point is the 28 days to its Monday's check, never that week's own. */
  line: readonly TileWeek[];
}

/** One live page's figures, by address, so its versions are one page. */
export interface PageResult extends GoogleFigures {
  id: string;
  /** The searches Google showed it for, most shown first; empty where none was read. */
  searches: readonly { query: string; impressions: number; position: number }[];
  /** Google, AI apps and other sites; `null` where none is counted and no full UTC day has been, or visits were not read. */
  visits: number | null;
  /** Those visits by source; `null` where `visits` is. */
  bySource: Visits["bySource"] | null;
  readByAi: boolean | null;
  /** First live at its address, and when the version there now replaced the last; `null` where none was replaced. */
  published: Date;
  updated: Date | null;
}

/** The rows' totals; `gone` is the visits to pages no longer live, which `visits` holds and no row does. */
export interface PageTotals extends GoogleFigures {
  clicksLine: readonly TileWeek[];
  visits: number | null;
  gone: number;
  readByAi: number | null;
}

/** This week's counts, taken by the functions that build the lists the tiles open. */
export interface TileLists {
  /** The rows of This Week's *Live pages* (`contentOf`). */
  live: number;
  /** `googlePagesOf`: the live pages, those on Google, those not checked yet, and the line beneath. */
  google: GoogleCounts;
  /** `googleFiguresOf` over the same pages. */
  figures: GoogleFigures;
}

/** On Google's times shown against last Monday's check, or a latest pass that could not be read. */
export type TileChange = { kind: "up" | "down"; n: number } | { kind: "same" } | { kind: "unread" };

/** One week of a tile's line; `read` tells a counted 0 from a week with no reading, which is drawn at 0. */
export interface TileWeek {
  value: number;
  read: boolean;
}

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
    | { kind: "unread" };
  /** Pages Live's line: the addresses that first went live in the last seven days. */
  fresh?: number;
  /** On Google's line. */
  shown?: GoogleShown;
  /** Visits' line: those that came from Google. */
  fromGoogle?: number;
  /** Visits' clicks through, which its detail states; `null` while clicks are off. */
  clicks?: number | null;
  /** `aiAnswersOf`; absent before the first pass read an answer. */
  mentioned?: { k: number; n: number };
  change: TileChange | null;
  /** `seriesOf`: every week of the window, oldest first. */
  series: readonly TileWeek[];
}

/** The addresses Linked by AI counts over its weeks: `aiPagesFor` turns them into the rows every AI count is taken from. */
export interface AiWindow {
  weeks: number;
  asked: readonly string[];
  /** Asked, and an AI app gave an answer: the only pages that can read "none". */
  answered: readonly string[];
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
export function liveAt(pages: readonly TilePage[], t: number): Map<string, TilePage> {
  const out = new Map<string, TilePage>();
  for (const page of pages) if (isLive(page, t)) out.set(addressOf(page.liveUrl!), page);
  return out;
}

function diff(now: number, before: number): Extract<TileChange, { kind: "up" | "down" | "same" }> {
  return now > before ? { kind: "up", n: now - before } : now < before ? { kind: "down", n: before - now } : { kind: "same" };
}

/** The Monday `k` weeks before `week`. */
export function weeksBefore(week: string, k: number): string {
  return addDays(week, -7 * k);
}

/** Every tile's line: the window's Mondays before `week`, oldest first, then `now`; a week with no reading is an unread 0, so each line spans the whole window. */
function seriesOf(week: string, now: number | null, at: (week: string) => number | null): TileWeek[] {
  return Array.from({ length: TILE_WEEKS }, (_, i) => {
    const value = i === TILE_WEEKS - 1 ? now : at(weeksBefore(week, TILE_WEEKS - 1 - i));
    return { value: value ?? 0, read: value !== null };
  });
}

/** When `week`'s Monday check ran. */
const checkAt = (passes: readonly TilePass[], week: string): number => Date.parse(passes.find((pass) => pass.weekStart === week)?.at ?? `${week}T12:00:00Z`);
// A pass stores its reading on the UTC week closed before it ran, which east of UTC is a week earlier than its own Monday's.
const closedBefore = (at: number): string => addDays(mondayOf(localDay(at, "UTC")), -7);

type GoogleRows = { passes: readonly TilePass[]; visits: Visits | null; week: string };

/** A figure of Google's stored at a Monday's check, over every page or the one at `address`; `null` where that check stored none. */
const googleAt = (a: GoogleRows, figure: "shown" | "clicks", address?: string) => (week: string): number | null => {
  const stored = closedBefore(checkAt(a.passes, week));
  const rows = (a.visits?.googleByWeek ?? []).filter((row) => row.week === stored && (address === undefined || row.page === address));
  return rows.length === 0 ? null : rows.reduce((sum, row) => sum + row[figure], 0);
};

/** Google's figures over `pages`, against the weeks stored for every page or for the one at `address`. */
function googleFiguresOf(a: GoogleRows & { pages: readonly PublishedPage[]; address?: string }): GoogleFigures {
  const read = a.pages.flatMap((page) => googleRead(page.reading?.google) ?? []);
  const total = (figure: "impressions" | "clicks"): number | null => (read.length === 0 ? null : read.reduce((sum, google) => sum + google[figure], 0));
  const impressions = total("impressions");
  const at = googleAt(a, "shown", a.address);
  const unread = [...a.passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart)).at(-1)?.googleRead === false;
  // The stored week, never the drawn one: a week drawn at 0 for want of a reading is no fall or rise.
  const before = at(weeksBefore(a.week, 1));
  return {
    impressions,
    clicks: total("clicks"),
    change: unread ? { kind: "unread" } : impressions !== null && before !== null ? diff(impressions, before) : null,
    line: seriesOf(a.week, unread ? null : impressions, at),
  };
}

/** The rows standing at `at`, every version; `addresses` counts them as the live list does. */
const standing = (pages: readonly TilePage[], at: number): TilePage[] => pages.filter((page) => standingAt(page, new Date(at)));
const keyOf = (page: TilePage): string => countedBy({ id: page.id, url: page.liveUrl });
const addresses = (pages: readonly TilePage[]): number => new Set(pages.map(keyOf)).size;

/** When each address first went live: an update is not a new page. */
function bornOf(pages: readonly TilePage[]): ReadonlyMap<string, number> {
  const born = new Map<string, number>();
  for (const page of pages) born.set(keyOf(page), Math.min(born.get(keyOf(page)) ?? Infinity, Date.parse(page.publishedAt)));
  return born;
}

/** The pages standing at a pass that were on Google by then; `null` before any page's first count. */
function onGoogleIn(pass: TilePass, pages: readonly TilePage[]): number | null {
  const at = Date.parse(pass.at);
  const since = pages.flatMap((page) => (page.onGoogle == null ? [] : [Date.parse(page.onGoogle)]));
  if (since.length === 0 || Math.min(...since) > at) return null;
  return addresses(standing(pages, at).filter((page) => page.onGoogle != null && Date.parse(page.onGoogle) <= at));
}

/** A stored answer cell names the site or links a page of it: decided when the answer was read, so every count and mark agrees. */
export const namesSite = (cell: QuestionRow["cell"]): boolean => cell.kind === "answered" && namesOrLinks(cell);

/** The one AI count, the customer's and the competitors': the window's answered, unbranded tracked questions on AI Overview, AI Mode and ChatGPT,
 *  and those that mentioned or linked the site. `compared` is the answers read for the competitors' names as well as their links, as the
 *  site's always are: how many mentioned the site, and the competitors each named or cited. */
export interface AiAnswers {
  k: number;
  n: number;
  compared: { k: number; named: readonly (readonly string[])[] };
}

/** A pass in the AI window ending at `week`. */
export const inAiWindow = (pass: TilePass, week: string): boolean => pass.weekStart >= weeksBefore(week, ANSWER_RATE_WEEKS - 1) && pass.weekStart <= week;

/** Whether a page went live after the newest pass: the next one reads it first, where an older page takes its turn. */
export function newSince(passes: readonly TilePass[]): (publishedAt: Date) => boolean {
  const last = Math.max(...passes.map((pass) => Date.parse(pass.at)));
  return (publishedAt) => publishedAt.getTime() > last;
}

type QuestionRow = NonNullable<PlaceReport["pageQuestions"]>["rows"][number];

// A row stored before per-engine cells carries the AI Overview's cell alone.
const enginesOf = (row: QuestionRow): Pick<QuestionRow["engines"][number], "cell" | "rivals">[] => (row.engines.length === 0 ? [{ cell: row.cell }] : [...row.engines]);
const cellsOf = (row: QuestionRow): QuestionRow["cell"][] => enginesOf(row).map((e) => e.cell);

/** A pass's page questions at least one engine was read for: the pass's health checks judge the panel, and a question nobody read says nothing of its page. */
export const readRowsOf = (pass: TilePass): QuestionRow[] => (pass.report.pageQuestions?.rows ?? []).filter((row) => cellsOf(row).some((cell) => cell.kind !== "unmeasured"));

/** A pass's page questions that do not name the site: one that does proves nothing. */
function unbrandedOf(pass: TilePass, domain: string): QuestionRow[] {
  const siteName = pass.prompts?.siteName ?? null;
  return (pass.report.pageQuestions?.rows ?? []).filter(({ question }) => ![question.search, question.wording?.text ?? ""].some((text) => textNamesSite(text, siteName, domain)));
}

/** The pages asked over the weeks ending at `week`, those answered, those an answer linked, and those only named. */
export function aiWindowOf(passes: readonly TilePass[], pages: readonly TilePage[], week: string): { asked: Set<string>; answered: Set<string>; linked: Set<string>; mentioned: Set<string> } {
  const asked = new Set<string>();
  const answered = new Set<string>();
  const linked = new Set<string>();
  const named = new Set<string>();
  for (const pass of passes) {
    if (!inAiWindow(pass, week)) continue;
    const read = readRowsOf(pass);
    for (const [address, page] of liveAt(pages, Date.parse(pass.at))) {
      const rows = read.filter((row) => row.publicationId === page.id);
      if (rows.length === 0) continue;
      asked.add(address);
      if (linkedByIn(pass.report, page.id, page.liveUrl!)?.length) linked.add(address);
      if (rows.some((row) => cellsOf(row).some((cell) => cell.kind === "answered"))) answered.add(address);
      if (rows.some((row) => cellsOf(row).some(namesSite))) named.add(address);
    }
  }
  return { asked, answered, linked, mentioned: new Set([...named].filter((address) => !linked.has(address))) };
}

/** The window's answers to the site's one tracked set: its searches over the healthy weeks that asked the newest set, and its pages' own
 *  questions over every week that read one. A question that names the site proves nothing, so it is left out; `null` where none was read. */
export function aiAnswersOf(passes: readonly TilePass[], week: string, domain: string): AiAnswers | null {
  let [k, n, comparedK] = [0, 0, 0];
  const named: (readonly string[])[] = [];
  // `rivals` is `null` where only the answer's links were read.
  const count = (rivals: readonly string[] | null, mentions: boolean): void => {
    n += 1;
    if (mentions) k += 1;
    if (rivals === null) return;
    named.push(rivals);
    if (mentions) comparedK += 1;
  };
  const window = passes.filter((pass) => inAiWindow(pass, week)).sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  for (const { cell, rivals } of window.flatMap((pass) => unbrandedOf(pass, domain)).flatMap(enginesOf)) {
    if (cell.kind === "answered") count(rivals ?? null, namesSite(cell));
  }
  for (const pass of newestSet(window.filter((each) => each.healthy), (p) => p.prompts)) {
    const prompts = pass.prompts ?? null;
    const kinds = new Map((prompts?.asked ?? []).map((prompt) => [prompt.id, prompt.kind]));
    for (const answer of prompts?.answers ?? []) {
      // A template week's prompts, branded ones included, are not in the set.
      if (kinds.get(answer.promptId) !== "search") continue;
      count(answer.rivals, namesOrLinks({ namesCustomer: answer.linked, ...(answer.named ? { named: true as const } : {}) }));
    }
    // One Google answer is one answer, though a page and the twelve share its search.
    const pages = new Set(unbrandedOf(pass, domain).flatMap((row) => (row.cell.kind === "answered" ? [normalised(row.question.search)] : [])));
    for (const { search, cell } of pass.overview ?? []) {
      if ((cell as { kind?: string }).kind !== "answered" || pages.has(normalised(search)) || textNamesSite(search, prompts?.siteName ?? null, domain)) continue;
      count(null, namesOrLinks(cell as Parameters<typeof namesOrLinks>[0]));
    }
  }
  return n === 0 ? null : { k, n, compared: { k: comparedK, named } };
}

/** How many of the compared answers named or cited a domain: a competitor's AI count. */
export function namedCount(answers: AiAnswers, domain: string): number {
  return answers.compared.named.filter((hosts) => classifyReferences(hosts, domain).cited).length;
}

export function tilesOf(a: {
  passes: readonly TilePass[];
  pages: readonly TilePage[];
  /** The site's visits; `null` where unread, absent where not read at all. */
  visits?: Visits | null;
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

  // A line ends on the tile's figure, or on `now` where it draws another count or outlives the figure.
  const drawn = (tile: Omit<Tile, "series">, at: (week: string) => number | null, now = tile.n): Tile => ({ ...tile, series: seriesOf(a.week, now, at) });

  const born = bornOf(a.pages);
  const fresh = new Set(standing(a.pages, t).map(keyOf).filter((key) => born.get(key)! > t - WEEK_MS)).size;
  const pages = drawn(
    live === 0 ? { key: "pages", n: 0, of: { kind: "none" }, change: null } : { key: "pages", n: live, of: { kind: "all" }, fresh, change: null },
    (week) => addresses(standing(a.pages, checkAt(passes, week))),
  );

  const none = (key: TileKey): Omit<Tile, "series"> => ({ key, n: null, of: { kind: "none" }, change: null });

  const v = a.visits;
  const g = a.lists.google;
  // Pages on the first page for their own search at the latest healthy Monday check, of those still live now, so it never exceeds {m}.
  const checked = passes.filter((pass) => pass.healthy).at(-1);
  const first = checked === undefined ? null : pagesOnPageOne(checked, a.pages.filter((page) => standingAt(page, a.now)));
  const unread = latest?.googleRead === false;
  // Without Search Console nothing counts how often a page is shown, so the line is the figure's own.
  const noConsole = g.shown.kind === "no-console";
  const onGoogleAt = (week: string): number | null => {
    const pass = passes.find((p) => p.weekStart === week && p.healthy);
    return pass === undefined ? null : onGoogleIn(pass, a.pages);
  };
  const googleTile: Omit<Tile, "series"> =
    g.live === 0
      ? { ...none("google"), shown: g.shown }
      : g.unchecked === g.live
        ? { key: "google", n: null, of: { kind: "due" }, shown: g.shown, change: null }
        : {
            key: "google",
            n: g.on,
            of: { kind: "count", m: g.live, u: g.unchecked, ...(first === null ? {} : { first }) },
            shown: g.shown,
            change: a.lists.figures.change,
          };
  const google = noConsole ? drawn(googleTile, onGoogleAt, !unread && g.unchecked < g.live ? g.on : null) : { ...googleTile, series: a.lists.figures.line };

  // Visits and AI: a Monday's point is read from the weekly rows of the 28 days before it; four weeks with no row are no reading.
  const rowsBefore = (week: string) => (v == null ? [] : v.byWeek.filter((row) => row.week >= weeksBefore(week, 4) && row.week < week));
  const visitsAt = (week: string): number | null => {
    const rows = rowsBefore(week);
    return rows.length === 0 ? null : rows.reduce((sum, row) => sum + row.visits, 0);
  };
  const visits = drawn(
    live === 0
      ? none("visits")
      : v == null
        ? { key: "visits", n: null, of: { kind: "unread" }, change: null }
        : {
            key: "visits",
            n: v.n,
            of: { kind: "window", since: v.since === null ? null : new Date(`${v.since}T12:00:00Z`) },
            fromGoogle: v.bySource.google,
            clicks: v.clicks,
            change: null,
          },
    visitsAt,
    // With no page live, visits already counted still stand; a 0 is not a count.
    live === 0 ? v?.n || null : (v?.n ?? null),
  );

  // Read by AI: the standing live pages an AI app fetched in 28 days.
  const aiAt = (week: string): number | null => {
    const rows = rowsBefore(week);
    const read = new Set(rows.flatMap((row) => row.aiRead));
    return rows.length === 0 ? null : addresses(standing(a.pages, checkAt(passes, week)).filter((page) => read.has(keyOf(page))));
  };
  const aiN = v == null ? null : addresses(standing(a.pages, t).filter((page) => v.aiRead.includes(page.id)));
  const answers = latest === undefined ? null : aiAnswersOf(passes, latest.weekStart, a.domain);
  const ai = drawn(
    live === 0
      ? none("ai")
      : {
          key: "ai",
          n: aiN,
          of: v == null ? { kind: "unread" } : { kind: "count", m: live },
          ...(answers === null ? {} : { mentioned: { k: answers.k, n: answers.n } }),
          change: null,
        },
    aiAt,
  );

  return { week: a.week, tiles: [pages, google, ai, visits] };
}

/** The first Monday check on or after the property is old enough to be asked for impressions; `null` before the sitemap went in. */
export function countsStartOf(gsc: GoogleConsole, newDays: number): string | null {
  if (gsc.sitemapAt === null) return null;
  return mondayOf(addDays(localDay(Date.parse(gsc.sitemapAt), "UTC"), newDays + 6));
}

/** The pages live at the latest pass that read Google, where it read their own search's result page. */
export function serpReadOf(passes: readonly TilePass[], pages: readonly TilePage[]): ReadonlySet<string> {
  const last = [...passes].filter((pass) => pass.googleRead).sort((x, y) => x.weekStart.localeCompare(y.weekStart)).at(-1);
  if (last === undefined) return new Set();
  // A result read before the page went live says nothing of the page.
  const at = new Date(last.at);
  const read = (search: string): boolean => {
    const rows = searchRowsFor(last.report, search, { tracked: false });
    return rows.kind !== "unmeasured" && rows.value.serp !== null;
  };
  return new Set(pages.flatMap((page) => (standingAt(page, at) && page.search !== null && read(page.search) ? [page.id] : [])));
}

/** How many pages live at a pass are on Google's first page for their own search, by its results-page reads, or by Search Console
 *  where it read none for the page; `null` where neither placed any. */
function pagesOnPageOne(pass: TilePass, pages: readonly TilePage[]): number | null {
  const at = new Date(pass.at);
  const on = new Set<string>();
  const read = new Set<string>();
  for (const page of pages) {
    if (!standingAt(page, at) || page.search === null || page.liveUrl === null) continue;
    const rows = searchRowsFor(pass.report, page.search, { tracked: false });
    const bought = rows.kind !== "unmeasured" && rows.value.serp !== null;
    const place = bought ? (ownPlaceIn({ ...rows.value, ranked: [] }, [page.liveUrl])?.value ?? null) : (page.consolePlace ?? null);
    if (!bought && place === null) continue;
    read.add(keyOf(page));
    if (place !== null && place <= FIRST_PAGE_PLACES) on.add(keyOf(page));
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

/** Each address's counts under the page the live list names there. */
function visitsByListed(v: Visits, listed: readonly PublishedPage[]): Visits {
  const ids = new Map(listed.map((page) => [countedBy(page), page.id]));
  const idOf = (address: string): string => ids.get(address) ?? address;
  return { ...v, pages: Object.fromEntries(Object.entries(v.pages).map(([address, own]) => [idOf(address), own])), aiRead: v.aiRead.map(idOf) };
}

/** After a pass that could not read Google, each page keeps the place the last pass that did read, and its change on the one before. */
function withHeldPlaces(published: PublishedRead, passes: readonly TilePass[], rows: readonly TilePage[]): PublishedRead {
  const sorted = [...passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  if (published.pages === null || sorted.at(-1)?.googleRead !== false) return published;
  const [last, before] = sorted.filter((pass) => pass.googleRead).reverse();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const pages = published.pages.map((page): PublishedPage => {
    const { search = null, liveUrl = null } = byId.get(page.id) ?? {};
    // Search Console's place is this week's own, whatever the pass could not read.
    if (page.reading == null || page.reading.place?.source === "gsc" || search === null || liveUrl === null) return page;
    const placeIn = (pass: TilePass | undefined): ReturnType<typeof ownPlaceIn> => {
      const read = pass === undefined ? null : searchRowsFor(pass.report, search, { tracked: false });
      return read === null || read.kind === "unmeasured" ? null : ownPlaceIn(read.value, [liveUrl]);
    };
    const held = placeIn(last);
    if (held === null) return page;
    const prev = placeIn(before);
    return { ...page, reading: { ...page.reading, place: { ...held, query: search }, prev: prev?.source === held.source ? prev.value : null } };
  });
  return { ...published, pages };
}

/** The searches an opened page lists. */
const SEARCHES_SHOWN = 5;

/** Each live page's figures, best first (clicks, impressions, visits, newest; a figure not read sorts as none), and their totals. */
function pageResultsOf(a: GoogleRows & { live: readonly PublishedPage[]; rows: readonly TilePage[]; now: Date; total: GoogleFigures }): { rows: PageResult[]; totals: PageTotals } {
  const { visits: v, now } = a;
  const born = bornOf(a.rows);
  const newest = new Map<string, number>();
  for (const page of standing(a.rows, now.getTime())) newest.set(keyOf(page), Math.max(newest.get(keyOf(page)) ?? 0, Date.parse(page.publishedAt)));
  const rows = a.live.map((page): PageResult => {
    const address = countedBy(page);
    // Visits are counted by UTC day, so the first full one is the day after it went live.
    const counted = addDays(localDay(page.publishedAt, "UTC"), 2) <= localDay(now, "UTC");
    const { n, ...bySource } = v?.pages[page.id] ?? { n: 0, google: 0, ai: 0, other: 0 };
    const known = v !== null && (n > 0 || counted);
    const published = born.get(address) ?? page.publishedAt.getTime();
    const updated = newest.get(address) ?? published;
    return {
      ...googleFiguresOf({ ...a, pages: [page], address }),
      id: page.id,
      searches: (googleRead(page.reading?.google)?.queries ?? []).slice(0, SEARCHES_SHOWN).map(({ query, impressions, position }) => ({ query, impressions, position })),
      visits: known ? n : null,
      bySource: known ? bySource : null,
      readByAi: v === null ? null : v.aiRead.includes(page.id),
      published: new Date(published),
      updated: updated > published ? new Date(updated) : null,
    };
  });
  const rank = (row: PageResult): readonly number[] => [row.clicks ?? 0, row.impressions ?? 0, row.visits ?? 0, row.published.getTime()];
  rows.sort((x, y) => rank(x).reduce((sum, n, i) => sum || rank(y)[i]! - n, 0) || x.id.localeCompare(y.id));
  return {
    rows,
    totals: {
      ...a.total,
      clicksLine: seriesOf(a.week, a.total.change?.kind === "unread" ? null : a.total.clicks, googleAt(a, "clicks")),
      visits: v?.n ?? null,
      gone: (v?.n ?? 0) - rows.reduce((sum, row) => sum + (row.visits ?? 0), 0),
      readByAi: v === null ? null : rows.filter((row) => row.readByAi).length,
    },
  };
}

/** The tiles from the stored reads, with the live list they count, each page's figures and On Google's counts start; `null` where the pages were not read. */
export function resultsOf(a: {
  published: PublishedRead;
  passes: readonly TilePass[];
  rows: readonly TilePage[];
  visits?: Visits | null;
  gsc: GoogleConsole | null;
  week: string;
  domain: string;
}): { model: TilesModel; pages: ContentModel; rows: readonly PageResult[]; totals: PageTotals; visits: Visits | null; start: string | null; firstLive: Date | null } | null {
  const published = withHeldPlaces(a.published, a.passes, a.rows);
  const pages = contentOf(published);
  if (pages === null) return null;
  const now = a.published.now;
  // A start that has passed is no longer known: the line then gives no date.
  const begins = a.gsc === null ? null : countsStartOf(a.gsc, PROPERTY_NEW_D);
  const start = begins !== null && begins >= now.toISOString().slice(0, 10) ? begins : null;
  const live = pages.pages.filter((page) => page.publishedAt <= now);
  const google = googleCountsOf(live, serpReadOf(a.passes, a.rows), a.gsc, start);
  const all = a.published.pages ?? [];
  const visits = a.visits == null ? null : visitsByListed(a.visits, pages.pages);
  const stored = { passes: a.passes, visits, week: a.week };
  const figures = googleFiguresOf({ ...stored, pages: live });
  const model = tilesOf({ ...a, visits, pages: a.rows, lists: { live: pages.pages.length, google, figures }, now });
  return { model, pages, ...pageResultsOf({ ...stored, live, rows: a.rows, now, total: figures }), visits, start, firstLive: all.length === 0 ? null : new Date(Math.min(...all.map((page) => page.publishedAt.getTime()))) };
}
