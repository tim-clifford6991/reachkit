// SPEC §4 *Overview's four tiles* — each tile's figure, its change on the week
// before and its 6-week series where it has one, from stored rows. Overview's tiles and the Monday
// mail's results both read it. Pure; a week no healthy pass read is a gap, never 0.
import { PROPERTY_NEW_D } from "@/lib/config/constants";
import { googleStateOf } from "@/lib/measure/ladder";
import { addressOf, FIRST_PAGE_PLACES, googleRead, linkedByIn, ownPlaceIn, searchRowsFor, type PlaceReport } from "@/lib/measure/page-reading";
import { contentOf, standingAt, type ContentModel, type PublishedPage, type PublishedRead } from "@/lib/measure/published";
import { classifyReferences, namesOrLinks, namesSite as textNamesSite } from "@/lib/measure/drivers";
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

/** The line under On Google's of-line: how often Google showed the live pages, or why that is not read yet. */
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
  /** The first one's go-live, for a first count. */
  firstLive: Date | null;
  /** `googlePagesOf`: the live pages, those on Google, those not checked yet, and the line beneath. */
  google: { live: number; on: number; unchecked: number; shown: GoogleShown };
}

export type TileChange =
  | { kind: "up" | "down"; n: number; moved?: number }
  | { kind: "same"; moved?: number }
  | { kind: "first"; at: Date }
  | { kind: "unread" }
  | { kind: "due" }
  | { kind: "coming"; n: number }
  | { kind: "golive" };

export interface Tile {
  key: TileKey;
  /** `null` is not counted yet, drawn as a dash. */
  n: number | null;
  /** The "of" line: a count (with the pages not checked yet, on Google), not counted yet, or no live page yet; on Visits, its
   *  window (from `since` while shorter than 28 days), unread, or not seen on WordPress. */
  of:
    | { kind: "count"; m: number; u?: number; first?: number }
    | { kind: "due" }
    | { kind: "none" }
    | { kind: "window"; since: Date | null }
    | { kind: "unread" }
    | { kind: "wordpress" };
  /** On Google's line beneath the of-line. */
  shown?: GoogleShown;
  /** Visits' clicks through beneath its figure; `null` while clicks are off. */
  clicks?: number | null;
  /** The AI tile's line beneath: the panel answers that mentioned or linked the site; absent before the first healthy pass read one. */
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

/** Against the healthy pass before the latest: unread where the latest is not healthy, first where none came before. */
function weeklyChange(passes: readonly TilePass[], now: number, value: (pass: TilePass) => number | null): TileChange {
  const latest = passes.at(-1)!;
  if (!latest.healthy) return { kind: "unread" };
  const prior = passes.slice(0, -1).filter((pass) => pass.healthy && value(pass) !== null).at(-1);
  return prior === undefined ? { kind: "first", at: new Date(latest.at) } : diff(now, value(prior)!);
}

/** A week's value over the window's weeks; a week no healthy pass read is a gap. */
function seriesOf(passes: readonly TilePass[], week: string, value: (pass: TilePass) => number | null): (number | null)[] {
  return Array.from({ length: TILE_WEEKS }, (_, i) => {
    const pass = passes.find((p) => p.weekStart === weeksBefore(week, TILE_WEEKS - 1 - i));
    return pass?.healthy === true ? value(pass) : null;
  });
}

/** The rows standing at `at`, one per publication, as the live list counts them. */
const standing = (pages: readonly TilePage[], at: number): TilePage[] => pages.filter((page) => standingAt(page, new Date(at)));

/** The pages standing at a pass that were on Google by then; `null` before any page's first count, so those weeks are gaps. */
function onGoogleIn(pass: TilePass, pages: readonly TilePage[]): number | null {
  const at = Date.parse(pass.at);
  const since = pages.flatMap((page) => (page.onGoogle == null ? [] : [Date.parse(page.onGoogle)]));
  if (since.length === 0 || Math.min(...since) > at) return null;
  return standing(pages, at).filter((page) => page.onGoogle != null && Date.parse(page.onGoogle) <= at).length;
}

/** A stored answer cell names the site: the mention the AI detail's marks count (`answers-store.ts`). */
export function namesSite(cell: unknown, domain: string): boolean {
  const c = cell as { kind?: string; citedDomains?: readonly string[]; named?: boolean } | null;
  return c?.kind === "answered" && (c.named === true || classifyReferences(c.citedDomains ?? [], domain).mentioned);
}

/** The AI tile's line beneath: the window's answered, unbranded panel answers on AI Overview, AI Mode and ChatGPT, and those that mentioned or
 *  linked the site; `named` is the sites each of those answers named or cited, which the competitors' counts read over the same N. */
export interface AiAnswers {
  k: number;
  n: number;
  named: readonly (readonly string[])[];
}

/** A healthy pass in the AI window ending at `week`: the only weeks that count toward "asked". */
export const inAiWindow = (pass: TilePass, week: string): boolean => pass.healthy && pass.weekStart >= weeksBefore(week, AI_WINDOW_WEEKS - 1) && pass.weekStart <= week;

/** The pages asked over the weeks ending at `week`, those an answer linked, and those only named. */
export function aiWindowOf(passes: readonly TilePass[], pages: readonly TilePage[], week: string, domain = ""): { asked: Set<string>; linked: Set<string>; mentioned: Set<string> } {
  const asked = new Set<string>();
  const linked = new Set<string>();
  const named = new Set<string>();
  for (const pass of passes) {
    if (!inAiWindow(pass, week)) continue;
    for (const [address, page] of liveAt(pages, Date.parse(pass.at))) {
      const by = linkedByIn(pass.report, page.id, page.liveUrl!);
      if (by === null) continue;
      asked.add(address);
      if (by.length > 0) linked.add(address);
      const rows = (pass.report.pageQuestions?.rows ?? []).filter((row) => row.publicationId === page.id);
      if (domain !== "" && rows.some((row) => [row.cell, ...row.engines.map((e) => e.cell)].some((cell) => namesSite(cell, domain)))) named.add(address);
    }
  }
  return { asked, linked, mentioned: new Set([...named].filter((address) => !linked.has(address))) };
}

/** The window ending at `week`'s panel answers, over the weeks that asked its newest set; `null` where no healthy pass in it read one.
 *  A question that names the site proves nothing, so it is left out; a page's own question is that page's evidence, never the panel's. */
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

/** How many of the panel's answers named or cited each domain: the competitors' AI counts, on the tile's own N. */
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
  /** Pages planned to go live later this week. */
  coming: number;
  /** A page is set to go live. */
  goLive: boolean;
}): TilesModel {
  const passes = [...a.passes].sort((x, y) => x.weekStart.localeCompare(y.weekStart));
  const t = a.now.getTime();
  const live = a.lists.live;
  const latest = passes.at(-1);

  // Every line is the tile's figure at each Monday's check, oldest first; the last point is the figure on the tile.
  const mondays = Array.from({ length: TILE_WEEKS - 1 }, (_, i) => weeksBefore(a.week, TILE_WEEKS - 1 - i));
  const checkAt = (week: string): number => Date.parse(passes.find((pass) => pass.weekStart === week)?.at ?? `${week}T12:00:00Z`);
  const lineOf = (n: number | null, at: (week: string) => number | null): (number | null)[] => [...mondays.map(at), n];

  // Pages: every publication ever published, taken-down ones included: the same unit as the figure.
  const ever = new Set(a.pages.map((page) => page.id));
  const weekly = lineOf(live, (week) => standing(a.pages, checkAt(week)).length);
  const lastWeek = weekly.at(-2)!;
  const pages: Tile =
    live === 0
      ? { key: "pages", n: 0, of: { kind: "none" }, change: a.goLive ? { kind: "golive" } : null, series: null }
      : {
          key: "pages",
          n: live,
          of: { kind: "count", m: ever.size },
          change:
            latest === undefined
              ? a.coming > 0 ? { kind: "coming", n: a.coming } : null
              : lastWeek === 0 && a.lists.firstLive !== null ? { kind: "first", at: a.lists.firstLive } : diff(live, lastWeek!),
          series: weekly,
        };

  const none = (key: TileKey): Tile => ({ key, n: null, of: { kind: "none" }, change: null, series: null });
  const due = (key: TileKey): Tile => ({ key, n: null, of: { kind: "due" }, change: { kind: "due" }, series: null });

  // On Google: the figure is the Google list's; the weeks before are rebuilt from each page's first date on Google.
  const g = a.lists.google;
  // Pages on the first page for their own search at the latest healthy Monday check, of those still live now, so it never exceeds {m}.
  const checked = passes.filter((pass) => pass.healthy).at(-1);
  const first = checked === undefined ? null : pagesOnPageOne(checked, a.pages.filter((page) => standingAt(page, a.now)));
  const googleValue = (pass: TilePass): number | null => (pass === latest ? g.on : onGoogleIn(pass, a.pages));
  const google: Tile =
    g.live === 0
      ? none("google")
      : g.unchecked === g.live
        ? due("google")
        : {
            key: "google",
            n: g.on,
            of: { kind: "count", m: g.live, u: g.unchecked, ...(first === null ? {} : { first: first.n }) },
            shown: g.shown,
            change: latest === undefined ? null : weeklyChange(passes, g.on, googleValue),
            series: seriesOf(passes, a.week, googleValue),
          };

  // Visits and AI: a Monday's point is read from the weekly rows of the 28 days before it; four weeks with no row are a gap, never 0.
  const v = a.visits;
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
              clicks: v.clicks,
              change: visitsChange(v, a.week, visitsAt),
              series: lineOf(v.n, visitsAt),
              ...(rowsBefore(a.week).length === 0 ? { later: true as const } : {}),
            };

  // Pages Read by AI Apps: the standing live pages an AI app fetched in 28 days. No change line: mentions are another measure.
  const aiAt = (week: string): number | null => {
    const rows = rowsBefore(week);
    const read = new Set(rows.flatMap((row) => row.aiRead));
    return rows.length === 0 ? null : standing(a.pages, checkAt(week)).filter((page) => read.has(page.id)).length;
  };
  const aiN = v == null || v === "wordpress" ? null : v.aiRead.filter((id) => standing(a.pages, t).some((page) => page.id === id)).length;
  const answers = latest === undefined ? null : aiAnswersOf(passes, latest.weekStart, a.domain);
  const ai: Tile =
    live === 0
      ? none("ai")
      : {
          key: "ai",
          n: aiN,
          of: v === "wordpress" ? { kind: "wordpress" } : v == null ? { kind: "unread" } : { kind: "count", m: live },
          ...(answers === null ? {} : { mentioned: { k: answers.k, n: answers.n } }),
          change: null,
          series: aiN === null ? null : lineOf(aiN, aiAt),
          ...(rowsBefore(a.week).length === 0 ? { later: true as const } : {}),
        };

  return { tiles: [pages, google, ai, visits] };
}

/** Against last Monday's point, once each of its four weeks was counted; a first count while the window is still filling, else no line. */
function visitsChange(v: Visits, week: string, visitsAt: (week: string) => number | null): TileChange | null {
  const last = weeksBefore(week, 1);
  const counted = [1, 2, 3, 4].filter((k) => v.byWeek.some((row) => row.week === weeksBefore(last, k))).length;
  if (counted === 4) return diff(v.n, visitsAt(last)!);
  return v.since === null || counted > 0 ? null : { kind: "first", at: new Date(`${v.since}T12:00:00Z`) };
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

/** How many pages live at a pass its own results-page reads hold on Google's first page for their own search, of those it read; `null` where it read none.
 *  The stored weekly read alone, no Search Console, so a hosted and a WordPress site count alike. */
export function pagesOnPageOne(pass: TilePass, pages: readonly TilePage[]): { n: number; of: number } | null {
  const at = new Date(pass.at);
  let n = 0;
  let of = 0;
  for (const page of pages) {
    if (!standingAt(page, at) || page.search === null || page.liveUrl === null) continue;
    const rows = searchRowsFor(pass.report, page.search, { tracked: false });
    if (rows.kind === "unmeasured" || rows.value.serp === null) continue;
    of += 1;
    const place = ownPlaceIn({ ...rows.value, ranked: [] }, [page.liveUrl]);
    if (place !== null && place.value <= FIRST_PAGE_PLACES) n += 1;
  }
  return of === 0 ? null : { n, of };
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

/** The tiles from the stored reads, with the live list they count and On Google's counts start; `null` where the pages were not read. */
export function resultsOf(a: {
  published: PublishedRead;
  passes: readonly TilePass[];
  rows: readonly TilePage[];
  visits?: Visits | "wordpress" | null;
  gsc: GoogleConsole | null;
  week: string;
  domain: string;
  coming: number;
  goLive: boolean;
}): { model: TilesModel; pages: ContentModel; start: string | null; firstLive: Date | null } | null {
  const pages = contentOf(a.published);
  if (pages === null) return null;
  const now = a.published.now;
  // A start that has passed is no longer known: the line then gives no date.
  const begins = a.gsc === null ? null : countsStartOf(a.gsc, PROPERTY_NEW_D);
  const start = begins !== null && begins >= now.toISOString().slice(0, 10) ? begins : null;
  const live = pages.pages.filter((page) => page.publishedAt <= now);
  const google = googleCountsOf(live, serpReadOf(a.passes, a.rows), a.gsc, start);
  const firstLive = pages.pages.at(-1)?.publishedAt ?? null;
  const model = tilesOf({ ...a, pages: a.rows, lists: { live: pages.pages.length, firstLive, google }, now });
  return { model, pages, start, firstLive };
}
