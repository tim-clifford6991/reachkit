// The dialogs' sentences, read on the server: a client module that reads the registry ships all of it.
import { copy, wordsOf } from "@/lib/presentation/copy";
import { QUESTION_COPY } from "../settings/questions";
import { DIALOG } from "../settings/words";

/** `home`: for a business whose homepage we keep, where an emptied field has no website to go back to. */
export const blockWords = (home = false) => ({
  ...wordsOf([
    ...DIALOG, ...Object.values(QUESTION_COPY),
    "business.basics.change", "business.basics.name", "business.basics.job", "business.basics.place", "business.basics.place.hint",
    "business.reach.title", "business.reach.lead", "business.reach.phone", "business.reach.address", "business.reach.address.hint", "business.reach.area",
    "business.reach.hours", "business.reach.hours.hint", "business.offer.name", "business.offer.price", "business.asks.title", "business.asks.lead",
    "business.asks.answer", "business.asks.question", "business.asks.question.missing", "business.asks.full", "business.offer.name.missing", "business.offer.full", "business.undo.hint", "business.profile.says", "business.profile.use", "business.profile.use.label", "business.profile.offers", "settings.business.add.label", "settings.knowledge.from-you",
    "business.home.kind.hint", "setup.business.kind", "setup.business.kind.service", "setup.business.kind.shop", "setup.business.kind.hospitality", "setup.business.kind.professional",
  ]),
  ...(home ? { "business.basics.change": copy("business.home.basics.change"), "business.undo.hint": copy("business.home.undo"), "business.reach.lead": copy("business.home.reach.lead"), "business.asks.lead": copy("business.home.asks.lead") } : {}),
});
export type BlockWords = ReturnType<typeof blockWords>;
