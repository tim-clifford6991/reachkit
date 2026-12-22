// BUILD §12 — the report mail (UI-SPEC S20), as a block list only (ADR-040).
// No stop control (`stoppable: false`): the reader asked for it once, and the footer says how to have the report taken down (REQ-002 c1).
// What the reader's own report found: the competitor AI links most, the first-page count, the searches no page answers, and one button.
// A part the report did not measure is left out, never 0, and the preview line repeats only what the body says.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { measured, type Measured } from "@/lib/measure/measured";
import type { SiteIssuesSection } from "@/lib/site-issues/types";
import { issueRows } from "../../blocks/site-issues";
import type { CopyVars, ListRow, MailBlock } from "../../blocks/types";

const SUBJECT = "mail.report.subject" satisfies CopyKey;
const SUBJECT_LED = "mail.report.subject.led" satisfies CopyKey;
const SUBJECT_SCORED = "mail.report.subject.scored" satisfies CopyKey;
const SUBJECT_UNMEASURED = "mail.report.subject.unmeasured" satisfies CopyKey;
const PREHEADER = "mail.report.preheader" satisfies CopyKey;
const PREHEADER_PAGE = "mail.report.preheader.page" satisfies CopyKey;
const HEADING = "report.title" satisfies CopyKey;
const HEADING_RIVAL = "mail.note.rival.heading" satisfies CopyKey;
const INTRO = "mail.report.intro" satisfies CopyKey;
const GOOGLE = "mail.report.google" satisfies CopyKey;
const LINKS = "mail.report.links" satisfies CopyKey;
const LINKS_ONCE = "mail.report.links.once" satisfies CopyKey;
const MISSING = "mail.report.missing" satisfies CopyKey;
const MISSING_ONE = "mail.report.missing.one" satisfies CopyKey;
const ROW = "mail.report.missing.row" satisfies CopyKey;
const ROW_UNMEASURED = "mail.weekly.next.item" satisfies CopyKey;
const PAGE = "mail.report.page" satisfies CopyKey;
const ACTION = "mail.report.action" satisfies CopyKey;
const REASON = "mail.reason.report" satisfies CopyKey;

/** The missing searches the mail names; the report lists them all. */
const ROWS = 3;

export interface ReportMail {
  readonly subject: CopyKey;
  readonly subjectVars: CopyVars;
  readonly preheader: CopyKey;
  readonly preheaderVars: CopyVars;
  readonly blocks: readonly MailBlock[];
  readonly reason: CopyKey;
  readonly reasonVars: CopyVars;
}

/** The report's own figures at the moment it is mailed. */
export interface ReportFacts {
  readonly domain: string;
  readonly score: Measured<number>;
  /** The band word's key, or `null` without a score, so an unmeasured verdict names no band. */
  readonly band: CopyKey | null;
  /** The searches with the site on Google's first page, of those checked; `null` where too few were read to count. */
  readonly google: { readonly n: number; readonly of: number } | null;
  /** The competitor Google's AI answers link most, and the answers linking each; `null` where none leads the site.
   *  `siteUnseen`: the site is on no first page and in no AI answer, so "not you" is true. */
  readonly rival: { readonly domain: string; readonly links: number; readonly ownLinks: number; readonly siteUnseen: boolean } | null;
  /** The searches no page of the site answers, in the report's order. */
  readonly missing: readonly { readonly search: string; readonly volume: number | null }[];
  /** The search the free page answers, or `null` where none is coming. */
  readonly freeSearch: string | null;
}

function missingRow(row: ReportFacts["missing"][number]): ListRow {
  return row.volume === null || row.volume <= 0
    ? { label: ROW_UNMEASURED, vars: { search: row.search } }
    : { label: ROW, vars: { search: row.search, volume: row.volume.toLocaleString("en-US") } };
}

export function buildReport(a: {
  facts: ReportFacts;
  href: string;
  /** `removal.address`, read by the caller so this template holds no second copy (REQ-002 c1). */
  removalAddress: string;
  /** SPEC §9: the report's stored checks; absent or `null` gives no rows, never nine zeros. */
  issues?: SiteIssuesSection | null;
}): ReportMail {
  const { domain, score, band, google, rival, freeSearch } = a.facts;
  const issues = issueRows(a.issues ?? null);
  const missing = a.facts.missing.slice(0, ROWS).map(missingRow);
  const scored = score.kind === "unmeasured" || band === null ? null : { score: score.value, band: copy(band) };
  // One line is both the preview and the body's opening: the count, or that the report is ready where nothing was counted.
  const opening: { text: CopyKey; vars: CopyVars } = google === null ? { text: INTRO, vars: { domain } } : { text: GOOGLE, vars: { top10: google.n, searches: google.of } };
  return {
    subject: rival !== null ? (rival.siteUnseen ? SUBJECT : SUBJECT_LED) : scored === null ? SUBJECT_UNMEASURED : SUBJECT_SCORED,
    subjectVars: rival !== null ? { domain, competitor: rival.domain } : { domain, ...scored },
    preheader: google === null ? INTRO : freeSearch === null ? PREHEADER : PREHEADER_PAGE,
    preheaderVars: opening.vars,
    reason: REASON,
    reasonVars: { address: a.removalAddress },
    blocks: [
      rival === null ? { block: "heading", level: 1, text: HEADING } : { block: "heading", level: 1, text: HEADING_RIVAL, vars: { competitor: rival.domain } },
      { block: "paragraph", ...opening },
      ...(rival === null
        ? []
        : [{ block: "paragraph", text: rival.ownLinks === 1 ? LINKS_ONCE : LINKS, vars: { competitor: rival.domain, links: rival.links, ownLinks: rival.ownLinks } } as const]),
      // SPEC §9: the counted faults, titled as their cards, before the searches so the two ruled lists never run together.
      ...(issues.length === 0 ? [] : [{ block: "facts", items: issues } as const]),
      ...(missing.length === 0
        ? []
        : [
            { block: "paragraph", text: missing.length === 1 ? MISSING_ONE : MISSING } as const,
            { block: "list", items: measured(missing, score.at), emptyLine: MISSING } as const,
          ]),
      ...(freeSearch === null ? [] : [{ block: "paragraph", text: PAGE, vars: { search: freeSearch } } as const]),
      { block: "action", label: ACTION, href: a.href },
    ],
  };
}
