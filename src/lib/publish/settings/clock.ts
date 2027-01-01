// BUILD §9 — the publish hour in the customer's own zone, the two ambiguous days a year included:
// the one implementation of "when does the next page go out", read by `becomesPublishable` and the
// calendar. No path falls back to the server's zone: no zone throws, since the wrong zone is the
// wrong day.
import { TZDate, tzOffset } from "@date-fns/tz";
import { format } from "date-fns";
import { addDays, inZone, siteZone } from "@/lib/scan/weekly/week";
import type { PublishingSettings } from "../types";

const MS_PER_MINUTE = 60_000;
/** Local days the search may walk; a publish time occurs on every local day, so three is ample. */
const MAX_DAYS_FORWARD = 3;
/** How far either side of a spring-forward gap the search reaches; no IANA gap exceeds a couple of hours. */
const GAP_SEARCH_MS = 6 * 60 * MS_PER_MINUTE;

/** The instant the publish time occurs on the local calendar date `date`, `YYYY-MM-DD`. A time that occurs twice is
 *  whichever the zone library resolves (in Berlin the second); one a spring-forward skips is the first instant the clock has passed it, found by halving since the wall clock
 *  only moves forward near a gap. Throws on an unresolvable zone; there is no server-zone fallback. */
export function publishTimeOn(date: string, s: PublishingSettings): Date {
  const zone = siteZone(s.timezone);
  const [hh = NaN, mm = NaN] = s.publishTime.split(":").map(Number);
  if (!Number.isInteger(hh) || !Number.isInteger(mm)) {
    throw new Error(`publishTimeOn: publishTime "${s.publishTime}" is not HH:mm.`);
  }
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const at = new TZDate(year, month - 1, day, hh, mm, zone);
  if (at.getHours() === hh && at.getMinutes() === mm) return new Date(+at);

  const naive = Date.UTC(year, month - 1, day, hh, mm);
  const wallAt = (t: number): number => t + tzOffset(zone, new Date(t)) * MS_PER_MINUTE;
  let before = +at - GAP_SEARCH_MS;
  let after = +at + GAP_SEARCH_MS;
  while (after - before > MS_PER_MINUTE) {
    const mid = before + Math.floor((after - before) / 2 / MS_PER_MINUTE) * MS_PER_MINUTE;
    if (wallAt(mid) >= naive) after = mid;
    else before = mid;
  }
  return new Date(after);
}

/** The first publish time at or after `instant` in the customer's zone, else UTC, inclusive at the boundary. The days
 *  are walked as calendar dates, since the day the clocks go forward is 23 hours long. */
export function nextPublishTimeAtOrAfter(instant: Date, s: PublishingSettings): Date {
  if (!isResolvableZone(siteZone(s.timezone))) {
    throw new Error("nextPublishTimeAtOrAfter: the site's time zone is not resolvable.");
  }
  const today = localDateOf(instant, s);
  for (let day = 0; day <= MAX_DAYS_FORWARD; day++) {
    const candidate = publishTimeOn(addDays(today, day), s);
    if (candidate.getTime() >= instant.getTime()) return candidate;
  }

  // Unreachable for any zone the runtime carries; thrown rather than a wrong instant.
  throw new Error(
    `nextPublishTimeAtOrAfter: no publish time found within ${MAX_DAYS_FORWARD} days in zone "${siteZone(s.timezone)}".`
  );
}

/** The site-local date of the first publish time at or after `instant`. Asked with a window's end, it is the only date
 *  the row, calendar and mail may name, and the draft tick and `enterReview` both ask here. */
export function publishDateAtOrAfter(instant: Date, s: PublishingSettings): string {
  return format(inZone(nextPublishTimeAtOrAfter(instant, s), siteZone(s.timezone)), "yyyy-MM-dd");
}

/** The site-local date `instant` falls on. */
export const localDateOf = (instant: Date, s: PublishingSettings): string => format(inZone(instant.getTime(), siteZone(s.timezone)), "yyyy-MM-dd");

/** The first moment `date` is over both on the site's clock and in UTC, since a page may name its last day in either. */
export const dayOver = (date: string, timezone: string | null): Date => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Math.max(Date.UTC(year, month - 1, day + 1), +new TZDate(year, month - 1, day + 1, siteZone(timezone))));
};

/** Whether the row's date is today or later in the site's zone, so entering review leaves it. */
export const keepsDate = (at: Date, date: string | null, s: PublishingSettings): date is string => date !== null && date >= localDateOf(at, s);

/** The Stop window is a preview: it ends `hours` on, or sooner at the row's own publish time, or at once past it.
 *  At 0 h it ends at the page's publish time: its own date's, else the first one at or after `at`. */
export function reviewDeadline(at: Date, hours: number, date: string | null, s: PublishingSettings): Date {
  if (!keepsDate(at, date, s)) return hours === 0 ? nextPublishTimeAtOrAfter(at, s) : new Date(at.getTime() + hours * 60 * MS_PER_MINUTE);
  const full = hours === 0 ? Infinity : at.getTime() + hours * 60 * MS_PER_MINUTE;
  return new Date(Math.max(at.getTime(), Math.min(full, publishTimeOn(date, s).getTime())));
}

/** Does the runtime resolve this IANA zone? Its database is the only source, with no second list to go stale. */
export function isResolvableZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
