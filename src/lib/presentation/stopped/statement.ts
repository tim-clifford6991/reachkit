// BUILD §6.5, §11 — the one statement that ReachKit did not do the work,
// and the one statement of when the next page publishes.
//
// Every line here is a registry key. This module writes no sentence, reads
// no clock, takes no session, reader or persona argument, and names no
// internal cause: `WorkStop` has no field one could travel in (see
// `stop.ts`).
import { copy } from "../copy/index.ts";
import { HELD_COPY_KEY, type PageHold } from "./holds.ts";
import type { WorkStop } from "./stop.ts";

/** REQ-092 c1, c2, c4 and c8. The one statement that ReachKit did not do
 *  the work. Every surface that says so says it through this function, and
 *  all three fields are always returned — none is conditional, none is
 *  `undefined`. `formatDate` is the caller's zone-aware formatter: a date
 *  with no zone beside it is a guess, and this module holds no zone. */
export function stoppedWorkStatement(
  stop: WorkStop,
  o: { formatDate: (on: Date) => string }
): { line: string; needsLine: string; resumesLine: string } {
  return {
    // "ReachKit stopped its own work" — never "there was nothing worth
    // publishing", which is REQ-043 c3's reserved sentence.
    line: copy("stopped.work.line"),
    needsLine:
      stop.needs.kind === "action"
        ? copy(stop.needs.key)
        : copy("stopped.work.needs-nothing"),
    resumesLine:
      "on" in stop.resumes
        ? copy("stopped.work.resumes-on", { date: o.formatDate(stop.resumes.on) })
        : copy("stopped.work.no-time-promised"),
  };
}

/** What holds publishing back, or what happens next where nothing does: the next page with its moment, a page still being
 *  written or ready without one, the next planned topic, or the Monday check, which always has a date. */
export type NextPublish =
  | { tag: "held"; by: PageHold }
  | { tag: "scheduled"; at: string }
  | { tag: "writing" | "ready" | "topic"; on: string }
  | { tag: "monday-check"; on: string };

/** REQ-092 c7: the one statement of when the next page publishes. A hold is stated alone, never beside an event. */
export function nextPublishStatement(next: NextPublish): string {
  if (next.tag === "held") return copy(HELD_COPY_KEY[next.by]);
  const { tag, ...vars } = next;
  return copy(`next-publish.${tag}`, vars);
}
