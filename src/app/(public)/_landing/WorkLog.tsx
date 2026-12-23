// One week of work for the example business, as a log. Each figure and title is Harbor's row or a constant.
import type React from "react";
import { Check } from "lucide-react";
import { WEEKLY_DUE_HOUR_LOCAL } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { HOW_FACTS } from "../_how/facts";
import { EXAMPLES, LIVE_AT } from "../_how/specimen";

const E = EXAMPLES.plumber;

const SLOTS = {
  ...HOW_FACTS,
  pagesRead: HOW_FACTS.pages,
  // "A national chain" reads in lower case inside the sentence.
  competitors: E.rivals.map((rival) => rival.name.replace(/^A /, "a ")).join(", "),
  scanAt: `${String(WEEKLY_DUE_HOUR_LOCAL).padStart(2, "0")}:00`,
  title: E.page.title,
  liveAt: LIVE_AT,
  blog: E.blog,
};

const DAYS = [
  { day: "landing.work.once", lines: ["landing.work.once.read", "landing.work.once.facts", "landing.work.once.competitors", "landing.work.once.voice"] },
  { day: "landing.work.monday", lines: ["landing.work.monday.google", "landing.work.monday.ai", "landing.work.monday.pages", "landing.work.monday.plan"] },
  { day: "landing.work.page", lines: ["landing.work.page.wrote", "landing.work.page.traced", "landing.work.page.checked", "landing.work.page.ready"] },
  { day: "landing.work.live", lines: ["landing.work.live.on", "landing.work.live.google"] },
  { day: "landing.work.any", lines: ["landing.work.any.price"] },
] as const satisfies readonly { day: CopyKey; lines: readonly CopyKey[] }[];

/** `text` with its web address in mono, breaking anywhere so it never widens a phone. */
function Addressed(p: { text: string; address: string }): React.JSX.Element {
  const [before, after] = p.text.split(p.address);
  return (
    <span className="min-w-0">
      {before}
      {after === undefined ? null : <span className="inline-block font-mono break-all">{p.address}</span>}
      {after}
    </span>
  );
}

export function WorkLog(): React.JSX.Element {
  return (
    <div className={`rounded-box border-base-300 bg-base-100 min-w-0 border font-mono text-sm ${FLOAT}`}>
      <p className="border-base-300 flex items-center gap-2 border-b px-5 py-3 text-xs">
        <span aria-hidden className="status status-success shrink-0" />
        <Addressed text={copy("landing.work.log", { site: E.site })} address={E.site} />
      </p>
      <ol className="flex flex-col gap-6 p-5 lg:p-7" data-example>
        {DAYS.map(({ day, lines }) => (
          <li key={day} className="flex flex-col gap-2">
            <p className="text-primary text-xs font-bold tracking-widest uppercase">{copy(day, SLOTS)}</p>
            <ul className="border-base-300 flex flex-col gap-2 border-s-2 ps-4">
              {lines.map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <Check size={16} strokeWidth={1.75} aria-hidden className="text-success mt-0.5 shrink-0" />
                  <Addressed text={copy(line, SLOTS)} address={E.blog} />
                </li>
              ))}
            </ul>
          </li>
        ))}
        <li className="rounded-box bg-primary/10 text-primary flex items-center justify-between gap-3 px-4 py-3 font-(family-name:--font-ui) text-base font-bold">
          <span>{copy("landing.work.owner")}</span>
          <span className="shrink-0 text-2xl">{copy("landing.work.owner.none")}</span>
        </li>
      </ol>
    </div>
  );
}
