// SPEC §4 — the shell's week line: the site's week of service, once a weekly check has measured the
// site, or the date its first check is due.

/** One site-local week of weekly measurement. A partially measured week is `measured`: it produced something. */
export interface MeasuredWeek {
  /** The domain the week was measured for; one the customer has since changed away from is not this domain's week. */
  domain: string;
  /** The week's own start (site-local Monday, `WEEK_START`). */
  weekStart: Date;
  measured: boolean;
}

export type WeekCount =
  /** `week` is `serviceWeek`, the number every screen and the Monday mail state. */
  | { kind: "counted"; week: number; lastMeasuredOn: Date }
  | { kind: "none"; firstDueOn: Date };

/** `week` and `firstDueOn` are the caller's, so no surface states a second number or date. */
export function weeksMeasured(input: {
  domain: string;
  weeks: readonly MeasuredWeek[];
  week: number;
  firstDueOn: Date;
}): WeekCount {
  const measured = input.weeks.filter((week) => week.domain === input.domain && week.measured).map((week) => week.weekStart.getTime());
  if (measured.length === 0) return { kind: "none", firstDueOn: input.firstDueOn };
  return { kind: "counted", week: input.week, lastMeasuredOn: new Date(Math.max(...measured)) };
}
