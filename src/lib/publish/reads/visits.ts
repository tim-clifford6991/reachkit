// SPEC §4 *Overview's four tiles* · SPEC §7 *Hosted reads are counts* — the one read of a site's visits over 28 days, by
// source, with the clicks through beneath; Overview's Visits tile and the Monday mail both read it. Stored rows only.
// The headline is Google, AI apps and other sites; "opened directly" is returned apart and never added to it.
import { AI_BLOG_ENGINES, ONWARD_CLICKS_COUNTED, VISITS_WINDOW_D } from "@/lib/config/constants";
import { readPublications } from "@/lib/measure/publications";
import { countedBy } from "@/lib/measure/published";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { windowStartDay } from "./model";
import { readCells } from "./store";

/** Every source was counted from this day (§7), so no figure reaches back past it, for any customer. */
export const VISITS_COUNTED_FROM = "2026-11-22";
/** The weekly rows read: the line's five earlier points, each over the four weeks before it, this week, and a day for a zone behind UTC. */
const WEEKS_READ_D = 71;

const AI = new Set<string>(AI_BLOG_ENGINES);

/** One address's counts over the window: its visits `n` and their sources, and apart from them its direct opens and its
 *  clicks through, capped at its own views; `null` while clicks are off. */
export interface PageVisits {
  n: number;
  google: number;
  ai: number;
  other: number;
  direct: number;
  clicks: number | null;
}

export interface Visits {
  /** Google, AI apps and other sites over the window. */
  n: number;
  bySource: { google: number; ai: number; other: number };
  /** Each page's counts, by address (`countedBy`), which `resultsOf` turns into the listed page's id; a page with no row is absent. */
  pages: Readonly<Record<string, PageVisits>>;
  /** Opened directly: never in `n`. */
  direct: number;
  /** Clicks through to the business, each page capped at its own views, direct included; `null` while clicks are off. */
  clicks: number | null;
  /** The pages an AI app fetched to answer someone in the window, keyed as `pages` is. */
  aiRead: readonly string[];
  /** The first day counted, where the window is shorter than 28 days; `null` once it is whole. */
  since: string | null;
  /** Each closed week with a row, oldest first: its visits and the addresses an AI app fetched; a week with no row is absent, never 0. */
  byWeek: readonly { week: string; visits: number; aiRead: readonly string[] }[];
  /** Times Google showed each page, by address, and its clicks, in the 28 days before a pass, by the closed week that pass stored
   *  them on; once an address and week, and one not read is absent. */
  googleByWeek: readonly { week: string; page: string; shown: number; clicks: number }[];
}

type StoredWeek = { publication_id: string; week_start: string; counts: Record<string, number>; impressions: number | null; clicks: number | null };

interface ReadRow {
  publication_id: string;
  engine: string;
  kind: string;
  hits: number;
}

const isVisit = (engine: string): boolean => engine === "google" || engine === "other" || AI.has(engine);

/** The window's counts from the daily rows and the weekly rows; `start` is the first day this site could be counted, and
 *  `addresses` what each publication is counted by, so a page and its older versions are one. */
export function visitsOf(a: { reads: readonly ReadRow[]; weeks: readonly StoredWeek[]; addresses: ReadonlyMap<string, string>; now: Date; start: string }): Visits {
  const pageOf = (row: { publication_id: string }): string => a.addresses.get(row.publication_id) ?? row.publication_id;
  const pages: Record<string, PageVisits> = {};
  const views = new Map<string, number>();
  const clicks = new Map<string, number>();
  const aiRead = new Set<string>();
  for (const row of a.reads) {
    const page = pageOf(row);
    if (row.kind === "answer_fetch") aiRead.add(page);
    if (row.kind === "outbound") clicks.set(page, (clicks.get(page) ?? 0) + row.hits);
    if (row.kind !== "referral") continue;
    views.set(page, (views.get(page) ?? 0) + row.hits);
    const own = (pages[page] ??= { n: 0, google: 0, ai: 0, other: 0, direct: 0, clicks: ONWARD_CLICKS_COUNTED ? 0 : null });
    if (isVisit(row.engine)) own.n += row.hits;
    if (row.engine === "none") own.direct += row.hits;
    else if (row.engine === "google" || row.engine === "other") own[row.engine] += row.hits;
    else if (AI.has(row.engine)) own.ai += row.hits;
  }
  // A page no view was counted on has no row, and its cap is 0.
  if (ONWARD_CLICKS_COUNTED) for (const [page, own] of Object.entries(pages)) own.clicks = Math.min(clicks.get(page) ?? 0, views.get(page) ?? 0);
  const sum = (figure: keyof PageVisits): number => Object.values(pages).reduce((total, own) => total + (own[figure] ?? 0), 0);
  const byWeek = new Map<string, { week: string; visits: number; aiRead: Set<string> }>();
  // A week counted before every source was is a different measure: a gap, as a week no pass saw is.
  for (const row of [...a.weeks].filter((w) => w.week_start >= VISITS_COUNTED_FROM).sort((x, y) => x.week_start.localeCompare(y.week_start))) {
    const week = byWeek.get(row.week_start) ?? { week: row.week_start, visits: 0, aiRead: new Set<string>() };
    for (const [key, n] of Object.entries(row.counts)) {
      if (key.startsWith("referral:") && isVisit(key.slice(9))) week.visits += n;
      if (key.startsWith("answer_fetch:") && n > 0) week.aiRead.add(pageOf(row));
    }
    byWeek.set(row.week_start, week);
  }
  // Two rows standing at one address in a week hold Google's one reading of it, so it is counted once.
  const google = new Map(a.weeks.flatMap((row) => (row.impressions === null ? [] : [[`${row.week_start} ${pageOf(row)}`, { week: row.week_start, page: pageOf(row), shown: row.impressions, clicks: row.clicks ?? 0 }] as const])));
  return {
    n: sum("n"),
    bySource: { google: sum("google"), ai: sum("ai"), other: sum("other") },
    pages,
    direct: sum("direct"),
    clicks: ONWARD_CLICKS_COUNTED ? sum("clicks") : null,
    aiRead: [...aiRead],
    since: a.start > windowStartDay(a.now, VISITS_WINDOW_D) ? a.start : null,
    byWeek: [...byWeek.values()].map((week) => ({ ...week, aiRead: [...week.aiRead] })),
    googleByWeek: [...google.values()],
  };
}

/** The site's visits, or one page's where `publicationId` is set, over every version at its address, counted from the first go-live of
 *  any of them. `null` where the rows could not be read, never zeros. */
export async function readVisits(a: { siteId: string; now: Date; publicationId?: string }): Promise<Visits | null> {
  const db = dbAdmin();
  const published = await readPublications(a.siteId);
  if (published.error !== null || published.data === null) return null;
  const addresses = new Map(published.data.map((row) => [row.id, countedBy({ id: row.id, url: row.live_url })]));
  const own = published.data.filter((row) => a.publicationId === undefined || addresses.get(row.id) === addresses.get(a.publicationId));
  const ids = own.map((row) => row.id);
  const live = own.map((row) => new Date(row.published_at).toISOString().slice(0, 10)).sort()[0] ?? VISITS_COUNTED_FROM;
  const start = live > VISITS_COUNTED_FROM ? live : VISITS_COUNTED_FROM;
  const window = windowStartDay(a.now, VISITS_WINDOW_D);
  // Rows before the counting start were stored under older rules, so the window never reaches past it.
  const from = start > window ? start : window;
  const stored = () => db.from("publication_weeks").select("publication_id, week_start, counts, impressions:reading->impressions, clicks:reading->clicks").eq("site_id", a.siteId).gte("week_start", windowStartDay(a.now, WEEKS_READ_D)).order("publication_id").order("week_start");
  const [reads, weeks] = await Promise.all([
    // The site's cells are the screen's one read of them; one page's visits read that page's alone.
    a.publicationId === undefined
      ? readCells(a.siteId)
      : everyRow(() => db.from("publication_reads").select("publication_id, day, engine, kind, hits").eq("site_id", a.siteId).in("publication_id", ids).order("publication_id").order("day").order("engine").order("kind")),
    everyRow(() => (a.publicationId === undefined ? stored() : stored().in("publication_id", ids))),
  ]);
  if (reads.error !== null || weeks.error !== null) return null;
  return visitsOf({ reads: (reads.data ?? []).filter((row) => row.day >= from), weeks: (weeks.data ?? []) as StoredWeek[], addresses, now: a.now, start });
}

/** Whether the site's first headline visit, and its first click through, ever counted fell on a day in `[from, to)`:
 *  the day rows hold 28 days and the week rows 57 weeks, so the earliest of both is the first. `null` where unread. */
export async function firstsIn(a: { siteId: string; from: string; to: string }): Promise<{ visit: boolean; click: boolean } | null> {
  const db = dbAdmin();
  const [reads, weeks] = await Promise.all([
    everyRow(() => db.from("publication_reads").select("publication_id, day, engine, kind, hits").eq("site_id", a.siteId).gte("day", VISITS_COUNTED_FROM).lt("day", a.to).order("publication_id").order("day").order("engine").order("kind")),
    everyRow(() => db.from("publication_weeks").select("publication_id, week_start, counts").eq("site_id", a.siteId).gte("week_start", VISITS_COUNTED_FROM).lt("week_start", a.to).order("publication_id").order("week_start")),
  ]);
  if (reads.error !== null || weeks.error !== null) return null;
  const counts = (kind: string, engine: string): boolean => (kind === "referral" ? isVisit(engine) : kind === "outbound");
  const firstIn = (kind: string): boolean => {
    const days = [
      ...(reads.data ?? []).filter((row) => row.kind === kind && row.hits > 0 && counts(kind, row.engine)).map((row) => row.day),
      ...(weeks.data ?? []).filter((row) => Object.entries(row.counts).some(([key, n]) => n > 0 && key.startsWith(`${kind}:`) && counts(kind, key.slice(kind.length + 1)))).map((row) => row.week_start),
    ].sort();
    return days[0] !== undefined && days[0] >= a.from;
  };
  return { visit: firstIn("referral"), click: ONWARD_CLICKS_COUNTED && firstIn("outbound") };
}
