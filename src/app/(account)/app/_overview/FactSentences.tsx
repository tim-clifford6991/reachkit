// SPEC §7 *A fact the business changed* — one page's old and new sentence, as Overview and `/veto/{token}` both show them.
import type React from "react";
import { formatMailDayMonth } from "@/lib/mail/blocks/format";
import { copy } from "@/lib/presentation/copy";
import { localDay } from "@/lib/scan/weekly/week";
import { formatTime } from "@/lib/presentation/format";

/** When a change goes live, as its head says it. */
export const factWhen = (at: Date, zone: string): string => `${formatMailDayMonth(localDay(at, zone))}, ${formatTime(at, zone)}`;

export function FactSentences(p: { before: string; after: string; live?: boolean }): React.JSX.Element | null {
  if (p.before === "") return null;
  const rows = [
    [copy(p.live ? "overview.facts.row.was" : "publish.veto.fact.row.before"), p.before],
    [copy(p.live ? "publish.veto.fact.row.before" : "publish.veto.fact.row.after"), p.after],
  ] as const;
  return (
    <dl className="grid grid-cols-1 gap-2">
      {rows.map(([label, sentence]) => (
        <div key={label} className="flex min-w-0 flex-col gap-2">
          <dt className="text-base-content/70">{label}</dt>
          <dd className="min-w-0 break-words">
            <q>{sentence}</q>
          </dd>
        </div>
      ))}
    </dl>
  );
}
