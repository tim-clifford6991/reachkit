// The page in flight, as Publishing's timeline and Billing's first-week line state it: read off the shell, never a second drafts read.
import { formatShortDay, formatTime } from "@/lib/presentation/format";
import type { WaitingPage } from "../_shell/model";

/** Written moments in the site's zone; `null` where nothing is scheduled. */
export interface NextPage {
  written: string | null;
  live: string | null;
  /** The customer's first page: its own two times say how long it waits, not the stop window. */
  first?: true;
}

/** No page in flight: the timeline states no times. */
export const NO_NEXT_PAGE: NextPage = Object.freeze({ written: null, live: null });

/** A moment as the boards write it: "Sun 18 Oct · 4:00 PM". */
export function formatMoment(at: Date, timeZone: string): string {
  return `${formatShortDay(at, timeZone)} · ${formatTime(at, timeZone)}`;
}

/** The page waiting on the customer, else the next scheduled publish. It is
 *  usually written one stop window before it goes live; a first page says its own arrival. */
export function nextPageOf(
  shell: { review: WaitingPage | null; publishing: { next: Date | null }; timeZone: string },
  vetoHours: number
): NextPage {
  const liveAt = shell.review === null ? shell.publishing.next : shell.review.goesLiveAt;
  if (liveAt === null) return NO_NEXT_PAGE;
  return {
    written: formatMoment(shell.review?.arrived ?? new Date(liveAt.getTime() - vetoHours * 3_600_000), shell.timeZone),
    live: formatMoment(liveAt, shell.timeZone),
    ...(shell.review?.arrived === undefined ? {} : { first: true as const }),
  };
}
