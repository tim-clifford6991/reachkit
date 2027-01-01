// How every screen and mail writes a date, a time and a count, in the customer's own zone.
/** The one locale, US-English; a page's own language is written by its renderer. */
export const LOCALE = "en-US";

/** The date a measurement was taken, in the site's zone. Numeric, so it is
 *  a value the mono rule (§2.3) covers and never a weekday word. */
export function formatDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(at);
}

/** A day as a head states it: the weekday and the date, in the site's zone. */
export function formatDay(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, weekday: "long", day: "numeric", month: "long" }).format(at);
}

/** A day in short, weekday first and month last: "Mon 16 Nov", as the boards write it. */
export function formatShortDay(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat(LOCALE, { timeZone, weekday: "short", day: "numeric", month: "short" }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}

/** A day in a column that names the date alone: "12 Nov". */
export const formatDayMonth = (at: Date, timeZone: string): string => formatShortDay(at, timeZone).split(" ").slice(1).join(" ");

/** A day with its year, as the boards write it: "Sat 7 Nov 2026". */
export function formatDayDate(at: Date, timeZone: string): string {
  return `${formatShortDay(at, timeZone)} ${new Intl.DateTimeFormat(LOCALE, { timeZone, year: "numeric" }).format(at)}`;
}

/** The date and time of the next scheduled publish, in the site's zone, with the zone itself named —
 * a time with no zone beside it is a time the customer has to guess about. */
export function formatDateTime(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

/** A clock time, in the site's zone; in a browser with none given, the reader's. */
export function formatTime(at: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
}

/** A count, grouped. */
export function formatCount(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}
