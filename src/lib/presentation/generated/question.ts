// BUILD §2.5 — a tracked question's wording, admitted only beside the search it came from.
//
// The wording of one of the twelve tracked questions is admitted only on the condition that the
// search it was derived from is shown with it — so this returns an ordered pair the surface renders
// whole. There is no function that returns the wording alone. This file owns only that the pair
// cannot be split, not the *content* of `provenance`.
import type { GeneratedText } from "./text.ts";

export function renderQuestion(q: {
  wording: GeneratedText;
  provenance: string; // supplied by the caller, already rendered
}): readonly [{ role: "question"; text: string }, { role: "provenance"; text: string }] {
  return [
    { role: "question", text: q.wording.text },
    { role: "provenance", text: q.provenance },
  ] as const;
}
