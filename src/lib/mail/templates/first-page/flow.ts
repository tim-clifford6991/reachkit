// The mails of the free first page's own flow (SPEC §8): the page, what keeps it from being written, the three notes, and the weekly mails after them.
// Every link is the reader's own page with their own key, so the address they gave is known there and nowhere else.
import { WEEK_PLAN } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import type { FirstPage } from "@/lib/first-page";
import type { Refusal, Standing } from "@/lib/free-page/standing";
import { ownPath } from "@/lib/free-page/visit";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { formatMailDay } from "../../blocks/format";
import type { CopyVars, MailBlock } from "../../blocks/types";
import { sellingBlocks } from "../nurture/selling";
import { firstLinesText, guaranteeBlocks, offerLine, optOutControlFor, type LeadMail } from "./index";

export interface FlowLead {
  readonly id: string;
  readonly email: string;
  readonly domain: string;
}

/** The reader's own page, absolute: an inbox resolves no relative path. */
export const ownHref = (leadId: string, hash = ""): string => new URL(ownPath(leadId, hash), env.NEXT_PUBLIC_APP_URL).toString();

const REASON = "flow.mail.reason.plain" satisfies CopyKey;
/** The first mail alone promises the notes after it. */
const FIRST_REASON = "flow.mail.reason" satisfies CopyKey;
const OPEN = "flow.mail.open" satisfies CopyKey;
const NOT_LIVE = "first-page.not-live" satisfies CopyKey;

const key = (named: CopyKey): CopyKey => named;
const say = (text: CopyKey, vars?: CopyVars): MailBlock => ({ block: "paragraph", text, ...(vars === undefined ? {} : { vars }) });
const head = (text: CopyKey, vars?: CopyVars): MailBlock => ({ block: "heading", level: 1, text, ...(vars === undefined ? {} : { vars }) });
const frame = (lead: FlowLead, page: FirstPage): MailBlock => ({ block: "pageBody", pageTitle: page.title, written: true, markdown: firstLinesText(page.bodyMarkdown), badge: NOT_LIVE, pageHref: ownHref(lead.id) });
const framed = (lead: FlowLead, mail: Pick<LeadMail, "subject" | "subjectVars" | "preheader" | "preheaderVars" | "blocks">, reason: CopyKey = REASON): LeadMail => ({
  ...mail,
  reason,
  reasonVars: { domain: lead.domain },
  optOut: { ...optOutControlFor(lead.email), mechanism: "stop" },
});

/** What an inbox shows of the page's mail before it is opened. */
const pageLines = (lead: FlowLead, page: FirstPage, words: boolean) => ({
  subject: key("flow.mail.page.subject"),
  subjectVars: { title: page.title },
  preheader: key(words ? "flow.mail.page.preheader.words" : "flow.mail.page.preheader"),
  preheaderVars: { domain: lead.domain, question: page.question },
});

export function buildFlowPage(lead: FlowLead, page: FirstPage, at: Date, words = false): LeadMail {
  return framed(lead, {
    ...pageLines(lead, page, words),
    blocks: [
      head("flow.page.title"),
      say("flow.mail.page.line", { domain: lead.domain, question: page.question }),
      frame(lead, page),
      { block: "action", label: OPEN, href: ownHref(lead.id) },
      say("flow.mail.page.offer", { weekPages: WEEK_PLAN.days }),
      offerLine(at),
      ...guaranteeBlocks(at),
    ],
  }, FIRST_REASON);
}

/** The link asked for again by an address that opted out: the page alone, with nothing sold, and no stop control, since none would stop it. */
export function buildFlowLink(lead: FlowLead, page: FirstPage, words = false): Omit<LeadMail, "optOut"> {
  return {
    ...pageLines(lead, page, words),
    reason: REASON,
    reasonVars: { domain: lead.domain },
    blocks: [head("flow.page.title"), frame(lead, page), { block: "action", label: OPEN, href: ownHref(lead.id) }],
  };
}

/** What the visitor is asked, on the screen and in the mail, by why. */
export const ASK: Readonly<Record<Extract<Standing, { kind: "ask" }>["because"], Record<"title" | "line" | "label" | "example" | "empty" | "mailSubject" | "button", CopyKey>>> = Object.freeze({
  site_unreadable: { title: "flow.ask.title", line: "flow.ask.line", label: "flow.ask.label", example: "flow.ask.example", empty: "flow.ask.empty", mailSubject: "flow.mail.ask.subject", button: "flow.mail.ask.button" },
  other_language: { title: "flow.ask.language.title", line: "flow.ask.language.line", label: "flow.ask.label", example: "flow.ask.example", empty: "flow.ask.empty", mailSubject: "flow.mail.ask.subject", button: "flow.mail.ask.button" },
  no_question: { title: "flow.ask.more.title", line: "flow.ask.more.line", label: "flow.ask.more.label", example: "flow.ask.more.example", empty: "flow.ask.more.empty", mailSubject: "flow.mail.ask.more.subject", button: "flow.mail.ask.more.button" },
});

/** The website could not be read, is in another language, or left nothing to write: the one question that lets the page be written. */
export function buildFlowAsk(lead: FlowLead, because: keyof typeof ASK): LeadMail {
  const { title, line, mailSubject, button } = ASK[because];
  return framed(lead, {
    subject: key(mailSubject),
    preheader: line,
    blocks: [head(title), say(line), { block: "action", label: button, href: ownHref(lead.id) }],
  });
}

/** No page is coming, and why: the words of its own screen. `no_question` ends only for a visitor who answered. */
export const FAILED: Readonly<Record<Refusal, { title: CopyKey; line: CopyKey }>> = Object.freeze({
  no_question: { title: "flow.failed.no_question", line: "flow.failed.no_question.line" },
  other_language: { title: "flow.failed.title", line: "flow.failed.other_language.line" },
  stopped_by_check: { title: "flow.failed.title", line: "flow.failed.stopped_by_check.line" },
  page_budget_used: { title: "flow.failed.title", line: "flow.failed.page_budget_used.line" },
  gave_up: { title: "flow.failed.title", line: "flow.failed.page_budget_used.line" },
});

export function buildFlowFailed(lead: FlowLead, reason: Refusal): LeadMail {
  const { title, line } = FAILED[reason];
  return framed(lead, {
    subject: key("flow.mail.failed.subject"),
    subjectVars: { domain: lead.domain },
    preheader: line,
    blocks: [head(title), say(line), say("flow.failed.contact", { address: copy("chrome.footer.contact.address") }), { block: "action", label: "flow.another-site", href: new URL("/first-page", env.NEXT_PUBLIC_APP_URL).toString() }],
  });
}

/** A note, and the weekly topic it told, which no weekly mail then repeats. */
export type FlowNote = LeadMail & { readonly told?: WeekTopic };

/** One of the three notes, each about something new; `null` where the page gives it nothing to say. */
export function buildFlowNote(a: { lead: FlowLead; touch: 1 | 2 | 3; at: Date; page: FirstPage | null }): FlowNote | null {
  const { lead, touch, at, page } = a;
  if (page === null) return null;
  const vars = { domain: lead.domain, weekPages: WEEK_PLAN.days };
  const sell = sellingBlocks(lead.domain, at, ownHref(lead.id, "#offer"));
  switch (touch) {
    case 1:
      return framed(lead, {
        subject: key("flow.mail.note1.subject"),
        preheader: "flow.mail.note1.preheader",
        preheaderVars: vars,
        blocks: [
          head("flow.mail.note1.heading"),
          say("flow.mail.note1.step1"),
          say("flow.mail.note1.step2"),
          say("flow.mail.note1.step3"),
          { block: "action", label: OPEN, href: ownHref(lead.id), variant: "secondary" },
          say("flow.mail.note1.offer", vars),
          ...sell,
        ],
      });
    case 2: {
      // The page's own screen lists `nextQuestions`, so a stored later question goes first.
      const later = weekTopics(page).find(({ topic }) => topic === "question0");
      if (later !== undefined) return { ...buildFlowWeek(lead, later, at, REASON), told: later.topic };
      if (page.nextQuestions.length === 0) return null;
      return framed(lead, {
        subject: key("flow.mail.note2.subject"),
        preheader: "flow.mail.note2.preheader",
        preheaderVars: vars,
        blocks: [
          head(page.nextQuestions.length === 1 ? "flow.page.next.one" : "flow.page.next"),
          ...page.nextQuestions.map((search) => say("mail.weekly.next.item", { search })),
          say("flow.mail.note2.offer", vars),
          ...sell,
        ],
      });
    }
    case 3:
      return framed(lead, {
        subject: key("flow.mail.note3.subject"),
        preheader: "flow.mail.note3.preheader",
        blocks: [head("flow.mail.note3.heading"), say("flow.mail.note3.line", vars), frame(lead, page), say("flow.offer.after"), say("flow.offer.help"), ...sell, { block: "founder", text: key("flow.mail.founder") }],
      });
  }
}

/** What a weekly mail can be about, by the name its mark on the lead keeps. A question is known by its place, which never moves. */
export type WeekTopic = "chatgpt" | "facts" | `question${number}`;
export type WeekSay = { topic: WeekTopic } & Pick<LeadMail, "subject" | "subjectVars" | "preheader" | "preheaderVars"> & { say: MailBlock[] };

/** Everything the stored page has to tell beyond its own screen, in the order it is told: a question first. */
export function weekTopics(page: FirstPage | null): WeekSay[] {
  if (page === null) return [];
  const { chatgpt } = page;
  const answer: WeekSay[] = chatgpt === null ? [] : [{
    topic: "chatgpt",
    subject: key("flow.mail.week.chatgpt.subject"),
    preheader: "flow.mail.week.chatgpt.asked",
    preheaderVars: { question: page.question },
    say: [
      head("flow.wait.chatgpt"),
      say("flow.mail.week.chatgpt.asked", { question: page.question }),
      chatgpt.namesBusiness ? say("flow.wait.chatgpt.you") : chatgpt.names.length === 0 ? say("flow.wait.chatgpt.none") : say("flow.wait.chatgpt.names", { names: new Intl.ListFormat("en").format(chatgpt.names.slice(0, 3)) }),
      say("flow.wait.chatgpt.dated", { day: formatMailDay(chatgpt.askedAt.slice(0, 10)) }),
    ],
  }];
  const stated = page.facts.filter((fact) => fact.url !== null);
  const facts: WeekSay[] = stated.length < 2 ? [] : [{
    topic: "facts",
    subject: key("flow.mail.week.facts.subject"),
    preheader: "flow.mail.week.facts.line",
    say: [head("flow.mail.week.facts.heading"), say("flow.mail.week.facts.line"), ...stated.map((fact) => say("mail.weekly.next.item", { search: fact.text })), say("flow.mail.week.facts.wrong")],
  }];
  const questions = (page.laterQuestions ?? []).map(({ question, words, url }, at): WeekSay => {
    const [preheader, preheaderVars] = url === null
      ? [key("flow.mail.week.question.told"), { words }]
      : [key("flow.mail.week.question.words"), { words: words.replace(/\.$/, ""), page: url.replace(/^https?:\/\//, "").replace(/\/$/, "") }];
    return {
      topic: `question${at}`,
      subject: key("flow.mail.week.question.subject"),
      subjectVars: { question },
      preheader,
      preheaderVars,
      say: [head("flow.mail.week.question.heading"), say("flow.quoted", { text: question }), say(preheader, preheaderVars), say("flow.mail.note2.offer", { weekPages: WEEK_PLAN.days })],
    };
  });
  return [...questions.slice(0, 1), ...answer, ...facts, ...questions.slice(1)];
}

export function buildFlowWeek(lead: FlowLead, week: WeekSay, at: Date, reason: CopyKey = "flow.mail.week.reason"): LeadMail {
  const { subject, subjectVars, preheader, preheaderVars } = week;
  return framed(lead, { subject, ...(subjectVars === undefined ? {} : { subjectVars }), preheader, ...(preheaderVars === undefined ? {} : { preheaderVars }), blocks: [
    ...week.say,
    { block: "action", label: OPEN, href: ownHref(lead.id), variant: "secondary" },
    ...sellingBlocks(lead.domain, at, ownHref(lead.id, "#offer")),
  ] }, reason);
}
