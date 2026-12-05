// The launch offer's words for the offer line and the phone bar, composed on the server; the leaf picks the arm.
import { DAYS_SLOT, LAUNCH_SLOTS, LEFT_SLOT } from "@/lib/account/offer/launch";
import { copy } from "@/lib/presentation/copy";

/** The count strings keep `{days}` for the reader's own count. */
export type LaunchWords = { before: string; count: string; last: string };

/** One arm's line: its first sentence shows at every width, the rest from `sm`. */
export type LineArm = { head: string; tail: string };

const split = (text: string): LineArm => {
  const [head = "", ...tail] = text.split(/(?<=\.) /);
  return { head, tail: tail.join(" ") };
};

/** The offer line in each arm, and the places sentence that replaces an arm's tail from 5 places taken. */
export function lineWords(): { before: LineArm; count: LineArm; last: LineArm; places: string } {
  return {
    before: split(copy("offer.launch.line", LAUNCH_SLOTS)),
    count: split(copy("offer.launch.days", { ...LAUNCH_SLOTS, days: DAYS_SLOT })),
    last: split(copy("offer.launch.last", LAUNCH_SLOTS)),
    places: copy("offer.launch.places", { ...LAUNCH_SLOTS, left: LEFT_SLOT }),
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
