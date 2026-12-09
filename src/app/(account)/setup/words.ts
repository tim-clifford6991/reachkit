// Setup's client components get their sentences from here, on the server: a client module that reads the registry ships all of it.
import { wordsOf } from "@/lib/presentation/copy";
import type { Words } from "@/lib/presentation/copy/fill";
import { DESTINATION_KEYS } from "../_destination/words";
import { QUESTION_COPY } from "./_setup/business";
import { ROW_COPY_KEY } from "./_setup/stages";

const HEADER = ["chrome.wordmark", "setup.step.site", "setup.step.check", "setup.step.publishing"] as const;
export const headerWords = () => wordsOf(HEADER);

/** `/setup/connect`, and the record, the bar and the week that `/setup`'s last step draws too. */
const CONNECT = [
  ...HEADER, ...DESTINATION_KEYS,
  "setup.connect.later", "setup.connect.onward.live", "setup.connect.record.copy", "setup.connect.record.title", "setup.connect.record.usually",
  "setup.connect.skipping", "setup.connect.steps", "setup.connect.steps.1", "setup.connect.steps.2", "setup.connect.steps.3", "setup.connect.steps.4",
  "setup.connect.steps.guide", "setup.connect.title", "setup.connect.week.1", "setup.connect.week.2", "setup.connect.week.3",
  "setup.destination.guide.field.name", "setup.destination.guide.field.type", "setup.destination.guide.field.value", "setup.next.after",
  "setup.step.publishing.line",
] as const;
export const connectWords = () => wordsOf(CONNECT);
export type ConnectWords = Words<(typeof CONNECT)[number]>;

export const setupWords = () =>
  wordsOf([
    ...CONNECT, ...Object.values(QUESTION_COPY), "setup.pass.started", ...Object.values(ROW_COPY_KEY),
    "setup.destination.dnsPending", "setup.destination.hosted", "setup.destination.hosted.name", "setup.destination.wordpress",
    "setup.destination.wordpress.name",
    "ai-answers.questions.title", "chrome.footer.contact.address", "draft.live.new-tab", "offer.setup.book", "offer.setup.help.all",
    "offer.setup.late", "offer.setup.lock", "offer.setup.lock.line", "offer.setup.place", "offer.setup.place.call", "offer.setup.place.line",
    "offer.setup.place.reply", "settings.destination.app-password.help", "setup.address.assurance", "setup.address.change", "setup.address.label",
    "setup.address.missing", "setup.address.placeholder", "setup.address.refused.not-a-domain", "setup.address.refused.unreachable", "setup.back",
    "setup.business.add", "setup.business.add.label", "setup.business.assurance", "setup.business.empty", "setup.business.full",
    "setup.business.group.audienceTerms", "setup.business.group.audienceTerms.note", "setup.business.group.claims",
    "setup.business.group.claims.note", "setup.business.group.facts", "setup.business.group.facts.note", "setup.business.group.job",
    "setup.business.group.job.note", "setup.business.group.products", "setup.business.group.products.note", "setup.business.group.vocabulary",
    "setup.business.group.vocabulary.note", "setup.business.questions", "setup.business.questions.note", "setup.business.remove",
    "setup.check.asks.summary", "setup.check.business", "setup.check.market", "setup.check.market.summary", "setup.check.pages",
    "setup.check.status", "setup.check.unread", "setup.check.voice", "setup.competitors.add.action", "setup.competitors.add.label",
    "setup.competitors.add.placeholder", "setup.competitors.add.placeholder.first", "setup.competitors.awaiting-market",
    "setup.competitors.concluded", "setup.competitors.limit", "setup.competitors.none-found", "setup.competitors.refused.already-present",
    "setup.competitors.refused.does-not-resolve", "setup.competitors.refused.not-a-domain", "setup.competitors.refused.own-domain",
    "setup.competitors.refused.set-full", "setup.competitors.remove", "setup.competitors.seeking", "setup.competitors.title",
    "setup.connect.lead", "setup.continue", "setup.destination.label.label", "setup.destination.where", "setup.locale.label", "setup.locale.note",
    "setup.locale.option", "setup.market.change", "setup.market.concluded", "setup.market.label", "setup.market.missing",
    "setup.market.placeholder", "setup.market.state-it", "setup.place.label", "setup.place.note", "setup.profile.voice.label",
    "setup.profile.voice.later", "setup.profile.voice.unread", "setup.refused.could-not-ask", "setup.refused.no-access", "setup.step.check.line",
    "setup.step.check.question", "setup.step.publishing.question", "setup.step.site.line", "setup.step.site.question", "setup.step.time",
    "setup.voice.never", "setup.wordpress.later",
  ]);
export type SetupWords = ReturnType<typeof setupWords>;
