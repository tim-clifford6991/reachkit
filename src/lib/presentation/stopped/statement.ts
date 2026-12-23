// BUILD §6.5, §11 — the one statement that ReachKit did not do the work,
// and the one statement of when the next page publishes.
//
// ADR-011 (DECISIONS 2026-08-31): "ReachKit's own stop outranks every other
// cause that is also true." Point 5 of that decision is implemented
// literally below — `nextPublishStatement` **ignores** `otherwise` while a
// stop is present. Not "prefers": ignores. The other causes are not
// consulted, not appended, not shown as secondary text.
//
// **The early return reads like a missing `else if`, and is not one.** A
// customer whose publishing is paused *and* whose account ReachKit stopped
// is told about the stop only; the paused line appears when the stop
// clears. ADR-011 `## Consequences` says in as many words that this will be
// reported as a bug at least once. Read that file before "fixing" it: the
// cost of the fix is REQ-092's user story — the customer told to fix
// something that was never theirs, who fixes it and still gets no page.
//
// Every line here is a registry key. This module writes no sentence, reads
// no clock, takes no session, reader or persona argument, and names no
// internal cause: `WorkStop` has no field one could travel in (see
// `stop.ts`).
import { copy, type CopyKey } from "../copy/index.ts";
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

/** The causes REQ-040 c4 admits when ReachKit has not stopped. */
export type NextPublishCause = "unpaid" | "ended" | "address-waiting" | "paused";

/** What happens next where nothing holds publishing back: the next page with its moment, a page still being written or
 *  ready without one, the next planned topic, or the Monday check, which always has a date, so the line always names an event. */
export type NextPublishOtherwise =
  | { tag: NextPublishCause }
  | { tag: "scheduled"; at: string }
  | { tag: "writing" | "ready" | "topic"; on: string }
  | { tag: "monday-check"; on: string };

const OTHERWISE_KEY = {
  scheduled: "next-publish.scheduled",
  writing: "next-publish.writing",
  ready: "next-publish.ready",
  topic: "next-publish.topic",
  "monday-check": "next-publish.monday-check",
  "address-waiting": "next-publish.address-waiting",
  paused: "next-publish.paused",
  unpaid: "next-publish.unpaid",
  ended: "next-publish.ended",
} as const satisfies Record<NextPublishOtherwise["tag"], CopyKey>;

/** REQ-092 c7. Every statement of when the next page publishes — the
 *  navigation's, the footer autopilot card's next-publish time, a mail's
 *  statement of what publishes next — renders through this one function.
 *
 *  `stopped` is the fact of a stop, not the `WorkStop` itself. BP-054
 *  declared `stop: WorkStop | null`; the object cannot express ADR-061's
 *  unattributed empty ("an unattributed empty day is ReachKit's own stop"),
 *  which is a stop with no `WorkStop` behind it, and handing the object to
 *  a renderer that needs only the fact is how a field gets read. Cost of
 *  reversing: one parameter and its two call sites. */
export function nextPublishStatement(a: {
  stopped: boolean;
  /** Ignored entirely when `stopped` is true. That is the point, and it is
   *  asserted in `statement.test.ts`, not merely documented. */
  otherwise: NextPublishOtherwise;
}): { line: string; key: CopyKey } {
  // ADR-011 point 5 — "Not 'prefers'; ignores". `a.otherwise` is read
  // nowhere on this path. Do not add an `else if`, do not append a second
  // clause, do not pass `otherwise` as a slot.
  if (a.stopped) return { line: copy("next-publish.stopped"), key: "next-publish.stopped" };

  const { tag, ...vars } = a.otherwise;
  const key: CopyKey = OTHERWISE_KEY[tag];
  return { line: copy(key, vars), key };
}
