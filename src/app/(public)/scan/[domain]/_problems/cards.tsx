// SPEC §2 *Site Fixes* — what the scan measured and found, as rows of the first screen's list: a found problem first, then the checks
// that found something, each with its severity dot, count and who does the work; lines to paste open under their row. Rendered from
// `model.ts`'s problems and `checks.ts`'s checks only. The tone rides beside the word and never instead of it.
import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { SEVERITY } from "@/lib/presentation/bands";
import { MeasuredNum } from "../_address/measured";
import type { Measured } from "@/lib/measure/measured";
import { SEVERITY_INDEX, type ProblemCard, type ProblemName, type Severity } from "./model";
import type { CheckCard } from "./checks";
import { CopyLines } from "./copy-lines";
import { typeWords } from "@/lib/business/identity";

export function PasteBlock(p: { lines: readonly string[] }): React.JSX.Element {
  return (
    <>
      <pre className="bg-base-200 rounded-box min-w-0 overflow-x-auto p-3 text-xs">
        <code className="num">{p.lines.join("\n")}</code>
      </pre>
      <div className="card-actions">
        <CopyLines lines={p.lines} label={copy("problem.paste.label")} />
      </div>
    </>
  );
}

/** `method-…` is the content of that problem's method section, so a link to it opens the collapse it sits in; `first-page` is the
 *  free page card. */
export const METHOD_ANCHOR: Readonly<Record<ProblemName, string>> = Object.freeze({
  blocked_readers: "method-blocked-readers",
  missing_pages: "method-missing-pages",
});
export const FIRST_PAGE_ANCHOR = "first-page";

const PROBLEM_CAUSE: Readonly<Record<ProblemName, CopyKey>> = Object.freeze({
  blocked_readers: "problem.blocked-readers.cause",
  missing_pages: "problem.missing-pages.cause",
});

/** A problem the scan measured and found: the only kind that carries a fix. */
export function problemFailed(card: ProblemCard): boolean {
  return card.fix.kind === "paste" || card.fix.kind === "we_write";
}

/** A check the scan ran and found something to fix. */
function checkFailed(card: CheckCard): boolean {
  return card.fix.kind === "paste" || card.fix.kind === "doer_only";
}

/** What Site fixes lists: only what the scan measured and found, and its sub-line naming only the halves
 *  that list something. With nothing listed, the line counts what ran and passed; `null` only where nothing
 *  ran at all. The checks that could not run are one line, `notRun`. */
export function fixesOf(
  all: readonly ProblemCard[],
  allChecks: readonly CheckCard[]
): { cards: readonly ProblemCard[]; checks: readonly CheckCard[]; line: string | null; notRun: string | null } {
  const cards = all.filter(problemFailed);
  const checks = allChecks.filter(checkFailed);
  const [problems, quick] = [String(cards.length), String(checks.length)];
  const passed = [...all, ...allChecks].filter((card) => card.fix.kind === "none_needed").length;
  const one = checks.length === 1;
  const line =
    cards.length === 0 && checks.length === 0
      ? passed === 0
        ? null
        : passed === 1
          ? copy("problem.section.none.one")
          : copy("problem.section.none", { n: String(passed) })
      : checks.length === 0
        ? copy("problem.section.sub.problems", { problems })
        : cards.length === 0
          ? copy(one ? "problem.section.sub.checks.one" : "problem.section.sub.checks", { checks: quick })
          : copy(one ? "problem.section.sub.one-check" : "problem.section.sub", { problems, checks: quick });
  const unrun = allChecks.filter((card) => card.fix.kind === "not_run" || card.fix.kind === "unknown");
  const names = unrun.map((card) => copy(card.title)).join(", ");
  const notRun =
    unrun.length === 0
      ? null
      : unrun.length === 1
        ? copy("check.not-run.line.one", { names })
        : copy("check.not-run.line", { n: String(unrun.length), names });
  return { cards, checks, line, notRun };
}

/** A check's dot: its severity's tone, said to a screen reader by the row. */
const STATUS_TONE: Readonly<Record<Severity, string>> = Object.freeze({
  low: "status-success",
  mid: "status-warning",
  high: "status-error",
});

/** What a check's identity reading says; one not measured says nothing, never "none". */
function identityLine(card: CheckCard): string | null {
  if (card.identity?.kind === "found") return copy("check.identity.found", { type: typeWords(card.identity.type) });
  return card.identity?.kind === "none" ? copy("check.identity.none") : null;
}

type Row = { key: string; title: string; count: Measured<number> | null; severity: Measured<Severity> | null; doer: CopyKey; note: string | null; lines: readonly string[] };

function FixRow(p: { row: Row; open: boolean }): React.JSX.Element {
  const { row } = p;
  const severity = row.severity === null || row.severity.kind === "unmeasured" ? null : row.severity.value;
  const line = (
    <>
      <span className={`status status-lg shrink-0 ${severity === null ? "" : STATUS_TONE[severity]}`} aria-hidden />
      {/* The word, not the dot's colour alone, says the severity (WCAG 1.4.1). */}
      {severity === null ? null : <span className="text-base-content/70 shrink-0 text-xs">{copy(SEVERITY[SEVERITY_INDEX[severity]])}</span>}
      {/* A phone gives the name its own line, above the severity and who does the work. */}
      <span className="order-first flex min-w-0 basis-full flex-wrap items-baseline gap-x-2 sm:order-none sm:flex-1">
        <span className="font-semibold">{row.title}</span>
        {row.count === null ? null : (
          <span className="text-base-content/70 text-sm">
            <MeasuredNum value={row.count} what={row.title} />
          </span>
        )}
        {row.note === null ? null : <span className="text-base-content/70 basis-full text-xs">{row.note}</span>}
      </span>
      <span className="badge badge-soft badge-primary ml-auto shrink-0 font-semibold">{copy(row.doer)}</span>
    </>
  );
  return (
    <li className="border-base-300 min-w-0 border-t" data-check={row.key}>
      {row.lines.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">{line}</div>
      ) : (
        <details open={p.open} className="collapse collapse-arrow rounded-none">
          <summary className="collapse-title flex flex-wrap items-center gap-x-3 gap-y-1 py-2">{line}</summary>
          <div className="collapse-content flex min-w-0 flex-col gap-2">
            <PasteBlock lines={row.lines} />
          </div>
        </details>
      )}
    </li>
  );
}

/** How many rows with lines to paste stand open: the first one or two (DESIGN *Report order*). */
const OPEN_ROWS = 2;

/** The found problems first, then the checks that found something, with the not-run line and the method's link under them. */
export function FixRows(p: { cards: readonly ProblemCard[]; checks: readonly CheckCard[]; notRun: string | null }): React.JSX.Element {
  const rows: Row[] = [
    ...p.cards.map((card) => ({
      key: card.problem,
      title: copy(card.title),
      count: card.count,
      severity: card.severity,
      doer: card.doer,
      note: copy(PROBLEM_CAUSE[card.problem]),
      lines: card.fix.kind === "paste" ? card.fix.lines : [],
    })),
    ...p.checks.map((card) => ({
      key: card.check,
      title: copy(card.title),
      count: card.reading?.count ?? null,
      severity: card.reading?.severity ?? null,
      doer: card.doer,
      note: identityLine(card),
      lines: card.fix.kind === "paste" ? card.fix.lines : [],
    })),
  ];
  return (
    <>
      {rows.length === 0 ? null : (
        <ol role="list" className="list-none">
          {rows.map((row) => (
            <FixRow key={row.key} row={row} open={row.lines.length > 0 && rows.filter((r) => r.lines.length > 0).indexOf(row) < OPEN_ROWS} />
          ))}
        </ol>
      )}
      <p className="text-base-content/70 border-base-300 flex flex-wrap gap-x-1 border-t px-4 py-3 text-xs">
        {p.notRun === null ? null : <span>{p.notRun}</span>}
        <a href="#method" className="link link-primary font-semibold">
          {copy("method.title")}
        </a>
      </p>
    </>
  );
}
