// SPEC §7 — what `/first-page/{leadId}` shows, from stored rows only: the lead, its scan's report and the takedown list. No model or
// vendor call. Reserved ids answer with fixtures so the layout gate sweeps every state; none is a uuid, so none is a lead's.
import type { CopyKey } from "@/lib/presentation/copy";
import { measuredLocale, type Language } from "@/lib/locale/locales";
import { asFailure, type FirstPageFailure } from "@/lib/mail/leads/giveaway";
import { freePageSearch, leadStore, type LeadRow } from "@/lib/mail/leads/store";
import { carriedRow } from "@/lib/opportunities/choose";
import { beatsOf } from "@/lib/opportunities/free-page";
import { readOpportunity } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import { reportOrNone, type FreePageSection, type StoredReport } from "@/lib/scan/report";
import { exampleState } from "@/lib/free-page/example";
import { flowStateOf, soldAs, type FlowState, type LinkOf } from "@/lib/free-page/state";
import { waitingPage } from "@/lib/free-page/live";
import { ownersLink } from "@/lib/free-page/owners";
import { formatMoment } from "@/app/(account)/app/settings/next-page";
import { readPublishingSettings } from "@/lib/publish/settings";
import { siteZone } from "@/lib/scan/weekly/week";
import { isDomainRemoved } from "@/lib/scan/removal";
import { FIXTURE_REPORT } from "../../scan/[domain]/_fixture/states";
import { missingPagesOf, type MissingPage } from "../../scan/[domain]/_problems/model";

export type FirstPageState =
  | FlowState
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
  // Paid: the site this lead bought from the scan; `search` is its written free page's, `day` the date a row on it is planned for.
  | { kind: "yours"; domain: string; search: string | null; day: string | null }
  /** Their free page is written: `at` is when it goes live, or `null` until the website is connected. */
  | { kind: "waits"; domain: string; title: string; at: string | null }
  | { kind: "live"; domain: string; search: string; url: string }
  | { kind: "failed"; domain: string; scanId: string; cause: CopyKey };

/** The page's own reason lines, each ending on the ask; the mail keeps its own. */
const CAUSE: Readonly<Record<FirstPageFailure, CopyKey>> = {
  "no-page-to-write": "first-page.failed.no-page-to-write",
  "writing-failed": "first-page.failed.writing-failed",
  "writing-refused": "first-page.failed.writing-refused",
  "delivery-failed": "first-page.failed.delivery-failed",
};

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
  "example-failed": () => ({ kind: "failed", domain: FIXTURE_REPORT.domain, scanId: FIXTURE_REPORT.scanId, cause: CAUSE["writing-failed"] }),
  "example-removed": () => ({ kind: "removed", domain: "removed.example.com" }),
  "example-yours": () => ({ kind: "yours", domain: FIXTURE_REPORT.domain, search: FIXTURE_REPORT.freePage?.target.keyword ?? null, day: "2026-12-14" }),
  "example-waits": () => ({ kind: "waits", domain: FIXTURE_REPORT.domain, title: FIXTURE_REPORT.freePage?.title.text ?? "", at: null }),
  "example-dated": () => ({ kind: "waits", domain: FIXTURE_REPORT.domain, title: FIXTURE_REPORT.freePage?.title.text ?? "", at: formatMoment(new Date("2026-12-28T17:00:00.000Z"), "Europe/Berlin") }),
  "example-live": () => ({ kind: "live", domain: FIXTURE_REPORT.domain, search: FIXTURE_REPORT.freePage?.target.keyword ?? "", url: `https://${FIXTURE_REPORT.domain}/${FIXTURE_REPORT.freePage?.slug.text ?? ""}` }),
};

/** The takedown read fails open, as the report's does: an outage never tells a visitor a page was taken down. */
async function removed(domain: string): Promise<boolean> {
  try {
    return await isDomainRemoved(domain);
  } catch {
    return false;
  }
}

/** After payment: live where a live page of the site answers the free page's search (`carriedRow`, the plan's own match),
 *  else yours, dated where a planned row holds it. A stopped page is not live, so it falls back to yours. */
async function paid(siteId: string, domain: string): Promise<FirstPageState> {
  const search = await freePageSearch(siteId), store = opportunityStore();
  if (search === null) return { kind: "yours", domain, search, day: null };
  const live = carriedRow((await store.refreshPages(siteId).catch(() => [])).map((page) => ({ ...page.row, url: page.url })), search);
  if (live !== undefined) return { kind: "live", domain, search, url: live.url };
  const waits = await waitingPage(siteId, new Date());
  if (waits !== null) return { kind: "waits", domain, title: waits.title, at: waits.at === null ? null : formatMoment(waits.at, siteZone((await readPublishingSettings(siteId)).timezone)) };
  // Only a new page is "a new page"; a past date that is not live is not stated.
  const planned = (await store.plannedRows(siteId).catch(() => [])).flatMap((row) => (row.planned_for == null ? [] : [{ ...readOpportunity(row), day: row.planned_for }])).filter((o) => o.family === "write" || o.family === "earn");
  const day = carriedRow(planned, search)?.day ?? null;
  return { kind: "yours", domain, search, day: day !== null && day >= new Date().toISOString().slice(0, 10) ? day : null };
}

function stateOf(lead: LeadRow, report: StoredReport | null, page: { title: string; markdown: string } | null): FirstPageState {
  if (page !== null && report !== null) return written(report, page.title, page.markdown);
  if (lead.first_page_state === "pending") return { kind: "writing", domain: lead.domain, scanId: lead.scan_id };
  // A bounced page is `abandoned` too: nobody holds its link, so it is told as the cause the row stored.
  return { kind: "failed", domain: lead.domain, scanId: lead.scan_id, cause: CAUSE[asFailure(lead.first_page_failure)] };
}

async function flowOf(link: LinkOf): Promise<FirstPageState> {
  const state = await flowStateOf(link, new Date());
  return state.kind === "site" ? paid(state.siteId, link.domain) : state;
}

/** A contact's link answers once its page is written: until then only the owner knows of it. */
async function sentState(leadId: string): Promise<FirstPageState | null> {
  const link = await ownersLink(leadId);
  if (link === null) return null;
  if (await removed(link.domain)) return { kind: "removed", domain: link.domain };
  const state = await flowOf(link);
  return state.kind === "flow" && state.standing.kind !== "page" ? null : state;
}

/** The state, or `null` for no such lead. An unreadable store throws: it is not "no lead". */
export async function resolveFirstPage(leadId: string): Promise<FirstPageState | null> {
  const fixture = FIXTURES[leadId];
  if (fixture !== undefined) return fixture();
  const example = exampleState(leadId);
  if (example !== null) return example;
  if (!LEAD_ID.test(leadId)) return null;
  const read = await leadStore().readLead(leadId);
  if (!read.ok) throw new Error("first page: lead read failed");
  const lead = read.lead;
  if (lead === null) return sentState(leadId);
  if (await removed(lead.domain)) return { kind: "removed", domain: lead.domain };
  if (lead.flow) return flowOf(lead);
  // Only a free scan answers here; a lead with none is a report that is not there.
  const held = await leadStore().scanReport(lead.scan_id);
  if (!held.ok) throw new Error("first page: report read failed");
  if (held.report === null) return null;
  const site = await soldAs(lead);
  if (site === "taken") return { kind: "taken", domain: lead.domain };
  if (site !== null) return paid(site, lead.domain);
  const report = lead.first_page_state === "pending" ? null : reportOrNone(held.report);
  if (report === null && lead.first_page_state !== "pending") return null;
  // The page is the scan's, shown only to a lead whose own state reached it.
  const given = lead.first_page_state === "written" || lead.first_page_state === "sent";
  const stored = given ? await leadStore().scanFirstPage(lead.scan_id) : null;
  if (stored !== null && !stored.ok) throw new Error("first page: page read failed");
  return stateOf(lead, report, stored?.page?.state === "written" ? stored.page : null);
}
