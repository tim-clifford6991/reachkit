// The mails of the free first page's own flow (SPEC §8): the page, what keeps it from being written, and the three notes.
// Every link is the reader's own page with their own key, so the address they gave is known there and nowhere else.
import { WEEK_PLAN } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import type { FirstPage } from "@/lib/first-page";
import type { Refusal } from "@/lib/free-page/standing";
import { ownPath } from "@/lib/free-page/visit";
import type { CopyKey } from "@/lib/presentation/copy";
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

export function buildFlowPage(lead: FlowLead, page: FirstPage, at: Date, words = false): LeadMail {
  const vars = { domain: lead.domain, question: page.question };
  return framed(lead, {
    subject: key("flow.mail.page.subject"),
    subjectVars: { title: page.title },
    preheader: words ? "flow.mail.page.preheader.words" : "flow.mail.page.preheader",
    preheaderVars: vars,
    blocks: [
      head("flow.page.title"),
      say("flow.mail.page.line", vars),
      frame(lead, page),
      { block: "action", label: OPEN, href: ownHref(lead.id) },
      say("flow.mail.page.offer", { weekPages: WEEK_PLAN.days }),
      offerLine(at),
      ...guaranteeBlocks(at),
    ],
  }, FIRST_REASON);
}

/** The website could not be read: the one question that lets the page be written. */
export function buildFlowAsk(lead: FlowLead): LeadMail {
  return framed(lead, {
    subject: key("flow.mail.ask.subject"),
    preheader: "flow.ask.line",
    blocks: [head("flow.ask.title"), say("flow.ask.line"), { block: "action", label: "flow.mail.ask.button", href: ownHref(lead.id) }],
  });
}

/** No page is coming, and why: the words of its own screen. */
export const FAILED: Readonly<Record<Refusal, { title: CopyKey; line: CopyKey }>> = Object.freeze({
  no_question: { title: "flow.failed.no_question", line: "flow.failed.no_question.line" },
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
    blocks: [head(title), say(line), { block: "action", label: "flow.another-site", href: new URL("/first-page", env.NEXT_PUBLIC_APP_URL).toString() }],
  });
}

/** One of the three notes, each about something new; `null` where the page gives it nothing to say. */
export function buildFlowNote(a: { lead: FlowLead; touch: 1 | 2 | 3; at: Date; page: FirstPage | null }): LeadMail | null {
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
    case 2:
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
    case 3:
      return framed(lead, {
        subject: key("flow.mail.note3.subject"),
        preheader: "flow.mail.note3.preheader",
        blocks: [head("flow.mail.note3.heading"), say("flow.mail.note3.line", vars), frame(lead, page), say("flow.offer.after"), say("flow.offer.help"), ...sell, { block: "founder", text: key("flow.mail.founder") }],
      });
  }
}

