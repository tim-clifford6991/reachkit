// The saved text, or the text as typed, breaks a page rule: the page is held until a save passes.
import type React from "react";
import { TriangleAlert } from "lucide-react";
import type { DraftWords } from "./words";

export function HeldAlert(p: { words: DraftWords }): React.JSX.Element {
  return (
    <p role="alert" className="alert alert-warning text-sm" data-testid="draft-rules-held">
      <TriangleAlert size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />
      <span>{p.words["draft.edit.rules-held"]}</span>
    </p>
  );
}
