// One week of work, as an example log. Each figure and title is the specimen's or a constant.
import type React from "react";
import { Check } from "lucide-react";
import { WEEKLY_DUE_HOUR_LOCAL } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { FLOAT } from "@/ui/lift";
import { HOW_FACTS } from "../_how/facts";
import { EXAMPLES, LIVE_AT } from "../_how/specimen";
import { ExampleTag } from "../_how/visuals";

const E = EXAMPLES.plumber;

const SLOTS = {
  ...HOW_FACTS,
  pagesRead: HOW_FACTS.pages,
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
        <span className="flex-1">{copy("landing.work.log")}</span>
        <ExampleTag />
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
      </ol>
    </div>
  );
}
