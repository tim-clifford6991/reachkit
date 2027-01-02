// The one field every free tool asks for, sent back to the same address as `?url=`. The `#` moves the reader and the keyboard to the answer.
// A plain GET form: it works with no script, and the result is a page of its own the visitor can
// share.
import type React from "react";
import { Check } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { RESULT_ID } from "./parts";
import { ToStart } from "./ToStart";
import { ToolSubmit } from "./ToolSubmit";
import type { Tool } from "./tools";

const FIELD_ID = "tool-url";
const FIELD_NAME = "url";
const INPUT_MODE = "url";
const AUTO_COMPLETE = "url";
/** The ticks are one key, its parts set apart by middle dots. */
const COST_GAP = " · ";

export function Ticks(p: { words: CopyKey }): React.JSX.Element {
  return (
    <p className="text-base-content/70 flex flex-wrap gap-x-3.5 gap-y-1 text-sm">
      {copy(p.words)
        .split(COST_GAP)
        .map((cost) => (
          <span key={cost} className="inline-flex items-center gap-1">
            <Check size={16} strokeWidth={2} aria-hidden className="text-success" />
            {cost}
          </span>
        ))}
    </p>
  );
}

/** The field in its card, and under the button what a check costs the visitor, one tick each. */
export function ToolForm(p: { value: string; words: Tool["field"] }): React.JSX.Element {
  return (
    <form method="get" action={`#${RESULT_ID}`} className="card bg-base-100 card-body min-w-0 gap-2.5 shadow-(--shadow-card)" data-testid="tool-form">
      <label htmlFor={FIELD_ID} className="text-sm font-semibold">
        {copy(p.words.label)}
      </label>
      <input
        id={FIELD_ID}
        name={FIELD_NAME}
        type="text"
        inputMode={INPUT_MODE}
        autoComplete={AUTO_COMPLETE}
        defaultValue={p.value}
        placeholder={copy(p.words.placeholder)}
        className="input w-full min-w-0 font-mono"
        required
      />
      <ToolSubmit label={copy(p.words.submit)} />
      <Ticks words={p.words.ticks} />
    </form>
  );
}

/** The one line a check that could not run gives instead of a result. */
export function ReadProblem(p: { line: string }): React.JSX.Element {
  return (
    <p id={RESULT_ID} tabIndex={-1} role="alert" className="alert alert-warning scroll-mt-24 break-words whitespace-pre-line" data-testid="tool-problem">
      <ToStart line={p.line} free={copy("tools.site.free")} />
    </p>
  );
}
