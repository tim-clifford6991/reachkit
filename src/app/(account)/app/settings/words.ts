// Settings' client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import { BROKEN_LINE_KEY, LINE_KEY, STATE_KEY } from "@/lib/publish/destinations/view";
import { QUESTION_COPY } from "./questions";
import { HELD_KEYS } from "../../setup/words";
import { DESTINATION_KEYS } from "../../_destination/words";
import { ACCOUNT_NOTE_KEYS } from "@/lib/account/identity/notes";
import { UNREACHABLE_BILLING_KEYS } from "./billing";
import { CONFIRM_WORD_KEY } from "./danger-state";
import { DOMAIN_REFUSAL_KEY, RIVAL_REFUSAL_KEY } from "./market-state";
import { NOTIFICATION_COPY_KEY } from "./notifications";
import { SETTING_KEYS } from "./panel-state";
import { SETTINGS_TAB_COPY_KEY } from "./tabs";
import { WRITING_VOICE_OPTIONS } from "./voice-state";

export const tabWords = () => wordsOf(["settings.tabs.label", ...Object.values(SETTINGS_TAB_COPY_KEY)]);
export type TabWords = ReturnType<typeof tabWords>;

const DIALOG = [
  "settings.answer.refused", "settings.answer.saved", "settings.answer.saved-next-page", "settings.answer.saved-window", "settings.answer.saved-facts", "settings.close", "settings.save", "settings.cancel-edit",
  "settings.business.remove", "settings.dialog.add.placeholder", "settings.business.add", "settings.show", "settings.show.name", "settings.change",
  "settings.change.name",
] as const;
export const dialogWords = () => wordsOf(DIALOG);
export type DialogWords = ReturnType<typeof dialogWords>;

const ACTION = ["export.saved", "export.failed", "settings.answer.could-not-ask", "settings.billing.resumed", ...UNREACHABLE_BILLING_KEYS] as const;
export type ActionWords = Words<(typeof ACTION)[number]>;

export const accountWords = () =>
  wordsOf([
    ...DIALOG, ...ACTION, ...ACCOUNT_NOTE_KEYS,
    "settings.account.email-in-use", "settings.account.email-invalid", "settings.account.email-sent", "settings.account.email-change-unavailable", "setup.connect.send.limited",
    "settings.account.cancel-change", "settings.account.change-email", "settings.account.email", "settings.account.email-pending",
    "settings.account.email-pending-expires", "settings.account.name", "settings.account.new-email", "settings.account.pages",
    "settings.account.pages.count", "settings.account.pages.one", "settings.account.sign-out", "settings.account.title", "settings.content.export",
    "shell.shortcut.blog", "shell.shortcut.help",
  ]);
export type AccountWords = ReturnType<typeof accountWords>;

export const billingWords = () =>
  wordsOf([
    ...ACTION,
    "settings.billing.active", "settings.billing.cancelled", "settings.billing.cancelled.pages", "settings.billing.ended", "settings.billing.ended.pages", "settings.billing.ended.pages.past",
    "settings.billing.access-until", "settings.billing.next-invoice", "chrome.footer.contact.address", "offer.billing.checkin", "offer.billing.ends",
    "offer.billing.lock", "offer.billing.place", "offer.billing.since", "offer.billing.spot", "offer.founder", "offer.setup.late", "plan.single",
    "price.interval", "settings.billing.billed", "settings.billing.ended.line", "settings.billing.manage", "settings.billing.manage.note",
    "settings.billing.pay", "settings.billing.payment-failed", "settings.billing.plan", "settings.billing.resume", "settings.billing.route",
    "settings.billing.start", "settings.billing.status", "settings.billing.title",
  ]);
export type BillingWords = ReturnType<typeof billingWords>;

export const dangerWords = () =>
  wordsOf([
    ...ACTION, ...Object.values(CONFIRM_WORD_KEY), "danger.delete-account.consequence.no-site",
    "danger.delete-account.sure.hosted", "danger.delete-account.sure.plan", "danger.delete-account.sure.closed",
    "danger.delete-account.sure.kept", "danger.delete-account.sure.free-report", "danger.delete-account.sure.erased", "danger.delete-account.sure.download", "danger.unpublish-all", "danger.unpublish-all.consequence",
    "danger.delete-account", "danger.delete-account.consequence", "danger.not-finished", "danger.some-still-live",
    "danger.all-taken-down", "danger.delete-account.keep", "danger.delete-account.sure.title", "danger.export-take",
    "danger.pause.line", "danger.pause.link", "danger.taken-down-count", "danger.type-to-confirm", "danger.zone.lead",
    "danger.zone.title", "settings.cancel-edit", "settings.close", "settings.content.export",
  ]);
export type DangerWords = ReturnType<typeof dangerWords>;

const LIST = [...DIALOG, "settings.business.lead", "settings.business.add.label"] as const;
export type ListWords = Words<(typeof LIST)[number]>;

export const businessWords = () =>
  wordsOf([
    ...LIST, ...Object.values(QUESTION_COPY),
    "settings.business.title", "settings.knowledge.from-you",
    "settings.knowledge.lead", "settings.knowledge.things.lead",
  ]);
export type BusinessWords = ReturnType<typeof businessWords>;

export const readAgainWords = () => wordsOf(["settings.answer.could-not-ask", "settings.business.read-again"]);
export type ReadAgainWords = ReturnType<typeof readAgainWords>;

export const voiceWords = () =>
  wordsOf([
    ...LIST, ...WRITING_VOICE_OPTIONS.flatMap((choice) => [choice.key, choice.example]),
    "settings.content.voice", "settings.voice.add-claim", "settings.voice.filter-note", "settings.voice.lead", "settings.voice.placeholder",
    "settings.voice.title", "settings.voice.writing.label",
  ]);
export type VoiceWords = ReturnType<typeof voiceWords>;

/** A market or a rival save answers in one state, so either card can be handed either refusal. */
const MARKET_REFUSALS = ["settings.locale.refused" as const, "settings.market.place.refused" as const, ...Object.values(DOMAIN_REFUSAL_KEY), ...Object.values(RIVAL_REFUSAL_KEY)];

export const marketWords = () =>
  wordsOf([
    ...DIALOG, ...MARKET_REFUSALS, ...HELD_KEYS, "settings.market.refused.held.yours",
    "settings.answer.could-not-ask", "settings.market.category.starts-now", "settings.market.domain.starts-now", "settings.market.domain.unchanged",
    "settings.market.category.unchanged", "settings.market.category.cleared", "settings.market.where", "settings.market.where.country", "settings.market.where.lead", "settings.market.where.results", "settings.market.place.none", "settings.market.place.unchanged", "settings.market.overridden", "settings.market.consequence.market",
    "settings.market.title", "setup.locale.option", "setup.locale.unread", "setup.place.finding", "setup.place.found", "setup.place.label", "setup.place.unlisted", "app.locale.also-serves.one", "app.locale.also-serves",
  ]);
export type MarketWords = ReturnType<typeof marketWords>;

export const competitorsWords = () =>
  wordsOf([
    ...DIALOG, ...MARKET_REFUSALS,
    "settings.competitors.added", "settings.competitors.add-label", "settings.competitors.ai", "settings.competitors.full",
    "settings.competitors.google", "settings.competitors.part-saved", "settings.competitors.placeholder", "settings.competitors.title", "settings.competitors.you",
  ]);
export type CompetitorsWords = ReturnType<typeof competitorsWords>;

const VETO = ["settings.publishing.veto.one-day", "settings.publishing.veto.days"] as const;
export type VetoWords = Words<(typeof VETO)[number]>;

export const notificationsWords = () =>
  wordsOf([
    ...SETTING_KEYS, ...Object.values(NOTIFICATION_COPY_KEY),
    "settings.notifications.always-on", "settings.notifications.draft-ready.note", "settings.notifications.draft-ready.off",
    "settings.notifications.none", "settings.notifications.title", "settings.notifications.to", "settings.notifications.weekly.note", "shell.nav.week",
  ]);
export type NotificationsWords = ReturnType<typeof notificationsWords>;

export const publishingWords = () =>
  wordsOf([
    ...DIALOG, ...SETTING_KEYS, ...VETO, ...DESTINATION_KEYS, ...Object.values(STATE_KEY), ...Object.values(LINE_KEY), BROKEN_LINE_KEY,
    "settings.destination.hosted", "settings.answer.could-not-ask", "settings.publishing.saving", "settings.publishing.on.lead", "settings.publishing.off.lead",
    "settings.publishing.destinations", "settings.publishing.flow.live", "settings.publishing.flow.none", "settings.publishing.flow.title",
    "settings.publishing.flow.window", "settings.publishing.flow.window.note", "settings.publishing.flow.written", "settings.publishing.publish-time",
    "settings.publishing.time.note", "settings.publishing.time-zone", "settings.publishing.title", "settings.publishing.veto",
    "settings.publishing.veto.less.label", "settings.publishing.veto.more.label", "settings.publishing.veto.note", "settings.publishing.where.same",
    "shell.nav.week",
  ]);
export type PublishingWords = ReturnType<typeof publishingWords>;
