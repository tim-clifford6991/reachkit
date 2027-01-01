// What the app says of a check or a re-read that was asked for.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { RemeasureStart } from "@/lib/scan/deep/remeasure";
import { nextDueAfter, siteZone } from "@/lib/scan/weekly/week";
import type { ReadAgain, ReadStands } from "@/lib/site-profile/read-again";
import { formatDateTime, formatShortDay } from "@/lib/presentation/format";

const NO_ACCESS_KEY = {
  past_due: "next-publish.unpaid",
  ended: "setup.remeasure.refused.ended",
  unreadable: "settings.destination.check.could-not-ask",
} as const satisfies Record<Extract<RemeasureStart, { because: "no_access" }>["cause"], CopyKey>;

/** A no-access refusal that follows a stored change says the change was saved first. */
function savedLine(line: string): string {
  return copy("setup.remeasure.saved", { line });
}

/** The day of Monday's next pass, in the site's own zone. */
function nextCheckDay(timeZone: string | null): string {
  const zone = siteZone(timeZone);
  return formatShortDay(nextDueAfter({ at: new Date(), zone }), zone);
}

/** What a refused measurement says, on every screen that starts one. Past the week's one change it names the day of Monday's pass, in the site's own zone. */
export function remeasureRefusal(refused: Exclude<RemeasureStart, { started: true }>, timeZone: string | null, after: "press" | "save" = "press", moved = false): string {
  if (refused.because === "no_access") {
    const line = copy(NO_ACCESS_KEY[refused.cause]);
    return after === "save" ? savedLine(line) : line;
  }
  if (refused.because === "running") return copy(after === "save" ? "settings.market.saved.running" : "setup.remeasure.refused.running");
  return copy(moved ? "settings.market.saved.moved-monday" : "settings.market.saved.monday", { date: nextCheckDay(timeZone) });
}

const readAgainNext = (nextAt: Date, timeZone: string | null): string => copy("settings.business.read-again.next", { time: formatDateTime(nextAt, siteZone(timeZone)) });

/** What a refused re-read of the website says. */
export function readAgainRefusal(refused: Exclude<ReadAgain, { started: true }>, timeZone: string | null): string {
  if (refused.because === "no_access") return copy(NO_ACCESS_KEY[refused.cause]);
  return readAgainNext(refused.nextAt, timeZone);
}

/** The line under the re-read's button: when it works again, or that today's read failed. */
export function readAgainLine(a: ReadStands, timeZone: string | null): string | null {
  if (a.state === "ready") return null;
  return a.state === "unread" ? copy("settings.business.read-again.failed", { time: formatDateTime(a.nextAt, siteZone(timeZone)) }) : readAgainNext(a.nextAt, timeZone);
}

/** What a started re-read says. */
export const readingAgain = (timeZone: string | null): string => copy("settings.business.reading-again", { date: nextCheckDay(timeZone) });

/** What a stored change says of the check it starts. Where the waiting address moved with the website, the line to paste is new, and a check under way is followed by one for the new website. */
export function afterSave(start: RemeasureStart, timeZone: string | null, moved = false): string {
  if (moved && (start.started || start.because === "running")) return copy("settings.market.saved.moved");
  return start.started ? copy("settings.market.remeasuring") : remeasureRefusal(start, timeZone, "save", moved);
}
