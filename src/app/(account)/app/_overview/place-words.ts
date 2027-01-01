// SPEC §4 *Overview's four tiles* — a page's state on Google, said one way on every screen that states it.
import { copy } from "@/lib/presentation/copy";
import { googleRead, uncrawled, type PlaceSource } from "@/lib/measure/page-reading";
import { formatCount, formatShortDay } from "../_shell/format";
import type { GooglePageRow } from "./google-pages";

/** `prev` is the place before on the same search: `null` where it held none, `undefined` where nothing compares. */
function placeWords(place: number, prev: number | null | undefined, weeks: number): string {
  const n = formatCount(place);
  if (prev === undefined) return copy("calendar.card.place.now", { n });
  if (prev === null) return copy("overview.place.new", { n });
  if (prev > place) return copy("overview.place.up", { n, k: formatCount(prev - place) });
  if (prev < place) return copy("overview.place.down", { n, k: formatCount(place - prev) });
  // Equal to the reading before, so it has held at least two weeks.
  return copy("overview.place.same", { n, k: formatCount(Math.max(weeks, 2)) });
}

/** The place before, where it compares. The keyword database's rows are kept a month, so only a changed place there is a second reading. */
const before = (source: PlaceSource | undefined, place: number, prev: number | null | undefined): number | null | undefined =>
  source === "labs" && (prev == null || prev === place) ? undefined : prev;

/** A live page's one line on Google: shown, added, visited or not visited, or when it is checked. `next` is the next check's day. */
export function googleWords(row: Pick<GooglePageRow, "reading" | "state" | "line" | "undated">, next: string, timeZone: string): string {
  const { reading, state, line } = row;
  if (!state.checked) return row.undated ? copy("overview.google.line.unread") : copy("overview.google.line.unchecked", { date: next });
  if (state.shown === true && reading !== null) {
    const { place } = reading;
    if (place?.source === "gsc") return copy("overview.place.gsc", { n: formatCount(place.value) });
    if (place !== null) return placeWords(place.value, before(place.source, place.value, reading.prev), line.kind === "flat" ? line.weeks : 2);
    const impressions = googleRead(reading.google)?.impressions ?? 0;
    if (impressions > 0) return impressions === 1 ? copy("overview.tile.google.shown.one") : copy("overview.tile.google.shown", { n: formatCount(impressions) });
    const other = reading.variants[0];
    if (other !== undefined) return copy("overview.place.other", { place: placeWords(other.place, before(other.source, other.place, other.prev), other.weeks ?? 2), search: other.query });
  }
  if (state.added === true) return copy("overview.google.line.added");
  const found = reading?.reached.found;
  if (found !== undefined) return copy(state.added === false ? "overview.pages.crawled" : "overview.google.line.visited", { date: formatShortDay(new Date(found), timeZone) });
  return copy(uncrawled(reading?.google) ? "overview.google.line.unvisited" : "overview.place.none");
}
