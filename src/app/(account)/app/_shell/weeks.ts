// SPEC §4 — the shell's week line: the site's week of service, once a weekly check has measured the
// site, or the date its first check is due.

export type WeekCount =
  /** `week` is `serviceWeek`, the number every screen and the Monday mail state. */
  | { kind: "counted"; week: number; lastMeasuredOn: Date }
  | { kind: "none"; firstDueOn: Date }
  /** The weeks could not be read, so nothing is said of them. */
  | { kind: "unread" };

/** `lastWeek` is the latest measured Monday, `null` where there is none and `undefined` where unread. `week` and
 *  `firstDueOn` are the caller's, so no surface states a second number or date. */
export function weeksMeasured(a: { lastWeek: string | null | undefined; week: number; firstDueOn: Date }): WeekCount {
  if (a.lastWeek === undefined) return { kind: "unread" };
  if (a.lastWeek === null) return { kind: "none", firstDueOn: a.firstDueOn };
  return { kind: "counted", week: a.week, lastMeasuredOn: new Date(`${a.lastWeek}T00:00:00.000Z`) };
}
