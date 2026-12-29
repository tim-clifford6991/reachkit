// BUILD §4.4 — the shell reads the registry, and renders nothing the owner
// has not written.
//
// `copy()` throws on a key whose string is empty, by design. That is the right behaviour for a
// caller which can only have reached an unwritten key by mistake. The shell is not that caller: it
// renders on every app screen, in states whose sentences the owner has not supplied yet
// (`next-publish.*`, the domain block), and a screen that throws is worse in every way than a
// screen that omits a line nobody has written.
//
// So this is the shell's one reader: the sentence when there is one, and
// `null` — a state the caller must handle, not a fallback string — when the
// owner still owes it: an empty value is the one way a key is unwritten,
// the same test `copy()` throws on.
//
// It invents nothing and hides nothing: `tests/app/shell/frame.test.tsx`
// reports which of the shell's keys are owed today, so filling one is a
// visible change and forgetting one is not silence.
import { COPY, copy, type CopyKey } from "@/lib/presentation/copy";
import type { RemeasureStart } from "@/lib/scan/deep/remeasure";
import { nextDueAfter, siteZone } from "@/lib/scan/weekly/week";
import type { ReadAgain, ReadStands } from "@/lib/site-profile/read-again";
import { formatDateTime, formatShortDay } from "./format";

export function isUnwritten(key: CopyKey): boolean {
  return COPY[key] === "";
}

/** The written line for `key`, or `null` where the owner has not written it
 *  yet. Never a placeholder, never the key itself. */
export function writtenLine(
  key: CopyKey,
  vars?: Record<string, string | number>
): string | null {
  if (isUnwritten(key)) return null;
  return copy(key, vars);
}

const NO_ACCESS_KEY = {
  past_due: "next-publish.unpaid",
  ended: "setup.remeasure.refused.ended",
  unreadable: "settings.destination.check.could-not-ask",
} as const satisfies Record<Extract<RemeasureStart, { because: "no_access" }>["cause"], CopyKey>;

/** A no-access refusal that follows a stored change says the change was saved first. */
function savedLine(line: string): string {
  return writtenLine("setup.remeasure.saved", { line }) ?? line;
}

/** The day of Monday's next pass, in the site's own zone. */
function nextCheckDay(timeZone: string | null): string {
  const zone = siteZone(timeZone);
  return formatShortDay(nextDueAfter({ at: new Date(), zone }), zone);
}

/** What a refused measurement says, on every screen that starts one. Past the week's one change it names the day of Monday's pass, in the site's own zone. */
export function remeasureRefusal(refused: Exclude<RemeasureStart, { started: true }>, timeZone: string | null, after: "press" | "save" = "press", moved = false): string {
  if (refused.because === "no_access") {
    const line = writtenLine(NO_ACCESS_KEY[refused.cause]) ?? "";
    return after === "save" ? savedLine(line) : line;
  }
  if (refused.because === "running") return writtenLine(after === "save" ? "settings.market.saved.running" : "setup.remeasure.refused.running") ?? "";
  return writtenLine(moved ? "settings.market.saved.moved-monday" : "settings.market.saved.monday", { date: nextCheckDay(timeZone) }) ?? "";
}

/** What a refused re-read of the website says. */
export function readAgainRefusal(refused: Exclude<ReadAgain, { started: true }>, timeZone: string | null): string {
  if (refused.because === "no_access") return writtenLine(NO_ACCESS_KEY[refused.cause]) ?? "";
  return readAgainLine({ state: "read", nextAt: refused.nextAt }, timeZone) ?? "";
}

/** The line under the re-read's button: when it works again, or that today's read failed. */
export function readAgainLine(a: ReadStands, timeZone: string | null): string | null {
  if (a.state === "ready") return null;
  return writtenLine(a.state === "unread" ? "settings.business.read-again.failed" : "settings.business.read-again.next", { time: formatDateTime(a.nextAt, siteZone(timeZone)) });
}

/** What a started re-read says. */
export const readingAgain = (timeZone: string | null): string => writtenLine("settings.business.reading-again", { date: nextCheckDay(timeZone) }) ?? "";

/** What a stored change says of the check it starts. Where the waiting address moved with the website, the line to paste is new, and a check under way is followed by one for the new website. */
export function afterSave(start: RemeasureStart, timeZone: string | null, moved = false): string {
  if (moved && (start.started || start.because === "running")) return writtenLine("settings.market.saved.moved") ?? "";
  return start.started ? (writtenLine("settings.market.remeasuring") ?? "") : remeasureRefusal(start, timeZone, "save", moved);
}
