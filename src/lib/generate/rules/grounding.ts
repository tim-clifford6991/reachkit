// BUILD §8 hard rule 1 — grounded.
//
// BUILD §14 guardrail 5 — grounding.
//
// "≥1 verifiable fact from the customer's own live pages, carried with its
// source URL + read date." The check is that the recorded passage occurs,
// word for word (`passageKey`), in the content fetched from that page that day.
//
// The model's own knowledge is not a source, and a market fact (SPEC §7,
// 2026-09-29, issue 1135) is a second pool beside this one, never in its
// place. A page with no passage of the customer's own stands on research
// alone (owner, #2511): the writer leaves out every sentence that names the
// business (`../pipeline/index.ts`), so there is nothing here to verify.
import type { GroundedFact, RuleFailure } from "./types";

/** The same words are the same passage: a re-read can change case, whitespace, typographic quotes and dashes, or markdown
 *  emphasis around them. Anything else (a letter, a numeral, other punctuation) makes a different passage, which fails. */
export function passageKey(text: string): string {
  return text.replace(/[*_]+/g, "").replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
}

export function checkGrounding(a: {
  grounded: GroundedFact | null;
  /** The rendered text of the customer's own page, as the measurement read
   *  it on the grounded fact's own read date. */
  sourceText: string;
}): RuleFailure | null {
  if (a.grounded === null) return null;
  const passage = passageKey(a.grounded.passage);
  if (passage.length === 0) return { rule: "grounding" };
  return passageKey(a.sourceText).includes(passage) ? null : { rule: "grounding" };
}
