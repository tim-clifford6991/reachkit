// BUILD §12 — the report mail (UI-SPEC S20), as a block list only (ADR-040).
// No stop control (`stoppable: false`): the reader asked for it once, and the footer says how to have the report taken down (REQ-002 c1).
// The report's own three counts as chips, the biggest gap, one button to the report, and the day's offer under it. An unmeasured count
// is left out, never 0.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { Measured } from "@/lib/measure/measured";
import type { ShownFactor } from "@/lib/measure/verdict";
import { LIMITING_LINES } from "@/lib/presentation/bands";
import type { SiteIssuesSection } from "@/lib/site-issues/types";
import { issueRows } from "../../blocks/site-issues";
import { offerLine } from "../first-page";
import type { MailBlock, StatRow } from "../../blocks/types";

const SUBJECT = "mail.report.subject" satisfies CopyKey;
const SUBJECT_UNMEASURED = "mail.report.subject.unmeasured" satisfies CopyKey;
const PILL = "free-page.badge" satisfies CopyKey;
const HEADING = "report.title" satisfies CopyKey;
const INTRO = "mail.report.intro" satisfies CopyKey;
const PREHEADER = "mail.report.preheader" satisfies CopyKey;
const NEXT = "mail.report.next" satisfies CopyKey;
const ACTION = "mail.report.action" satisfies CopyKey;
const SCORE = "verdict.score.label" satisfies CopyKey;
const SCORE_OF = "verdict.score.of" satisfies CopyKey;
const GOOGLE = "report.count.google" satisfies CopyKey;
const AI = "report.count.ai" satisfies CopyKey;
const COUNT_OF = "report.count.of" satisfies CopyKey;
const REASON = "mail.reason.report" satisfies CopyKey;

export interface ReportMail {
  readonly subject: CopyKey;
  readonly subjectVars: Readonly<Record<string, string | number>>;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
  readonly reason: CopyKey;
  readonly reasonVars: Readonly<Record<string, string | number>>;
}

/** One of the report's counts: `n` of the searches it was read on; `null` where none was, as the report draws no chip then. */
export type ReportCount = { readonly n: number; readonly of: number } | null;

/** The report's own figures at the moment it is mailed. */
export interface ReportFacts {
  readonly domain: string;
  readonly score: Measured<number>;
  /** The band word's key, or `null` without a score, so an unmeasured verdict names no band. */
  readonly band: CopyKey | null;
  readonly google: ReportCount;
  readonly ai: ReportCount;
  /** The bar holding the score down, or `null` without a score: an unmeasured verdict names no gap. */
  readonly limiting: ShownFactor | null;
}

/** A count as a chip, or `null` where the report draws none. */
function countChip(label: CopyKey, count: ReportCount, at: Date): StatRow | null {
  if (count === null) return null;
  return { label, value: { kind: count.n === 0 ? "zero" : "measured", value: count.n, at }, format: "integer", note: { text: COUNT_OF, vars: { total: String(count.of) } } };
}

export function buildReport(a: {
  facts: ReportFacts;
  href: string;
  /** `removal.address`, read by the caller so this template holds no second copy (REQ-002 c1). */
  removalAddress: string;
  /** SPEC §9: the report's stored checks; absent or `null` gives no rows, never nine zeros. */
  issues?: SiteIssuesSection | null;
  /** Whether the report offers a free page, so the mail promises one only then. */
  freePage: boolean;
  /** When it is sent, which decides the price it offers. */
  at?: Date;
}): ReportMail {
  const { facts } = a;
  const at = a.at ?? new Date();
  const issues = issueRows(a.issues ?? null);
  // §2.5 refuses a number without its word, so the band rides under the score. A chip left out leaves no cell; none leaves no block.
  const chips = [
    facts.score.kind === "unmeasured" ? null : ({ label: SCORE, value: facts.score, format: "integer", note: { text: SCORE_OF }, ...(facts.band === null ? {} : { detail: [{ text: facts.band }] }) } satisfies StatRow),
    countChip(GOOGLE, facts.google, at),
    countChip(AI, facts.ai, at),
  ].filter((chip) => chip !== null);
  const score = facts.score.kind === "unmeasured" || facts.band === null ? null : { score: facts.score.value, band: copy(facts.band) };
  return {
    subject: score === null ? SUBJECT_UNMEASURED : SUBJECT,
    subjectVars: { domain: facts.domain, ...score },
    preheader: PREHEADER,
    reason: REASON,
    reasonVars: { address: a.removalAddress },
    blocks: [
      { block: "pill", text: PILL },
      { block: "heading", level: 1, text: HEADING },
      { block: "paragraph", text: INTRO, vars: { domain: facts.domain } },
      ...(chips.length === 0 ? [] : [{ block: "stats", shape: "tiles", items: chips } as const]),
      ...(facts.limiting === null
        ? []
        : [{ block: "paragraph", tone: "quiet", text: LIMITING_LINES[facts.limiting].title, more: [{ text: LIMITING_LINES[facts.limiting].line }] } as const]),
      // SPEC §9: the counted faults, titled as their cards. No fault, no block.
      ...(issues.length === 0 ? [] : [{ block: "facts", items: issues } as const]),
      ...(a.freePage ? [{ block: "paragraph", text: NEXT } as const] : []),
      { block: "action", label: ACTION, href: a.href },
      // The offer under the one button: the sale's band while one runs, then the day's price.
      { block: "offerBand", at },
      offerLine(at),
    ],
  };
}
