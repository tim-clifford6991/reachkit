// Setup's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import { DESTINATION_KEYS } from "../_destination/words";
import { ROW_COPY_KEY } from "./_setup/stages";

const HEADER = ["chrome.wordmark", "draft.live.new-tab", "settings.account.title", "setup.step.site", "setup.step.publishing"] as const;
export const headerWords = () => wordsOf(HEADER);

const CONNECT = [
  ...HEADER, ...DESTINATION_KEYS,
  "setup.connect.later", "setup.connect.onward.live",
  "setup.connect.skipping", "setup.connect.title", "setup.connect.week.1", "setup.connect.week.2", "setup.connect.week.3", "setup.connect.wrong-site",
  "setup.next.after", "setup.help.where", "offer.setup.help.all",
  "setup.step.publishing.line", "flow.setup.connect", "flow.setup.connect.unsettled", "setup.pass.started", ...Object.values(ROW_COPY_KEY),
] as const;
export const connectWords = () => wordsOf(CONNECT);
export type ConnectWords = Words<(typeof CONNECT)[number]>;

/** What a website that has another customer is refused with, beside the screen's own sentence. */
export const HELD_KEYS = ["setup.address.refused.held", "setup.address.refused.held.help", "chrome.nav.signin", "draft.live.new-tab"] as const;

export const setupWords = () =>
  wordsOf([
    ...HEADER, ...HELD_KEYS, "chrome.footer.contact.address", "flow.setup.site",
    "offer.setup.book", "offer.setup.help.all", "offer.setup.late", "offer.setup.lock", "offer.setup.lock.line", "offer.setup.place",
    "offer.setup.place.call", "offer.setup.place.line", "offer.setup.place.reply",
    "setup.address.assurance", "setup.address.change", "setup.address.label", "setup.address.missing", "setup.address.placeholder", "setup.help.where",
    "setup.address.refused.held.yours", "setup.address.refused.not-a-domain", "setup.address.refused.unreachable", "setup.continue",
    "setup.locale.label", "setup.locale.note", "setup.locale.option", "setup.locale.unread", "setup.place.finding", "setup.place.found", "setup.place.label", "setup.place.note", "setup.place.note.no-country", "setup.place.unlisted", "settings.market.place.none", "settings.market.place.refused",
    "setup.refused.could-not-ask", "setup.refused.no-access", "setup.refused.signed-out",
    "setup.step.site.line", "setup.step.site.line.empty", "setup.step.site.question", "setup.step.site.question.empty", "setup.step.time",
  ]);
export type SetupWords = ReturnType<typeof setupWords>;

/** A business with no website: its place is never read from one, so the field says nothing of it. */
export const businessWords = () => ({
  ...wordsOf([
    "chrome.footer.contact.address", "setup.business.paid", "setup.business.title", "setup.business.line", "setup.business.offers", "setup.business.offers.note", "setup.business.offers.add",
    "setup.business.phone", "setup.business.address", "setup.business.reach.note", "setup.business.hours", "business.reach.hours.hint", "setup.business.refused.offers", "setup.business.refused.reach",
    "setup.business.help", "setup.business.help.line", "setup.business.name", "setup.business.kind", "setup.business.kind.service",
    "setup.business.kind.shop", "setup.business.kind.hospitality", "setup.business.kind.professional", "setup.business.locale.empty",
    "setup.business.place.no-country", "setup.business.refused.name", "setup.business.refused.kind", "setup.business.refused.locale",
    "setup.continue", "setup.locale.label", "setup.locale.note", "setup.locale.option", "setup.place.finding", "setup.place.found", "setup.place.label",
    "setup.place.note", "setup.place.unlisted", "settings.market.place.none", "settings.market.place.refused", "setup.refused.could-not-ask", "setup.refused.no-access",
  ]),
  "setup.locale.unread": "",
});
export type BusinessSetupWords = ReturnType<typeof businessWords>;

export const ownerWords = () =>
  wordsOf([
    "chrome.footer.contact.address", "setup.owner.title", "setup.owner.line", "setup.owner.first", "setup.owner.last", "setup.owner.company", "setup.owner.street", "setup.owner.extra",
    "setup.owner.postcode", "setup.owner.town", "setup.owner.state", "setup.owner.country", "setup.owner.phone", "setup.owner.private", "setup.owner.public", "setup.owner.email",
    "setup.owner.check", "setup.owner.terms", "setup.owner.action", "setup.owner.refused.first", "setup.owner.refused.last", "setup.owner.refused.street", "setup.owner.refused.postcode",
    "setup.owner.refused.town", "setup.owner.refused.state", "setup.owner.refused.country", "setup.owner.refused.phone", "setup.owner.refused.registry", "setup.owner.refused.email", "setup.owner.refused.unknown", "setup.business.locale.empty",
    "setup.business.help", "setup.business.help.line", "setup.refused.could-not-ask", "setup.refused.no-access", "setup.refused.signed-out",
  ]);
export type OwnerWords = ReturnType<typeof ownerWords>;
