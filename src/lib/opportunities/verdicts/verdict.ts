// BUILD §9 — a page's label, read from its own stored reading alone: working at place 20 or better
// this week, or at a best under the window old where this week holds no place, or linked by AI; climbing
// where this week's place is `CLIMB_PLACES` better than its first; not moving once its best place is a
// window old with no AI link; too early otherwise. Times shown are no place: Google shows a page once at place 73 too.
import { CLIMB_PLACES, TOO_EARLY_WEEKS, TRACKED_DEPTH } from "@/lib/config/constants";
import type { PageReading } from "@/lib/measure/page-reading";
import { WEEK_MS } from "@/lib/scan/weekly/week";
import type { Label, Verdict } from "./types";

/** Climbing is working by gain; the four labels store as three verdicts. */
export const VERDICT_OF: Readonly<Record<Label, Verdict>> = Object.freeze({
  working: "working",
  climbing: "working",
  too_early: "too_early",
  not_moving: "not_working",
});

/** Pure. Weeks are rounded, so a pass that runs minutes later on a Monday
 *  does not move a page across the window. */
export function verdict(reading: PageReading, now: Date): Label {
  const { best, first, place } = reading;
  if ((place !== null && place.value <= TRACKED_DEPTH) || (reading.linkedBy ?? []).length > 0) return "working";
  // A page Google has not read has never held a place, so it is never not moving, however old.
  if (best === null) return "too_early";
  const weeksSinceBest = Math.round((now.getTime() - Date.parse(best.at)) / WEEK_MS);
  if (weeksSinceBest >= TOO_EARLY_WEEKS) return "not_moving";
  if (place === null && best.place <= TRACKED_DEPTH) return "working";
  // The best place stands in only for a week that holds none, so a page that fell back is not climbing.
  return first !== null && first.place - (place?.value ?? best.place) >= CLIMB_PLACES ? "climbing" : "too_early";
}
