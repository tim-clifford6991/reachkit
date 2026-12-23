// SPEC §2 — what Google's AI answers said, under the competitor table: one answer quoted as written, and closed beneath it the
// questions asked. The figures are the table's (`buyers.tsx`); question wording reaches this file only through `renderQuestion`.
import type React from "react";
import { LinkSummary } from "../_address/link-summary";
import { copy } from "@/lib/presentation/copy";
import { SCORE_ESTIMATE } from "@/lib/config/constants";
import { namesOrLinks } from "@/lib/measure/drivers";
import { renderQuestion } from "@/lib/presentation/generated";
import { writePageDate } from "@/lib/publish/render/byline";
import { escapeRegExp } from "@/lib/regexp";
import type { AiAnswersSection, AnswerCell, StoredQuestion, StoredReport } from "@/lib/scan/report";
import type { CanonicalDomain } from "@/lib/scan/domain";
import type { RetryPart } from "@/lib/scan/retry";
import { MonoIn, Num, SLOT } from "../_address/measured";
import { RetryPartControl } from "../_address/retry-part";
import { retryPartWords } from "../_address/words";
import { aiFigureOf, answerQuoteOf } from "@/lib/scan/sections";

/** Which part this retry re-runs. A bound handle, not an inline
 *  attribute: the string-literal sweep (REQ-093 c1) reads every JSX
 *  attribute string, and a handle that looks like a sentence to a sweep is
 *  a handle that will be flagged by it.*/
const AI_ANSWERS_PART: RetryPart = "ai_answers";

/** Issue 715: the reuse date as `report-view.tsx` writes the measurement
 *  date, "2 Sep 2026". Written here rather than threaded down from
 *  there because it is a *different* date — the report has one measurement
 *  date and any number of reuse dates — and a second parameter on this card
 *  called `on` beside `measuredOn` would be two dates a caller could swap.
 *  A stored value that is not an instant renders as itself rather than as
 *  `Invalid Date`: the member is the ledger's, and a screen does not get to
 *  decide that a report is unreadable. */
function formatReusedOn(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? iso
    : writePageDate(at, "UTC");
}

/** The quote inside its quotation marks, the names its answer set in bold drawn bold. */
function Quoted(p: { sentence: string; text: string; bold: readonly string[] }): React.JSX.Element {
  const [open = "", close = ""] = p.sentence.split(SLOT);
  const names = p.bold.length === 0 ? null : new RegExp(`(${p.bold.map(escapeRegExp).join("|")})`);
  const parts = names === null ? [p.text] : p.text.split(names);
  return (
    <>
      {open}
      {parts.map((part, i) => (p.bold.includes(part) ? <strong key={i}>{part}</strong> : part))}
      {close}
    </>
  );
}

/** One question: its number, the wording through `renderQuestion`, the
 *  `not you` badge where the answer did not name the customer, and the mono
 *  provenance line. */
function QuestionRow(p: { row: { question: StoredQuestion; cell: AnswerCell } }): React.JSX.Element {
  const { question, cell } = p.row;
  const namesCustomer = cell.kind === "answered" && namesOrLinks(cell);
  // The brands the AI answer named, from the cell that measured them
  // (#103). A question whose answer named nobody names none.
  const namedBrands = cell.kind === "answered" ? cell.citedDomains : [];
  const [wording, provenance] = renderQuestion({
    wording: question.wording,
    provenance: copy("ai-answers.question.provenance", {
      search: question.search,
      brands: namedBrands.join(", "),
    }),
  });

  return (
    <li className="border-base-300 flex flex-col gap-1 border-b py-2 last:border-b-0">
      <div className="flex items-start gap-2 text-sm">
        <span className="text-base-content/70">
          <Num>{String(question.n)}</Num>
        </span>
        <span className="min-w-0 flex-1">{wording.text}</span>
        {/* Issue 869: an unmeasured cell is not a miss, so it takes the ghost badge; red is for the customer's own problem. */}
        {cell.kind === "unmeasured" ? (
          <span className="badge badge-ghost badge-sm">{copy("ai-answers.engine.not-measured")}</span>
        ) : cell.kind === "no_answer" ? (
          <span className="badge badge-ghost badge-sm">{copy("ai-answers.question.no-answer")}</span>
        ) : namesCustomer ? null : (
          <span className="badge badge-error badge-sm">{copy("ai-answers.question.not-you")}</span>
        )}
      </div>
      <p className="text-base-content/70 text-xs">
        <Num phrase>{provenance.text}</Num>
      </p>
    </li>
  );
}

function QuestionRows(p: { rows: AiAnswersSection["rows"] }): React.JSX.Element {
  return (
    <ul className="flex flex-col">
      {p.rows.map((row) => (
        <QuestionRow key={row.question.n} row={row} />
      ))}
    </ul>
  );
}

export function AiAnswersDetail(p: {
  section: AiAnswersSection;
  /** The SERPs the answers were counted over, in question order, for the one answer quoted. */
  serps: StoredReport["serps"];
  /** The language the report measured in, where the quote's sentence is cut. */
  language?: string;
}): React.JSX.Element {
  const { section } = p;
  // Issue 1309: the list holds every question the pass found, and the pass may have measured fewer; the heading then says both counts.
  const total = String(section.rows.length);
  const measured = String(section.measuredSearches);
  const partial = section.measuredSearches < section.rows.length;
  const quote = answerQuoteOf(section, p.serps, p.language);
  const figure = aiFigureOf(section);
  // Too few reads to say AI doesn't answer: it says nothing was measured, as Google's does.
  if (figure === null && section.measuredSearches < SCORE_ESTIMATE.noneMinReads) {
    return <p className="text-base-content/70 min-w-0 text-sm">{copy("report.ai.unmeasured")}</p>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="ai-answers">
      {figure === null ? <p className="font-semibold">{copy("ai-answers.finding.unanswered")}</p> : null}
      <p className="text-base-content/70 text-sm">{copy("ai-answers.source", { total: measured, answered: String(section.answeredSearches) })}</p>
      {/* SPEC §2: a correction reuses the AI answers already read, and says so — only then. */}
      {section.coverage === "cached_only" ? <p className="text-base-content/70 text-xs">{copy("ai-answers.coverage.cached-only")}</p> : null}
      {section.reusedFrom === null ? null : (
        <p className="text-base-content/70 text-xs" data-testid="ai-answers-reused-from">
          <Num phrase>{copy("ai-answers.reused-from", { date: formatReusedOn(section.reusedFrom) })}</Num>
        </p>
      )}
      {quote === null ? null : (
        <figure className="rounded-box flex flex-col gap-1 bg-base-200 px-3.5 py-3" data-testid="ai-answers-quote">
          <figcaption className="text-base-content/70 text-xs">
            <MonoIn sentence={copy("report.ai.quote", { search: SLOT })} value={quote.search} />
          </figcaption>
          <blockquote className="text-sm">
            <Quoted sentence={copy("report.ai.quote.said", { quote: SLOT })} text={quote.text} bold={quote.bold} />
          </blockquote>
        </figure>
      )}
      {/* SPEC §2 (owner, 2026-10-07, issue 1328): the questions open from their own name, in a `details` that opens with no script. */}
      <details className="group border-base-300 border-t pt-2" data-testid="ai-answers-questions">
        <LinkSummary>{partial ? copy("ai-answers.questions.title.partial", { total, measured }) : copy("report.ai.asked", { total })}</LinkSummary>
        <div className="hidden min-w-0 flex-col gap-4 pt-2 group-open:flex">
          <p className="text-base-content/70 text-xs">
            {copy(partial ? "ai-answers.questions.measured.partial" : "ai-answers.questions.measured", { measured, total })}
          </p>
          <QuestionRows rows={section.rows} />
        </div>
      </details>
    </div>
  );
}

/** REQ-004 c10/c11: a part that could not be produced is one written line, and the rest of the report stays usable. */
export function AiAnswersAbsent(p: { cutOff?: boolean; domain?: CanonicalDomain } = {}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <p className="text-sm">{copy("ai-answers.absent")}</p>
      {/* Only a part the pass's ceiling cut off is offered again here; any other re-scan is the report's one control (SPEC §1). */}
      {p.cutOff === true && p.domain !== undefined ? <RetryPartControl domain={p.domain} part={AI_ANSWERS_PART} words={retryPartWords()} /> : null}
    </div>
  );
}
