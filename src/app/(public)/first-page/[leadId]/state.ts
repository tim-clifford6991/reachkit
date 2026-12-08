// SPEC §7 — what `/first-page/{leadId}` shows, from stored rows only: the lead, its scan's report and the takedown list. No model or
// vendor call. Reserved ids answer with fixtures so the layout gate sweeps every state; none is a uuid, so none is a lead's.
import type { CopyKey } from "@/lib/presentation/copy";
import { measuredLocale, type Language } from "@/lib/locale/locales";
import { asFailure, FIRST_PAGE_UNAVAILABLE_COPY } from "@/lib/mail/leads/giveaway";
import { leadStore, type LeadRow } from "@/lib/mail/leads/store";
import { beatsOf } from "@/lib/opportunities/free-page";
import { readScanReport, type FreePageSection, type StoredReport } from "@/lib/scan/report";
import { isDomainRemoved } from "@/lib/scan/removal";
import { FIXTURE_REPORT } from "../../scan/[domain]/_fixture/states";
import { missingPagesOf, type MissingPage } from "../../scan/[domain]/_problems/model";

export type FirstPageState =
  | { kind: "removed"; domain: string }
  | {
      kind: "written";
      domain: string;
      scanId: string;
      title: string;
      markdown: string;
      section: FreePageSection | null;
      beats: string | null;
      missing: readonly MissingPage[];
      language: Language;
    }
  | { kind: "writing"; domain: string; scanId: string }
  | { kind: "failed"; domain: string; cause: CopyKey };

/** A lead id is `leads.id`, a v4 uuid; anything else is no lead. */
const LEAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const FIXTURE_MARKDOWN = [
  "Most teams pick a product analytics tool before they have a data warehouse, and most tools assume one.",
  "## What to look for",
  "Pick a tool that stores events itself, answers funnel questions in minutes, and exports raw data when you outgrow it.",
  "## Six tools compared",
  "| Tool | Stores events | Free plan |\n| --- | --- | --- |\n| Example One | Yes | 10,000 events |\n| Example Two | Yes | 1 project |",
  "## Questions buyers ask",
  "### Do I need a warehouse to start?",
  "No. Each tool here keeps your events until you choose to move them.",
].join("\n\n");

/** The notes' arm: a section written from one page, one from four (three named, one counted), and one from none. */
const FIXTURE_BUILT = (domain: string): FreePageSection["built"] => [
  { heading: "What to look for", from: [`https://${domain}/pricing`] },
  { heading: "Six tools compared", from: ["/features", "/integrations", "/docs/events", "/blog/warehouse"].map((path) => `https://${domain}${path}`) },
  { heading: "Questions buyers ask", from: [] },
];

function written(report: StoredReport, title: string, markdown: string): Extract<FirstPageState, { kind: "written" }> {
  return {
    kind: "written",
    domain: report.domain,
    scanId: report.scanId,
    title,
    markdown,
    section: report.freePage,
    beats: beatsOf(report),
    missing: missingPagesOf(report) ?? [],
    language: measuredLocale(report).language,
  };
}

const FIXTURES: Readonly<Record<string, () => FirstPageState>> = {
  "example-written": () => written(FIXTURE_REPORT, FIXTURE_REPORT.freePage?.title.text ?? "", FIXTURE_MARKDOWN),
  "example-notes": () => {
    const page = written(FIXTURE_REPORT, FIXTURE_REPORT.freePage?.title.text ?? "", FIXTURE_MARKDOWN);
    return { ...page, section: page.section === null ? null : { ...page.section, built: FIXTURE_BUILT(page.domain) } };
  },
  "example-writing": () => ({ kind: "writing", domain: FIXTURE_REPORT.domain, scanId: FIXTURE_REPORT.scanId }),
  "example-failed": () => ({ kind: "failed", domain: FIXTURE_REPORT.domain, cause: FIRST_PAGE_UNAVAILABLE_COPY["writing-failed"] }),
  "example-removed": () => ({ kind: "removed", domain: "removed.example.com" }),
};

/** The takedown read fails open, as the report's does: an outage never tells a visitor a page was taken down. */
async function removed(domain: string): Promise<boolean> {
  try {
    return await isDomainRemoved(domain);
  } catch {
    return false;
  }
}

function stateOf(lead: LeadRow, report: StoredReport | null): FirstPageState {
  const page = lead.first_page_title !== null && lead.first_page_markdown !== null;
  if ((lead.first_page_state === "written" || lead.first_page_state === "sent") && page && report !== null) {
    return written(report, lead.first_page_title!, lead.first_page_markdown!);
  }
  if (lead.first_page_state === "pending") return { kind: "writing", domain: lead.domain, scanId: lead.scan_id };
  // A bounced page is `abandoned` too: nobody holds its link, so it is told as the cause the row stored.
  return { kind: "failed", domain: lead.domain, cause: FIRST_PAGE_UNAVAILABLE_COPY[asFailure(lead.first_page_failure)] };
}

/** The state, or `null` for no such lead. An unreadable store throws: it is not "no lead". */
export async function resolveFirstPage(leadId: string): Promise<FirstPageState | null> {
  const fixture = FIXTURES[leadId];
  if (fixture !== undefined) return fixture();
  if (!LEAD_ID.test(leadId)) return null;
  const read = await leadStore().readLead(leadId);
  if (!read.ok) throw new Error("first page: lead read failed");
  const lead = read.lead;
  if (lead === null) return null;
  if (await removed(lead.domain)) return { kind: "removed", domain: lead.domain };
  const report = lead.first_page_state === "pending" ? null : await readScanReport(lead.scan_id);
  return stateOf(lead, report);
}
