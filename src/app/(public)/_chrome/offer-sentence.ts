// The launch offer's words for the offer line and the phone bar, composed on the server; the leaf picks the arm.
import { DAYS_SLOT, offerSlots } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { copy } from "@/lib/presentation/copy";

/** The count strings keep `{days}` for the reader's own count. */
export type LaunchWords = { before: string; count: string; last: string };

/** The offer line in each arm, whole at every width. */
export function lineWords(): LaunchWords {
  const slots = offerSlots(now());
  return {
    before: copy("offer.launch.line", slots),
    count: copy("offer.launch.days", { ...slots, days: DAYS_SLOT }),
    last: copy("offer.launch.last", slots),
  };
}

/** The phone bar's line in each arm before the end. */
export function barWords(): LaunchWords {
  const slots = offerSlots(now());
  return {
    before: copy("offer.bar.before", slots),
    count: copy("offer.bar.days", { ...slots, days: DAYS_SLOT }),
    last: copy("offer.bar.last", slots),
  };
}
