// BUILD §4.1 module 3 — the problem cards, and the eight quick checks
//
// Board `R12-2-Report` (#1068): the costliest problems are equal-height
// clickable cards — icon, count, title, one-line cause, badges, a *show me*
// link — and the eight checks are one two-column list. Rendered from
// `model.ts`'s three-tuple and `checks.ts`'s cards and from nothing else, so
// this file cannot reach a report field the model did not hand it.
//
// daisyUI in the route (DESIGN rule 1): `card`, `badge`, `status`, `list`.
// The tone rides beside the word and never instead of it.
//
// Only what the scan measured and found is listed: an unmeasured count is
// never a fix. The robots lines sit behind the card's link, in the method
// section (`method.tsx`).
import type React from "react";
import { ArrowRight, FileText, Lock, type LucideIcon } from "lucide-react";
import { ARROW_NUDGE, CARD_LIFT } from "@/ui/lift";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { SEVERITY } from "@/lib/presentation/bands";
import { dash, MeasuredNum } from "../_address/measured";
import type { Measured } from "@/lib/measure/measured";
import { SEVERITY_INDEX, type ProblemCard, type ProblemName, type Severity } from "./model";
import type { CheckCard } from "./checks";
import { CopyLines } from "./copy-lines";
import { typeWords } from "@/lib/business/identity";

/** Red only for the customer's own problem being shown to them — which is
 *  exactly what a `high` severity is. */
const SEVERITY_BADGE: Readonly<Record<Severity, string>> = Object.freeze({
  low: "badge-success",
  mid: "badge-warning",
  high: "badge-error",
});

function SeverityBadge(p: { severity: Measured<Severity> }): React.JSX.Element {
  const { severity } = p;
  if (severity.kind === "unmeasured") {
    return <span className="badge badge-ghost">{dash()}</span>;
  }
  const level = severity.value;
  return (
    <span className={`badge ${SEVERITY_BADGE[level]}`}>
      {copy(SEVERITY[SEVERITY_INDEX[level]])}
    </span>
  );
}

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

/** Where each card's link goes, and what it says. `method-…` is the
 *  content of that problem's method section, so following it opens the
 *  collapse it sits in; `first-page` is the free page card. */
export const METHOD_ANCHOR: Readonly<Record<ProblemName, string>> = Object.freeze({
  blocked_readers: "method-blocked-readers",
  missing_pages: "method-missing-pages",
});
export const FIRST_PAGE_ANCHOR = "first-page";

const PROBLEM_ICON: Readonly<Record<ProblemName, LucideIcon>> = Object.freeze({
  blocked_readers: Lock,
  missing_pages: FileText,
});

const PROBLEM_CAUSE: Readonly<Record<ProblemName, CopyKey>> = Object.freeze({
  blocked_readers: "problem.blocked-readers.cause",
  missing_pages: "problem.missing-pages.cause",
});

/** The icon tile takes the severity's tone; unmeasured is quiet. */
const ICON_TONE: Readonly<Record<Severity, string>> = Object.freeze({
  low: "bg-success/10 text-success",
  mid: "bg-warning/10 text-warning",
  high: "bg-error/10 text-error",
});

/** The card's link: the robots lines where the paste arm has any, the free page for
 *  the pages ReachKit writes when there is one, and the method otherwise. */
function linkOf(card: ProblemCard, firstPage: boolean): { href: string; label: CopyKey } {
  if (card.fix.kind === "paste" && card.fix.lines.length > 0) return { href: `#${METHOD_ANCHOR[card.problem]}`, label: "problem.show.lines" };
  if (card.fix.kind === "we_write" && firstPage) return { href: `#${FIRST_PAGE_ANCHOR}`, label: "problem.show.first-page" };
  return { href: `#${METHOD_ANCHOR[card.problem]}`, label: "problem.show.method" };
}

function ProblemCardView(p: { card: ProblemCard; firstPage: boolean }): React.JSX.Element {
  const { card } = p;
  const Icon = PROBLEM_ICON[card.problem];
  const tone = card.severity.kind === "unmeasured" ? "bg-base-200 text-base-content/70" : ICON_TONE[card.severity.value];
  const link = linkOf(card, p.firstPage);
  return (
    // A row of Site fixes, as the board draws them: the section is the module, each problem one of its rows.
    <li className={`card bg-base-100 shadow-(--shadow-card) h-full min-w-0 ${CARD_LIFT}`}>
      <a href={link.href} className="card-body rounded-box gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <span className={`rounded-field grid size-9 place-items-center ${tone}`}>
            <Icon size={18} strokeWidth={1.75} aria-hidden />
          </span>
          <span className="text-3xl leading-none">
            <MeasuredNum value={card.count} what={copy(card.title)} figure />
          </span>
        </div>
        <h3 className="text-base font-semibold">{copy(card.title)}</h3>
        {problemFailed(card) ? <p className="text-base-content/70 text-sm">{copy(PROBLEM_CAUSE[card.problem])}</p> : null}
        <div className="mt-auto flex flex-wrap gap-2">
          <SeverityBadge severity={card.severity} />
          {problemFailed(card) ? <span className="badge badge-soft badge-primary">{copy(card.doer)}</span> : null}
        </div>
        <span className="text-primary flex items-center gap-1 text-sm font-semibold">
          {copy(link.label)}
          <ArrowRight size={16} strokeWidth={1.75} aria-hidden className={ARROW_NUDGE} />
        </span>
      </a>
    </li>
  );
}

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

/** In `PROBLEM_ORDER`, stretched to one height. The props are the cards
 *  and whether the report has a first page to point at; there is no field
 *  here that could hold a page, a title or a URL, so "neither lists nor
 *  previews the pages themselves" holds by construction. */
export function ProblemCards(p: {
  cards: readonly ProblemCard[];
  firstPage?: boolean;
}): React.JSX.Element | null {
  return p.cards.length === 0 ? null : (
    <ol role="list" className="grid list-none grid-cols-1 gap-4 lg:grid-cols-3">
      {p.cards.map((card) => (
        <ProblemCardView key={card.problem} card={card} firstPage={p.firstPage === true} />
      ))}
    </ol>
  );
}

/** A check's dot: its severity's tone, said to a screen reader by the row. */
const STATUS_TONE: Readonly<Record<Severity, string>> = Object.freeze({
  low: "status-success",
  mid: "status-warning",
  high: "status-error",
});

/** One of SPEC §9's checks that found something: its count, its severity's
 *  dot and who does the work; where the row is too narrow for the name and
 *  the badge, the badge takes the next line. A check with lines to paste
 *  opens them under its row. */
function CheckRow(p: { card: CheckCard }): React.JSX.Element {
  const { card } = p;
  const title = copy(card.title);
  const { fix, reading } = card;
  const severity = reading?.severity.kind === "unmeasured" ? null : (reading?.severity.value ?? null);
  const tone = severity === null ? "" : STATUS_TONE[severity];
  // What the dot says, for a reader that cannot see its colour.
  const said = severity === null ? undefined : copy(SEVERITY[SEVERITY_INDEX[severity]]);
  const identity = card.identity;
  // A reading that was not measured says nothing: never "none", never "missing".
  const identityLine =
    identity?.kind === "found"
      ? copy("check.identity.found", { type: typeWords(identity.type) })
      : identity?.kind === "none"
        ? copy("check.identity.none")
        : null;
  const row = (
    <>
      <span className={`status status-lg shrink-0 ${tone}`}>
        {said === undefined ? null : <span className="sr-only">{said}</span>}
      </span>
      <span className="flex flex-1 flex-wrap items-baseline gap-x-2 text-sm font-medium">
        <span>{title}</span>
        {reading === null ? null : (
          <span className="text-base-content/70">
            <MeasuredNum value={reading.count} what={title} />
          </span>
        )}
        {identityLine === null ? null : (
          <span className="text-base-content/70 basis-full text-xs font-normal" data-identity={identity?.kind}>
            {identityLine}
          </span>
        )}
      </span>
      <span className="badge badge-soft badge-primary badge-sm ml-auto shrink-0">{copy(card.doer)}</span>
    </>
  );
  return (
    <li className="border-base-200 border-b py-3 last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0" data-check={card.check}>
      {fix.kind === "paste" ? (
        <details>
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden">
            {row}
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <PasteBlock lines={fix.lines} />
          </div>
        </details>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{row}</div>
      )}
    </li>
  );
}

export function CheckCards(p: { cards: readonly CheckCard[]; notRun: string | null }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      {p.cards.length === 0 ? null : (
        <section className="card bg-base-100 shadow-(--shadow-card)">
          <ul className="grid grid-cols-1 gap-x-10 px-5 py-2 md:grid-cols-2">
            {p.cards.map((card) => (
              <CheckRow key={card.check} card={card} />
            ))}
          </ul>
        </section>
      )}
      <p className="text-base-content/70 flex flex-wrap gap-x-1 text-xs">
        {p.notRun === null ? null : <span>{p.notRun}</span>}
        <a href="#method" className="link link-primary font-semibold">
          {copy("method.title")}
        </a>
      </p>
    </div>
  );
}
