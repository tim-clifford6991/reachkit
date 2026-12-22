// The site-local Mondays a weekly window is made of: one spelling, so every reader of stored weeks means the same dates.
import { OVERVIEW_TRAILING_WEEKS } from "@/lib/config/constants";
import { weekStartFor } from "./week";

const MS_PER_DAY = 86_400_000;

/** The Monday seven days before this one, as a calendar date. Computed at
 *  midday so a zone whose offset shifts by an hour cannot land the step on
 *  the day before or after. */
export function previousWeekStart(weekStart: string): string {
  const [y, m, d] = weekStart.split("-").map(Number);
  const midday = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12, 0, 0);
  return new Date(midday - 7 * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Overview's trailing window of Mondays, oldest first, in the site's zone: one spelling, so the chart, the AI tile and Settings mean the same weeks. */
export function windowWeeks(at: Date, timeZone: string): string[] {
  return weeksEndingAt(weekStartFor({ at, zone: timeZone }));
}

/** The same window, ending at a Monday already read in the site's zone. */
export function weeksEndingAt(week: string): string[] {
  const weeks: string[] = [week];
  while (weeks.length < OVERVIEW_TRAILING_WEEKS) weeks.unshift(previousWeekStart(weeks[0] as string));
  return weeks;
}
