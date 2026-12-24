// SPEC §2 — who gets the buyers: the first screen's three counts, and the competitor table below it.
//
// Every count is over the searches it was read on and drawn only where that is above zero, so nothing measured is never a zero and there
// is no "0 of 0". The AI counts are over the searches Google answered with AI, never over all of them.
import { Fragment } from "react";
import type React from "react";
import { copy } from "@/lib/presentation/copy";
import { dash, Num, SLOT } from "../_address/measured";
import { linked, linkedMost, ownLinks } from "@/lib/scan/buyers";
import type { AiAnswersSection, PresenceSection } from "@/lib/scan/report";

const DOT = ".";

/** One count: the figure, "of" its searches, and what it counts. A domain takes its own full row and breaks only after a dot, so it reads whole. */
function Count(p: { n: number; of: number; label: string; domain?: string }): React.JSX.Element {
  const [before = "", after = ""] = p.label.split(SLOT);
  return (
    <li className={`rounded-box bg-base-200 flex min-w-0 flex-col gap-0.5 px-3 py-2 ${p.domain === undefined ? "flex-1" : "basis-full"}`}>
      <p className="flex items-baseline gap-1.5">
        <span className="text-3xl leading-none">
          <Num figure>{p.n}</Num>
        </span>
        <span className="text-base-content/70 text-sm">{copy("report.count.of", { total: String(p.of) })}</span>
      </p>
      <p className="text-xs font-semibold">
        {p.domain === undefined ? p.label : (
          <>
            {before}
            <span className="block font-mono wrap-anywhere">
              {p.domain.split(DOT).map((part, i) => (
                <Fragment key={i}>
                  {i === 0 ? null : <>{DOT}<wbr /></>}
                  {part}
                </Fragment>
              ))}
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
    <ul className="flex flex-wrap gap-2 md:col-span-full xl:col-span-1 xl:w-md" data-testid="report-counts">
      {google === null ? null : <Count n={google.you.top10Count} of={google.measuredSearches} label={copy("report.count.google")} />}
      {answered === null ? null : <Count n={answered.customerCitations} of={answered.answeredSearches} label={copy("report.count.ai")} />}
      {answered === null || rival === null ? null : (
        <Count n={rival.count} of={answered.answeredSearches} label={copy("report.count.rival", { competitor: SLOT })} domain={rival.domain} />
      )}
    </ul>
  );
}

/** One figure "n of N" over its bar; a competitor one part never read is the dash, never a zero. */
function Share(p: { n: number | null; of: number }): React.JSX.Element {
  if (p.n === null) return <Num unmeasured>{dash()}</Num>;
  return (
    <span className="flex min-w-0 flex-col gap-1 text-sm">
      <span>
        <Num>{String(p.n)}</Num> {copy("report.count.of", { total: String(p.of) })}
      </span>
      <progress aria-hidden className="progress progress-primary w-full" value={p.n} max={p.of} />
    </span>
  );
}

/** A row per competitor and the site's own last, tinted: Google's first page and the AI answers that link each, over the same
 *  searches as the strip's counts; an answer that only names one is not a link. A column is drawn only where its part counted over more than 0 searches. */
export function BuyersTable(p: { ai: AiAnswersSection | null; presence: PresenceSection | null }): React.JSX.Element | null {
  const google = p.presence !== null && p.presence.measuredSearches > 0 ? p.presence : null;
  const ai = p.ai !== null && p.ai.answeredSearches > 0 ? p.ai : null;
  if (google === null && ai === null) return null;
  const rivals = [...new Set([...(google?.rivals ?? []), ...(ai?.rivals ?? [])].map((rival) => rival.domain))];
  const rows = [
    ...rivals.map((domain) => {
      const answers = ai?.rivals.find((rival) => rival.domain === domain);
      return { domain, you: false, google: google?.rivals.find((rival) => rival.domain === domain)?.top10Count ?? null, ai: answers === undefined ? null : linked(answers.cells) };
    }),
    { domain: google?.you.domain ?? ai?.ownDomain ?? "", you: true, google: google?.you.top10Count ?? null, ai: ai === null ? null : ownLinks(ai) },
  ];
  return (
    <div className="card card-border bg-base-100 col-span-full min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-labelledby="buyers-h" data-testid="report-buyers-table">
      <table className="table table-sm">
        {/* Says what the Google column's N counts; the AI column's is said under the table. */}
        {google === null ? null : (
          <caption className="text-base-content/70 caption-bottom px-4 py-2 text-start text-sm">{copy("presence.source", { measured: String(google.measuredSearches) })}</caption>
        )}
        <thead className="text-base-content/70">
          <tr>
            <td />
            {google === null ? null : <th scope="col" className="whitespace-normal">{copy("report.count.google")}</th>}
            {ai === null ? null : <th scope="col" className="whitespace-normal">{copy("report.table.ai")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.you ? "you" : "rival"}-${row.domain}`} className={row.you ? "bg-(--accent-bg)" : undefined}>
              <th scope="row" className="min-w-28 font-normal">
                {row.you ? <span className="text-primary block font-bold">{copy("report.you")}</span> : null}
                <span className="font-mono text-xs break-all">{row.domain}</span>
              </th>
              {google === null ? null : (
                <td className="w-2/5">
                  <Share n={row.google} of={google.measuredSearches} />
                </td>
              )}
              {ai === null ? null : (
                <td className="w-2/5">
                  <Share n={row.ai} of={ai.answeredSearches} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BuyersSection(p: { children: React.ReactNode }): React.JSX.Element {
  return (
    <section id="buyers" aria-labelledby="buyers-h" className="col-span-full grid grid-cols-subgrid gap-y-5">
      <h2 id="buyers-h" className="col-span-full text-xl font-bold">
        {copy("report.buyers.title")}
      </h2>
      {p.children}
    </section>
  );
}
