// SPEC §4 — each live page in Google: its own search, where it sits this
// week, how it got there and its label, read from stored rows.
// Pure. A page no reading reached is not measured, never a place of 0.
import { googleStateOf, type GoogleState } from "@/lib/measure/ladder";
import { normalised, type PageReading } from "@/lib/measure/page-reading";
import { verdict } from "@/lib/opportunities/verdicts/verdict";
import type { Label } from "@/lib/opportunities/verdicts/types";
import type { PublishedPage } from "@/lib/measure/published";
import { dayNumber, weekdayShort } from "../calendar/dates";
import type { WeekModel } from "../calendar/month";
import type { GoogleConsole } from "@/lib/measure/results";
import { WEEK_MS } from "@/lib/scan/weekly/week";
import { spare } from "../_session/demo";

export interface GooglePageRow {
  id: string;
  /** Weeks at its best place, two or more and not moved up since its first; `null` otherwise. */
  heldWeeks: number | null;
  label: Label | null;
  place: number | null;
  reading: PageReading | null;
  /** Added, shown, on Google and checked: the one rule every count here is taken from. */
  state: GoogleState;
  /** Live since the newest pass, so the next one reads it. */
  isNew: boolean;
  /** Only Search Console reads a page on Google, so one without it past its first check is promised no date. */
  undated: boolean;
}

export interface GooglePages {
  rows: readonly GooglePageRow[];
}

function heldWeeksOf({ reading }: PublishedPage, now: Date): number | null {
  if (reading == null || reading.place === null || reading.best === null) return null;
  if (reading.first !== null && reading.first.place > reading.place.value) return null;
  const weeks = Math.round((now.getTime() - Date.parse(reading.best.at)) / WEEK_MS);
  return weeks >= 2 ? weeks : null;
}

export function googlePagesOf(all: readonly PublishedPage[], now: Date, serpRead: ReadonlySet<string>, gsc: GoogleConsole | null, isNew: (publishedAt: Date) => boolean): GooglePages {
  const pages = all.filter((page) => page.publishedAt <= now);
  const rows = pages.map((page): GooglePageRow => {
    const reading = page.reading ?? null;
    return {
      id: page.id,
      heldWeeks: heldWeeksOf(page, now),
      label: reading === null ? null : verdict(reading, now),
      place: reading?.place?.value ?? null,
      reading,
      state: googleStateOf(reading, serpRead.has(page.id)),
      isNew: isNew(page.publishedAt),
      undated: gsc?.sitemapAt == null && !isNew(page.publishedAt),
    };
  });
  return { rows };
}

/** A page on a day of Plan's week, by the search it targets. `day` is the day as the cell names it ("Tue 20"). */
export interface Planned {
  day: string;
  today: boolean;
}

/** Plan's pages still to go live this week, by the search each targets. */
export function plannedOf(week: Pick<WeekModel, "cells" | "today">): ReadonlyMap<string, Planned> {
  const out = new Map<string, Planned>();
  for (const cell of week.cells) {
    const page = cell.page;
    if (page === null || page.stage === "live" || cell.day < week.today) continue;
    const key = normalised(page.why.search);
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
