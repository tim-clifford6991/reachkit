// The launch offer's words for the offer line and the phone bar, composed on the server; the leaf picks the arm.
import { DAYS_SLOT, LAUNCH_SLOTS } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";

/** The count strings keep `{days}` for the reader's own count. */
export type LaunchWords = { before: string; count: string; last: string };

/** The offer line in each arm, whole at every width. */
export function lineWords(): LaunchWords {
  return {
    before: copy("offer.launch.line", LAUNCH_SLOTS),
    count: copy("offer.launch.days", { ...LAUNCH_SLOTS, days: DAYS_SLOT }),
    last: copy("offer.launch.last", LAUNCH_SLOTS),
  };
}

/** The phone bar's line in each arm before the end. */
export function barWords(): LaunchWords {
  return {
    before: copy("offer.bar.before", LAUNCH_SLOTS),
    count: copy("offer.bar.days", { ...LAUNCH_SLOTS, days: DAYS_SLOT }),
    last: copy("offer.bar.last", LAUNCH_SLOTS),
  };
}
