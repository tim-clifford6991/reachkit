// SPEC §4 — each live page in Google: its own search, where it sits this
// week, how it got there and its label, read from stored rows.
// Pure. A page no reading reached is not measured, never a place of 0.
import { googleStateOf, type GoogleState } from "@/lib/measure/ladder";
import type { PageReading } from "@/lib/measure/page-reading";
import { verdict } from "@/lib/opportunities/verdicts/verdict";
import type { Label } from "@/lib/opportunities/verdicts/types";
import type { PublishedPage } from "@/lib/measure/published";
import { dayNumber, weekdayShort } from "../calendar/dates";
import type { WeekModel } from "../calendar/month";
import { searchKey, type Planned } from "./search-model";
import { googleCountsOf, type GoogleConsole, type GoogleCounts } from "@/lib/measure/results";
import { WEEK_MS } from "@/lib/scan/weekly/week";
import { spare } from "../_session/demo";

/** The one line under a page's search, as facts; the screen speaks them. */
export type PlaceLine =
  | { kind: "up"; place: number; search: string; gain: number; since: string }
  | { kind: "flat"; place: number; search: string; weeks: number }
  | { kind: "now"; place: number; search: string }
  | { kind: "found"; at: string }
  | { kind: "unseen" }
  | { kind: "unread" };

export interface GooglePageRow {
  id: string;
  title: string;
  titleLabel?: string;
  href: string | null;
  /** The search its place is read on; `null` where no place was read. */
  search: string | null;
  line: PlaceLine;
  label: Label | null;
  place: number | null;
  reading: PageReading | null;
  /** Added, shown, on Google and checked: the one rule every count here is taken from. */
  state: GoogleState;
  /** Live since the newest pass, so the next one reads it. */
  isNew: boolean;
  /** Search Console reads every page weekly; without it an older page is read only in its turn, so no date is promised. */
  takesTurns: boolean;
}

export interface GooglePages extends GoogleCounts {
  rows: readonly GooglePageRow[];
}

function lineOf(page: PublishedPage, now: Date): PlaceLine {
  const reading = page.reading;
  if (reading == null) return { kind: "unread" };
  const { place, first, best } = reading;
  if (place === null) return reading.reached.found === undefined ? { kind: "unseen" } : { kind: "found", at: reading.reached.found };
  if (first !== null && first.place > place.value) {
    return { kind: "up", place: place.value, search: place.query, gain: first.place - place.value, since: first.at };
  }
  const weeks = best === null ? 0 : Math.round((now.getTime() - Date.parse(best.at)) / WEEK_MS);
  return weeks >= 2 ? { kind: "flat", place: place.value, search: place.query, weeks } : { kind: "now", place: place.value, search: place.query };
}

export function googlePagesOf(all: readonly PublishedPage[], now: Date, serpRead: ReadonlySet<string>, gsc: GoogleConsole | null, start: string | null, isNew: (publishedAt: Date) => boolean): GooglePages {
  const pages = all.filter((page) => page.publishedAt <= now);
  const rows = pages.map((page): GooglePageRow => {
    const reading = page.reading ?? null;
    return {
      id: page.id,
      title: page.title,
      ...(page.titleLabel === undefined ? {} : { titleLabel: page.titleLabel }),
      href: page.draftId === undefined ? null : `/app/draft/${page.draftId}`,
      search: reading?.place?.query ?? null,
      line: lineOf(page, now),
      label: reading === null ? null : verdict(reading, now),
      place: reading?.place?.value ?? null,
      reading,
      state: googleStateOf(reading, serpRead.has(page.id)),
      isNew: isNew(page.publishedAt),
      takesTurns: gsc?.sitemapAt == null && !isNew(page.publishedAt),
    };
  });
  return { rows, ...googleCountsOf(pages, serpRead, gsc, start) };
}

/** Plan's pages still to go live this week, by the search each targets. */
export function plannedOf(week: Pick<WeekModel, "cells" | "today">): ReadonlyMap<string, Planned> {
  const out = new Map<string, Planned>();
  for (const cell of week.cells) {
    const page = cell.page;
    if (page === null || page.stage === "live" || cell.day < week.today) continue;
    const key = searchKey(page.why.search);
    if (!out.has(key)) out.set(key, { day: `${weekdayShort(cell.day)} ${dayNumber(cell.day)}`, today: cell.day === week.today });
  }
  return out;
}

/** Plan's week, by search, as Overview reaches it: at the call, so this graph
 *  holds no vendor client. Empty where it cannot be read. */
export async function readPlanned(): Promise<ReadonlyMap<string, Planned>> {
  try {
    const { planToday, readWeek } = await import("../calendar/provider");
    return plannedOf(await readWeek(await planToday()));
  } catch (error) {
    return spare(new Map<string, Planned>())(error);
  }
}
