// BUILD §12 · §2.3 — the one numeral formatter both mail bodies share, so the HTML and the text body cannot write a number two ways.
// It never calls `renderMeasured()`: its unmeasured em dash suits a screen, but BUILD §12 omits the section in a mail, and `omit.ts` already has.
import type { Measured } from "@/lib/measure/measured";
import { LOCALE, formatCount, formatShortDay, formatTime } from "@/lib/presentation/format";
import type { StatFormat } from "./types";

/** §4.1's search-volume unit ("{vol}/mo"): a dimension like a currency symbol, not a sentence. */
const PER_MONTH_SUFFIX = "/mo";

function plain(value: number, format: StatFormat): string {
  switch (format) {
    case "integer":
      return formatCount(value);
    case "perMonth":
      return `${formatCount(value)}${PER_MONTH_SUFFIX}`;
  }
}

/** Formats a value `omit.ts` kept. A measured zero takes the measured path and prints. */
export function formatStat(value: Measured<number>, format: StatFormat): string {
  if (value.kind === "unmeasured") {
    // Unreachable: `omittedIndexes()` drops the block first, and any fallback would be a placeholder.
    throw new Error(
      "formatStat: an unmeasured value reached the formatter — BUILD §12 omits its section instead."
    );
  }
  return plain(value.value, format);
}

/** A stored `YYYY-MM-DD` as the owner's mails write it: `21 December`. */
export const formatMailLongDay = (date: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${date}T00:00:00Z`));

/** A planned `YYYY-MM-DD` as `Tue, Oct 20`; a date carries no zone, so it is read in UTC. */
export function formatMailDay(date: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(
    new Date(`${date}T00:00:00Z`)
  );
}

/** A stored `YYYY-MM-DD` as its weekday: `Tue`. */
export function formatMailWeekday(date: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", weekday: "short" }).format(new Date(`${date}T00:00:00Z`));
}

/** A stored `YYYY-MM-DD` as the stop page writes it: `Tue 20 Oct`. */
export const formatMailDayMonth = (date: string): string => formatShortDay(new Date(`${date}T00:00:00Z`), "UTC");

/** A stored `HH:mm` publish time as the app's clock writes it: `4:00 PM`. */
export function formatMailClock(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return formatTime(new Date(Date.UTC(2026, 0, 1, h, m)), "UTC");
}
