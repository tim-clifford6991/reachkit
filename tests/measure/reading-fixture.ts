// A stored weekly report as the Monday pass writes it, with each page's own
// question asked and its Google rows kept, for the page-reading suites.
// Built through the pass's own section builders, so the rows are the shape
// production stores.
import { measured } from "../../src/lib/measure/measured";
import { pageQuestionsSectionOf } from "../../src/lib/scan/sections";
import type { StoredReport } from "../../src/lib/scan/report";
import type { CanonicalDomain } from "../../src/lib/scan/domain";
import type { RankedRow } from "../../src/lib/vendors/dataforseo/types";
import { AT, reportOf } from "../opportunities/fixtures";

export { AT };

export interface AskedPage {
  publicationId: string;
  liveUrl: string;
  search: string;
  /** The page's own place in its question's Google result; `null` absent. */
  place: number | null;
  /** Whether the AI Overview on that result links the page. */
  linked?: boolean;
  /** How deep that result was bought, where not 100. */
  depth?: number;
}

/** A SaaS site and a local plumber from the customer panel. */
export const SAAS = { domain: "content.example.com", page: "https://content.example.com/user-onboarding-checklist", search: "user onboarding checklist" };
export const LOCAL = { domain: "harborplumbing.example.com", page: "https://harborplumbing.example.com/water-heater-repair-austin", search: "water heater repair austin" };

export function weekWith(a: { domain: string; asked: readonly AskedPage[]; ranked?: readonly RankedRow[] }): StoredReport {
  const rival = { position: 1, url: "https://rotorooter.com/a", title: "Rival" };
  const section = pageQuestionsSectionOf({
    asked: a.asked.map((page) => ({
      publicationId: page.publicationId,
      liveUrl: page.liveUrl,
      question: `What should I know about ${page.search}?`,
      search: page.search,
      position: null,
      publishedAt: null,
      linked: false,
    })),
    battery: [],
    retired: [],
    selected: 0,
    ownDomain: a.domain,
    measuredAt: AT,
  });
  const pageQuestions = section && {
    ...section,
    rows: section.rows.map((row, i) => {
      const page = a.asked[i]!;
      const linked = page.linked === true;
      const cell = { kind: "answered" as const, citedDomains: [linked ? a.domain : "rotorooter.com"], namesCustomer: linked, ownUrls: linked ? [page.liveUrl] : [], ...(linked ? { named: true as const } : {}) };
      return {
        ...row,
        cell,
        engines: row.engines.map((engine) => (engine.engine === "ai_overview" ? { engine: engine.engine, cell } : engine)),
        organic: page.place === null ? [rival] : [rival, { position: page.place, url: page.liveUrl, title: "Ours" }],
        depth: page.depth ?? 100,
      };
    }),
  };
  const ranked = a.ranked ?? [];
  return reportOf({ questions: [], serps: [] }, { domain: a.domain as CanonicalDomain, pageQuestions, ownRanked: measured(Math.max(ranked.length, 1), AT), ownRankedRows: ranked });
}

/** The report as `scans.report` holds it: JSON, dates as strings. */
export function stored(report: StoredReport): unknown {
  return JSON.parse(JSON.stringify(report));
}
