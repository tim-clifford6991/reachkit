// Where a live page stands with Google, read from its stored weekly reading (`./page-reading.ts`) and nothing else.
// A part nothing read is `null`: "not checked" is never "not indexed".
import { googleRead, type PageReading } from "./page-reading";

/** Where a live page stands with Google: added (indexed), shown in a search, on Google (either),
 *  and checked (any part read). `null` is a part nothing read; one definition for every screen. */
export interface GoogleState {
  added: boolean | null;
  shown: boolean | null;
  on: boolean;
  checked: boolean;
}

/** `serpRead`: a stored pass read the page's own search's result page while the page was live. */
export function googleStateOf(reading: Pick<PageReading, "place" | "variants" | "google"> | null, serpRead: boolean): GoogleState {
  const read = googleRead(reading?.google);
  const seen = reading != null && (reading.place !== null || reading.variants.length > 0 || (read?.impressions ?? 0) > 0);
  const shown = seen ? true : read !== null || serpRead ? false : null;
  // A page Google shows in a search is one it has added, whether or not URL Inspection was read.
  const indexed = reading?.google?.indexed;
  const added = seen || indexed === true ? true : indexed === false ? false : null;
  const on = added === true || shown === true;
  return { added, shown, on, checked: on || added !== null || read !== null || serpRead };
}

/** The first reading date the page was on Google; a page shown before the date was kept counts from then. */
export function onGoogleSince(reading: Pick<PageReading, "reached"> | null | undefined): string | null {
  const dates = [reading?.reached.onGoogle, reading?.reached.showing].filter((at): at is string => at !== undefined);
  return dates.length === 0 ? null : dates.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b));
}
