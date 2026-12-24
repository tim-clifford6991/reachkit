// SPEC §7 *Hosted reads are counts* — each hosted page's closed UTC weeks, folded from the daily rows kept, held 13 months.
// A week is written once all seven of its days are past and still kept, and an existing week is never rewritten, so a
// step retry or a catch-up writes what the first pass wrote. A week no pass saw has no row: a gap, never a 0.
import { BLOG_WEEKS_KEPT_W, READS_KEPT_D } from "@/lib/config/constants";
import { googleRead, type PageReading } from "@/lib/measure/page-reading";
import { addDays, localDay, mondayOf, WEEK_MS } from "@/lib/scan/weekly/week";
import { dbAdmin, type TablesInsert } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";

/** The week's own Google reading, compact; only the pass in the week after it takes one. */
export interface WeekReading {
  indexed: boolean | null;
  impressions: number | null;
  clicks: number | null;
  place: { value: number; source: string } | null;
  linkedBy: string[] | null;
  /** Search Console's impressions by day over the pass's window; absent on a week stored before. */
  days?: Record<string, number>;
}

/** `publication_weeks`: `counts` is the week's daily cells summed, keyed `kind:engine`. */
export interface WeekRow {
  publication_id: string;
  site_id: string;
  week_start: string;
  counts: Record<string, number>;
  reading: WeekReading | null;
}

/** The closed weeks whose seven days are all still kept, newest first: four on a Monday, three on any other day. */
export function closedWeeks(now: Date): string[] {
  const today = localDay(now, "UTC"), oldest = addDays(today, -READS_KEPT_D), weeks: string[] = [];
  for (let start = addDays(mondayOf(today), -7); start >= oldest; start = addDays(start, -7)) weeks.push(start);
  return weeks;
}

/** The oldest week kept; a row starting before it is trimmed. */
export const weeksKeptFrom = (now: Date): string => addDays(mondayOf(localDay(now, "UTC")), -7 * BLOG_WEEKS_KEPT_W);

/** One hosted version's closed weeks while it stood; a live page's newest carries this pass's reading, one replaced or taken down has none. */
export function pageWeeks(a: {
  siteId: string;
  page: { id: string; published_at: string | null; unpublished_at?: string | null };
  reads: readonly { publication_id: string; day: string; engine: string; kind: string; hits: number }[];
  reading: PageReading | null;
  now: Date;
}): WeekRow[] {
  const google = googleRead(a.reading?.google);
  const reading: WeekReading | null = a.reading === null ? null : {
    indexed: a.reading.google?.indexed ?? null,
    impressions: google?.impressions ?? null,
    clicks: google?.clicks ?? null,
    place: a.reading.place === null ? null : { value: a.reading.place.value, source: a.reading.place.source },
    linkedBy: a.reading.linkedBy,
    ...(google?.days === undefined ? {} : { days: google.days }),
  };
  const live = Date.parse(a.page.published_at ?? "");
  const gone = a.page.unpublished_at == null ? Infinity : Date.parse(a.page.unpublished_at);
  const weeks = closedWeeks(a.now);
  return weeks
    .filter((start) => Date.parse(start) + WEEK_MS > live && Date.parse(start) < gone)
    .map((start) => {
      const counts: Record<string, number> = {};
      for (const row of a.reads) {
        if (row.publication_id !== a.page.id || row.day < start || row.day >= addDays(start, 7)) continue;
        counts[`${row.kind}:${row.engine}`] = (counts[`${row.kind}:${row.engine}`] ?? 0) + row.hits;
      }
      return { publication_id: a.page.id, site_id: a.siteId, week_start: start, counts, reading: start === weeks[0] ? reading : null };
    });
}

/** Each address's newest stored impressions, by slug: a refresh is a new publication at the same address. Empty where unread. */
export async function shownBySlug(siteId: string): Promise<Map<string, number>> {
  const { data } = await everyRow(() =>
    dbAdmin()
      .from("publication_weeks")
      .select("publication_id, week_start, impressions:reading->impressions, publications!inner(live_url)")
      .eq("site_id", siteId)
      .not("reading->impressions", "is", null)
      .order("week_start", { ascending: false })
      .order("publication_id")
  );
  const shown = new Map<string, number>();
  for (const { impressions, publications } of data ?? []) {
    const slug = publications?.live_url?.split("/").pop();
    if (slug && impressions !== null && !shown.has(slug)) shown.set(slug, impressions as number);
  }
  return shown;
}

/** Writes the weeks not yet on file, then trims the site's weeks past 57; never on a request. */
export async function keepWeeks(a: { siteId: string; rows: readonly WeekRow[]; now: Date }): Promise<void> {
  const db = dbAdmin();
  const added = a.rows.length > 0 ? await db.from("publication_weeks").upsert([...a.rows] as unknown as TablesInsert<"publication_weeks">[], { onConflict: "publication_id,week_start", ignoreDuplicates: true }) : { error: null };
  const trimmed = await db.from("publication_weeks").delete().eq("site_id", a.siteId).lt("week_start", weeksKeptFrom(a.now));
  for (const { error } of [added, trimmed]) if (error !== null) console.log(JSON.stringify({ event: "publication_weeks_unwritten", siteId: a.siteId, message: error.message }));
}
