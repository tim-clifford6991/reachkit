// The launch offer's words for the offer line and the phone bar, composed on the server; the leaf picks the arm.
import { DAYS_SLOT, LAUNCH_SLOTS } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";

/** The last-week strings keep `{days}` for the reader's own count. */
export type LaunchWords = { before: string; lastWeek: string; last: string };

/** The offer line: `before` is split so its list-price sentence can hide below `sm`. */
export function lineWords(): LaunchWords & { beforeTail: string } {
  const [head = "", ...tail] = copy("offer.launch.line", LAUNCH_SLOTS).split(/(?<=\.) /);
  return {
    before: head,
    beforeTail: tail.join(" "),
    lastWeek: copy("offer.launch.days", { ...LAUNCH_SLOTS, days: DAYS_SLOT }),
    last: copy("offer.launch.last", LAUNCH_SLOTS),
  };
}

/** The phone bar's line in each arm before the end. */
export function barWords(): LaunchWords {
  return {
    before: copy("offer.bar.before", LAUNCH_SLOTS),
    lastWeek: copy("offer.bar.days", { days: DAYS_SLOT }),
    last: copy("offer.bar.last"),
  };
}
