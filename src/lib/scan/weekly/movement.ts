// The site-local Mondays a weekly window is made of: one spelling, so every reader of stored weeks means the same dates.
import { OVERVIEW_TRAILING_WEEKS } from "@/lib/config/constants";
import { addDays, weekStartFor } from "./week";

/** The Monday seven days before this one, as a calendar date. */
export function previousWeekStart(weekStart: string): string {
  return addDays(weekStart, -7);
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
