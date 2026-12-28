// The saved text, or the text as typed, breaks a page rule: the page is held until a save passes.
import type React from "react";
import { TriangleAlert } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import type { RecordedChecks } from "@/lib/generate/rules/types";
import type { Grounded } from "./model";
import type { DraftWords } from "./words";

/** The sentence the last check did not find on the customer's site. That check asks for it only while the page says it
 *  somewhere: its text, an answer, or its description. */
export const goneFact = (checks: RecordedChecks, fact: Pick<Grounded, "passage">): string | null =>
  fact.passage !== "" && checks.failed.includes("grounding") && checks.kinds?.grounding === undefined ? fact.passage : null;

export function HeldAlert(p: { gone: string | null; words: DraftWords }): React.JSX.Element {
  return (
    <p role="alert" className="alert alert-warning text-sm" data-testid="draft-rules-held">
      <TriangleAlert size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
      <span className="min-w-0 wrap-anywhere">
        {p.words["draft.edit.rules-held"]}
        {p.gone === null ? null : ` ${fill(p.words["draft.edit.source-gone"], { sentence: p.gone })}`}
      </span>
    </p>
  );
}
