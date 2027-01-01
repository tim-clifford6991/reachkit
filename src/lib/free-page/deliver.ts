// The free first page's job and its hourly retry: the page is written, then every address waiting for it is mailed its own link.
import { FIRST_PAGE_RETRY_WINDOW_H, FREE_PAGE } from "@/lib/config/constants";
import type { DeliveryOutcome } from "@/lib/mail/leads/giveaway";
import { hoursAfter } from "@/lib/mail/leads/clock";
import { againMark, isAgainMark } from "@/lib/mail/leads/deadline";
import { isOver } from "@/lib/mail/leads/passed";
import { leadStore, type LeadRow } from "@/lib/mail/leads/store";
import { suppressionState } from "@/lib/mail/leads/suppress";
import { sendOnce } from "@/lib/mail/once";
import { tellOnce, tellOwner } from "@/lib/mail/ops/incident";
import { sendEmail } from "@/lib/mail/send";
import { buildFlowAsk, buildFlowFailed, buildFlowLink, buildFlowPage } from "@/lib/mail/templates/first-page/flow";
import type { LeadMail } from "@/lib/mail/templates/first-page";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { isDated, standingOf, type Standing } from "./standing";
import { askedAt, keptBefore, pageRowFor } from "./store";
import { writePage } from "./write";

const NONE: DeliveryOutcome = { delivered: "none", cause: "delivery-failed" };
/** Kept on the waiting lead once it was asked what it sells, so it is asked by mail once. */
const ASKED = "asked";
/** Runs one tick starts, so a backlog never fills the queue at once. */
const RUNS_A_TICK = 10;

/** A line in the owner's digest, with no address or website, once a lead and day: two runs may tell one lead. The test customer's page is never counted. */
const count = async (lead: LeadRow, what: "delivered" | "failed" | "kept", why?: string): Promise<void> => {
  if (!isTestCustomer(lead.domain)) await tellOnce(`free-page-${what}`, lead.id, (event) => tellOwner(`free-page-${what}`, why === undefined ? [] : [why], undefined, event));
};

const visitOfLead = (lead: LeadRow) => ({ id: lead.scan_id, domain: lead.domain });

async function send(lead: LeadRow, kind: "first-page" | "first-page-unavailable", event: string, mail: LeadMail, now: Date): Promise<boolean> {
  const result = await sendEmail({ kind, to: lead.email, event, ...mail });
  if (result.sent) return true;
  const first = lead.first_page_first_attempt_at ?? now.toISOString();
  const over = (result.reason === "vendor" && !result.retriable) || now >= hoursAfter(new Date(first), FIRST_PAGE_RETRY_WINDOW_H);
  await leadStore().patchLead(lead.id, { first_page_first_attempt_at: first, ...(over ? { first_page_state: "abandoned", first_page_failure: "delivery-failed", dropped_at: now.toISOString() } : {}) });
  console.log(JSON.stringify({ event: "free_page_mail", leadId: lead.id, kind, outcome: over ? "abandoned" : "not-sent", reason: result.reason }));
  if (over) await count(lead, "failed", "mail not delivered");
  return false;
}

/** Mails one waiting address what its page has come to. */
async function tell(lead: LeadRow, standing: Standing, now: Date): Promise<DeliveryOutcome> {
  if (standing.kind === "page") {
    if (!(await send(lead, "first-page", lead.id, buildFlowPage(lead, standing.page, now, standing.words), now))) return NONE;
    await leadStore().patchLead(lead.id, { first_page_state: "sent", page_delivered_at: now.toISOString() });
    await count(lead, "delivered");
    return { delivered: "page" };
  }
  if (standing.kind === "failed") {
    if (!(await send(lead, "first-page-unavailable", lead.id, buildFlowFailed(lead, standing.reason), now))) return NONE;
    await leadStore().patchLead(lead.id, { first_page_state: "notice_sent", first_page_failure: "writing-failed" });
    await count(lead, "failed", standing.reason);
    return { delivered: "unavailable-notice", cause: "writing-failed" };
  }
  if (standing.kind === "kept") await count(lead, "kept");
  return NONE;
}

async function waitingLeads(): Promise<readonly LeadRow[]> {
  const read = await leadStore().leadsInFirstPageState(["pending"]);
  if (!read.ok) throw new Error("leads unreadable: free pages");
  return read.leads.filter((lead) => lead.flow);
}

/** Taken down, or sold meanwhile: no page is written for it and no link mailed. */
async function isGone(lead: LeadRow, now: Date): Promise<boolean> {
  const over = await isOver(lead);
  if (over === null) throw new Error("removals and sites unreadable: free pages");
  if (over) await leadStore().patchLead(lead.id, { first_page_state: "abandoned", dropped_at: now.toISOString() });
  return over;
}

/** The job's body: writes the page where it is owed, then tells every address that waits for the same one. */
export async function deliverFlowPage(lead: LeadRow, now: Date): Promise<DeliveryOutcome> {
  if (await isGone(lead, now)) return NONE;
  const standing = await writePage(visitOfLead(lead), now);
  // Asked again: the writing takes a minute, and a removal in it stops the mail to everyone waiting.
  if (await isGone(lead, now)) return NONE;
  const outcome = await tell(lead, standing, now);
  if (outcome.delivered !== "none") {
    for (const other of await waitingLeads()) {
      if (other.id === lead.id || other.domain !== lead.domain) continue;
      await alone(other, async () => {
        const row = await pageRowFor(visitOfLead(other));
        if (row !== null) await tell(other, standingOf(row), now);
      });
    }
  }
  return outcome;
}

/** One lead of the tick: true where a run must write its page; what waits only for a mail is mailed here. */
async function isDue(lead: LeadRow, now: Date): Promise<boolean> {
  if (await isGone(lead, now)) return false;
  const row = await pageRowFor(visitOfLead(lead));
  const standing: Standing = row === null ? { kind: "writing", stages: [], startedAt: now.toISOString() } : standingOf(row);
  switch (standing.kind) {
    case "writing":
      return true;
    case "kept": {
      // Older than it is kept for: its run ends it. Otherwise its day has come and its turn with it.
      const old = Date.parse(askedAt(row!)) < hoursAfter(now, -24 * FREE_PAGE.keptDays).getTime();
      return standing.notBefore <= now.toISOString() && (old || isDated(await keptBefore(askedAt(row!), now)));
    }
    case "ask":
      if (lead.first_page_failure !== ASKED && (await send(lead, "first-page-unavailable", `${lead.id}/${ASKED}`, buildFlowAsk(lead, standing.because), now))) await leadStore().patchLead(lead.id, { first_page_failure: ASKED });
      return false;
    default:
      await tell(lead, standing, now);
      return false;
  }
}

/** One lead's trouble is its own: it is said, and the others go on. */
async function alone<T>(lead: LeadRow, body: () => Promise<T>): Promise<T | null> {
  return body().catch((error: unknown) => {
    console.error(JSON.stringify({ event: "free_page_lead_failed", leadId: lead.id, detail: String(error) }));
    return null;
  });
}

/** The tick: the leads whose page a run must write. */
export async function dueFlowPages(now: Date): Promise<readonly string[]> {
  const due: string[] = [];
  for (const lead of await waitingLeads()) {
    if (due.length >= RUNS_A_TICK) break;
    if (await alone(lead, () => isDue(lead, now))) due.push(lead.id);
  }
  return due;
}

/** The link once more, to an address that asked for a second page. It is the mail they ask for, so an opt-out does not stop it: that address gets the page alone, once a week, any other the mail it had, once a day. */
export async function mailAgain(lead: LeadRow, now: Date): Promise<void> {
  const row = await pageRowFor(visitOfLead(lead));
  const standing = row === null ? null : standingOf(row);
  if (standing?.kind !== "page") return;
  const store = leadStore(), taken = await store.isRemoved(lead.domain);
  if (!taken.ok || taken.removed) return;
  const day = Math.floor(now.getTime() / DAY_MS);
  const mail = { kind: "first-page", to: lead.email, event: `${lead.id}/again/${day}` } as const;
  if ((await suppressionState(lead.email)) === "send") {
    await sendEmail({ ...mail, ...buildFlowPage(lead, standing.page, now, standing.words), reason: "flow.mail.reason.plain" });
    return;
  }
  const last = Object.entries(lead.deadline_mails).filter(([mark]) => isAgainMark(mark)).map(([, at]) => Date.parse(at));
  if (last.some((at) => now.getTime() - at < 7 * DAY_MS)) return;
  // The vendor forgets an event after a day, so the week is kept on the lead.
  const mark = againMark(day), markedAt = now.toISOString();
  await sendOnce({
    kind: mail.kind,
    subjectId: lead.id,
    claim: async () => {
      const claimed = await store.claimDeadlineMail(lead, mark, markedAt);
      return claimed.ok && claimed.claimed;
    },
    send: () => sendEmail({ ...mail, ...buildFlowLink(lead, standing.page, standing.words) }),
    release: async () => {
      if (!(await store.releaseDeadlineMail(lead, mark, markedAt)).ok) throw new Error("the lead store refused the release");
    },
  });
}
