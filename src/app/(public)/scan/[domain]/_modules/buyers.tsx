// SPEC §2 — who gets the buyers: the first screen's three counts, and each result card's one-line lead.
//
// Every count is over the searches it was read on and drawn only where that is above zero, so nothing measured is never a zero and there
// is no "0 of 0". The AI counts are over the searches Google answered with AI, never over all of them.
import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { Num, SLOT } from "../_address/measured";
import type { AiAnswersSection, AnswerCell, PresenceSection } from "@/lib/scan/report";
import type { MatrixRow } from "./ai-answers";

/** One search is one buyer's question: a competitor linked on a single one is not where buyers are sent. */
const HOLDER_MIN_SEARCHES = 2;

const linked = (cells: readonly AnswerCell[]): number => cells.filter((c) => c.kind === "answered" && c.citedDomains.length > 0).length;

/** The competitor Google's AI answers link most, where that is at least `HOLDER_MIN_SEARCHES` and more than the site; a source is never one. */
export function linkedMost(ai: AiAnswersSection): { domain: string; count: number } | null {
  let best: { domain: string; count: number } | null = null;
  for (const rival of ai.rivals) {
    const count = linked(rival.cells);
    if (count >= HOLDER_MIN_SEARCHES && count > ai.customerCitations && (best === null || count > best.count)) best = { domain: rival.domain, count };
  }
  return best;
}

/** One count: the figure, "of" its searches, and what it counts; a competitor's domain is clamped with its whole name on `title`. */
function Count(p: { n: number; of: number; label: string; domain?: string }): React.JSX.Element {
  const [before = "", after = ""] = p.label.split(SLOT);
  return (
    <li className="rounded-box bg-base-200 flex min-w-0 flex-col gap-0.5 px-3 py-2">
      <p className="flex items-baseline gap-1.5">
        <span className="text-3xl leading-none">
          <Num figure>{p.n}</Num>
        </span>
        <span className="text-base-content/70 text-sm">{copy("report.count.of", { total: String(p.of) })}</span>
      </p>
      {/* The domain takes its own line, so its clamp is the tile's width and never pushes past it. */}
      <p className="min-w-0 text-xs font-semibold">
        {p.domain === undefined ? p.label : (
          <>
            {before}
            <span className="block min-w-0 *:inline-block">
              <Num clamp={p.domain}>{p.domain}</Num>
            </span>
            {after}
          </>
        )}
      </p>
    </li>
  );
}

/** The first screen's counts: Google's first page, then the AI answers that mention the site and that link its leading competitor. */
export function BuyerCounts(p: { ai: AiAnswersSection | null; presence: PresenceSection | null }): React.JSX.Element | null {
  const { ai, presence } = p;
  const answered = ai !== null && ai.answeredSearches > 0 ? ai : null;
  const rival = answered === null ? null : linkedMost(answered);
  const google = presence !== null && presence.measuredSearches > 0 ? presence : null;
  if (answered === null && google === null) return null;
  return (
    <ul className="grid grid-cols-3 gap-2 md:col-span-full xl:col-span-1 xl:w-md" data-testid="report-counts">
      {google === null ? null : <Count n={google.you.top10Count} of={google.measuredSearches} label={copy("report.count.google")} />}
      {answered === null ? null : <Count n={answered.customerCitations} of={answered.answeredSearches} label={copy("report.count.ai")} />}
      {answered === null || rival === null ? null : (
        <Count n={rival.count} of={answered.answeredSearches} label={copy("report.count.rival", { competitor: SLOT })} domain={rival.domain} />
      )}
    </ul>
  );
}

const AI_LEAD: { leader: CopyKey; you: CopyKey } = { leader: "report.ai.waffle", you: "report.ai.waffle.you-lead" };
const GOOGLE_LEAD: { leader: CopyKey; you: CopyKey } = { leader: "report.google.waffle", you: "report.google.waffle.you-lead" };

/** A card's waffle in one sentence, naming that card's own leader: the site named most where it beats the
 *  customer, else the customer where it is named at all, else nothing. */
export function WaffleLead(p: { rows: readonly MatrixRow[]; total: number; ai?: boolean }): React.JSX.Element | null {
  const keys = p.ai === true ? AI_LEAD : GOOGLE_LEAD;
  const mine = Number(p.rows.find((row) => row.you)?.count ?? 0);
  const top = p.rows.filter((row) => !row.you).reduce<MatrixRow | undefined>((best, row) => (best === undefined || Number(row.count) > Number(best.count) ? row : best), undefined);
  const slots = { you: String(mine), total: String(p.total) };
  if (top !== undefined && Number(top.count) > mine) {
    const [before = "", after = ""] = copy(keys.leader, { ...slots, leader: SLOT, x: top.count }).split(SLOT);
    // Clamped, with the whole name on `title`: a domain has no space to wrap at.
    return (
      <p className="grow-0 text-sm" data-testid="waffle-lead">
        {before}
        <Num clamp={top.name}>{top.name}</Num>
        {after}
      </p>
    );
  }
  return mine === 0 ? null : (
    <p className="grow-0 text-sm" data-testid="waffle-lead">
      {copy(keys.you, slots)}
    </p>
  );
}

export function BuyersSection(p: { children: React.ReactNode }): React.JSX.Element {
  return (
    // A white band the screen's width, between the tinted head and the pages: the shadow paints the band, the clip keeps it to its own height.
    <section id="buyers" aria-labelledby="buyers-h" className="bg-base-100 col-span-full grid scroll-mt-20 grid-cols-subgrid gap-y-5 py-10 shadow-[0_0_0_100vmax_var(--color-base-100)] [clip-path:inset(0_-100vmax)]">
      <h2 id="buyers-h" className="col-span-full text-2xl font-bold">
        {copy("report.buyers.title")}
      </h2>
      {p.children}
    </section>
  );
}
