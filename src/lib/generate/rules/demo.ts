// SPEC §7 — demo text, held by `do_not_claim` with `source: "demo"`.
//
// A site's demo widget is not the business speaking: "Demo data · An example
// business" read off a page is furniture, and a page that repeats one has
// quoted it. The site's demo phrases are kept with its knowledge base; a
// sentence of the page that is one of them, whole, stops the page, as a fact
// the customer switched off does. Menus are
// not read: a nav label like "How it works" is also an honest heading.
//
// Whole sentences only, and only phrases long enough to be told from prose
// (`PHRASE_MIN_WORDS`): a two-word label is also two ordinary words.
// A phrase that ends as a question claims nothing and is a buyer's search as
// often as a sample's, so only a statement stops the page.
import { ENDS_AS_QUESTION } from "@/lib/measure/questions";
import { sentencesOf } from "./text";
import type { RuleFailure } from "./types";

const PHRASE_MIN_WORDS = 3;

const fold = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function checkDemoText(a: { markdown: string; phrases: readonly string[] | undefined }): RuleFailure | null {
  const phrases = new Set(
    (a.phrases ?? []).filter((phrase) => !ENDS_AS_QUESTION.test(phrase)).map(fold).filter((phrase) => phrase.split(" ").length >= PHRASE_MIN_WORDS)
  );
  if (phrases.size === 0) return null;
  for (const sentence of sentencesOf(a.markdown)) {
    if (phrases.has(fold(sentence.text))) {
      return { rule: "do_not_claim", detail: { rule: "do_not_claim", matchedEntry: sentence.text, source: "demo" } };
    }
  }
  return null;
}
