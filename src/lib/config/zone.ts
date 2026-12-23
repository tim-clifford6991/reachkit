// A calendar day in a named zone. In config because the clock reads it, and config imports no feature.
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

/** `instant` as a date in `zone`. Throws on a zone we cannot read rather
 *  than silently falling back to UTC — a site whose zone we cannot read is
 *  not a site we may measure on the wrong day. */
export function inZone(instant: Date | number, zone: string): TZDate {
  const local = new TZDate(+instant, zone);
  if (Number.isNaN(local.getTime())) {
    throw new Error(`src/lib/config/zone.ts: could not read time zone "${zone}".`);
  }
  return local;
}

/** The calendar day `at` falls on in `zone`, `YYYY-MM-DD`. */
export function localDay(at: Date | number, zone: string): string {
  return format(inZone(at, zone), "yyyy-MM-dd");
}
