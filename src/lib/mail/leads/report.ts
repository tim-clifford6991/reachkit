// SPEC §8: the free-scan sequence's `report` mail, sent at capture because the report is stored and costs nothing to send.
import { stripe } from "@/lib/account/stripe/client";
import { env } from "@/lib/config/env";
import { copy } from "@/lib/presentation/copy";
import { SCORE_BANDS } from "@/lib/presentation/bands";
import { freeFirst, linkedMost, missingPagesOf } from "@/lib/scan/buyers";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { sendEmail } from "../send";
import { NO_FACTS, type NoteFacts, type NurtureTouch } from "../templates/nurture";
import type { NotePage } from "../templates/nurture/selling";
import { buildReport, type ReportFacts } from "../templates/report";
import { leadStore, type LeadRow } from "./store";

/** What the mail says, read from the stored report by the readers its own screen uses. */
export function reportFacts(report: StoredReport): ReportFacts {
  const reading = report.verdict.scoreAndBand;
  const { aiAnswers: ai, presence } = report;
  const rival = ai === null ? null : linkedMost(ai);
  const freeSearch = report.freePage?.target.keyword ?? null;
  const google = presence === null || presence.measuredSearches < 2 ? null : { n: presence.you.top10Count, of: presence.measuredSearches };
  return {
    domain: report.domain,
    score: reading.kind === "unmeasured" ? reading : { ...reading, value: reading.value.score },
    band: reading.kind === "unmeasured" ? null : SCORE_BANDS[reading.value.band],
    google,
    // `customerCitations` also counts answers that only name the site, so its links are counted from the answers.
    rival: ai === null || rival === null ? null : { domain: rival.domain, links: rival.count, ownLinks: ai.rows.filter(({ cell }) => cell.kind === "answered" && cell.namesCustomer).length, siteUnseen: google?.n === 0 && ai.customerCitations === 0 },
    missing: freeFirst(missingPagesOf(report) ?? [], freeSearch).pages,
    freeSearch,
  };
}

/** Postgres reads any case, braces and hyphens of a uuid as one scan, so a scan's key is its hex digits alone. */
export const scanKeyOf = (scanId: string): string => scanId.toLowerCase().replace(/[^0-9a-f]/g, "");

/** `null` once sent, else why not; never throws. The event is the scan, so a double submit shares one vendor key. */
export async function mailReport(a: { scanId: string; email: string }): Promise<string | null> {
  const read = await leadStore().scanReport(a.scanId);
  if (!read.ok) return "store";
  if (read.report === null) return "no-report";
  let report: StoredReport;
  let facts: ReportFacts;
  try {
    report = readStoredReport(read.report);
    facts = reportFacts(report);
  } catch {
    return "report-unreadable";
  }

  const mail = buildReport({
    facts,
    href: new URL(`/scan/${encodeURIComponent(report.domain)}`, env.NEXT_PUBLIC_APP_URL).toString(),
    removalAddress: copy("removal.address"),
    issues: report.siteIssues,
  });
  const result = await sendEmail({
    kind: "report",
    to: a.email,
    subject: mail.subject,
    subjectVars: mail.subjectVars,
    preheader: mail.preheader,
    preheaderVars: mail.preheaderVars,
    blocks: mail.blocks,
    reason: mail.reason,
    reasonVars: mail.reasonVars,
    event: scanKeyOf(a.scanId),
  });
  return result.sent ? null : result.reason;
}

/** The same mail for a stored lead, for the tick that tries it again; `null` too where the lead is gone. */
export async function mailLeadReport(leadId: string): Promise<string | null> {
  const read = await leadStore().readLead(leadId);
  if (!read.ok) return "store";
  return read.lead === null ? null : mailReport({ scanId: read.lead.scan_id, email: read.lead.email });
}

/** The free page this lead was mailed, `null` where none was written, or `"unread"` where the store could not be read. */
export async function notePageOf(lead: Pick<LeadRow, "id" | "scan_id" | "first_page_state">): Promise<NotePage | "unread" | null> {
  // The page lives on the scan; only a lead whose own state reached it was given it.
  if (lead.first_page_state !== "written" && lead.first_page_state !== "sent") return null;
  const read = await leadStore().scanFirstPage(lead.scan_id);
  if (!read.ok) return "unread";
  return read.page?.state === "written" ? { leadId: lead.id, title: read.page.title, markdown: read.page.markdown } : null;
}

// A sequence's last note comes 168 hours after its start; a day more covers a checkout opened just before it began.
const CHECKOUT_LOOKBACK_S = 8 * 86_400;
const CHECKOUT_PAGES = 10;

/** When each report's Checkout was opened and not paid in the last 8 days, by scan id; `null` where Stripe could not be read.
 *  A report with any paid session has none, so a buyer is never told they did not finish. */
export async function openedCheckouts(now: Date): Promise<ReadonlyMap<string, readonly number[]> | null> {
  const opened = new Map<string, number[]>();
  const paid = new Set<string>();
  let page = 0;
  try {
    let after: string | undefined;
    // A page that fails or times out throws out of the loop, so a hung Stripe costs one timeout a run.
    for (; page < CHECKOUT_PAGES; page += 1) {
      const params = { created: { gte: Math.floor(now.getTime() / 1000) - CHECKOUT_LOOKBACK_S }, limit: 100, ...(after === undefined ? {} : { starting_after: after }) };
      // A failed read only drops the reason, so it fails fast rather than retrying.
      const list = await stripe().checkout.sessions.list(params, { timeout: 10_000, maxNetworkRetries: 0 });
      for (const session of list.data) {
        const scanId = session.metadata?.scanId;
        if (scanId === undefined) continue;
        if (session.status === "complete") paid.add(scanId);
        else opened.set(scanId, [...(opened.get(scanId) ?? []), session.created * 1000]);
      }
      after = list.data.at(-1)?.id;
      if (list.has_more !== true || after === undefined) break;
    }
  } catch {
    // The reason is dropped quietly in the mail, so a dead read must show in the runtime logs.
    console.log(JSON.stringify({ event: "lead_sequence", outcome: "checkout-read-failed", pagesRead: page }));
    return null;
  }
  for (const scanId of paid) opened.delete(scanId);
  return opened;
}

/** What a selling note may say, read from the lead's stored report at send; a failed read says so, and the note is still owed. */
export async function noteFacts(lead: Pick<LeadRow, "id" | "scan_id" | "first_page_state">, checkout: readonly NurtureTouch[] = []): Promise<NoteFacts> {
  const read = await leadStore().scanReport(lead.scan_id);
  if (!read.ok) return { ...NO_FACTS, checkout, unread: true };
  if (read.report === null) return { ...NO_FACTS, checkout };
  // One try over the read and everything derived from it: a bad stored report says nothing and never throws out of the touch.
  try {
    const report = readStoredReport(read.report);
    const mailed = await notePageOf(lead);
    const target = report.freePage?.target ?? null;
    const page = mailed === null || mailed === "unread" || target === null ? null : { ...mailed, search: target.keyword, volume: target.volume };
    const ai = report.aiAnswers !== null && report.aiAnswers.answeredSearches > 0 ? report.aiAnswers : null;
    const rival = ai === null ? null : linkedMost(ai);
    const { pages, free } = freeFirst(missingPagesOf(report) ?? [], target?.keyword ?? null);
    return {
      checkout,
      ...(mailed === "unread" ? { unread: true as const } : {}),
      page,
      rival: ai === null || rival === null ? null : { domain: rival.domain, links: rival.count, mentions: ai.customerCitations, of: ai.answeredSearches },
      missing: pages.map((row, at) => ({ search: row.search, volume: row.volume, written: page !== null && free && at === 0 })),
    };
  } catch {
    return { ...NO_FACTS, checkout };
  }
}
