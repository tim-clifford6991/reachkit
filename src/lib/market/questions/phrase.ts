// BUILD §6.7 step 4 — phrase the selected searches as questions (issue #26; WO-075's plan)
//
// "Template-first … the LLM only words the question. **Phrasing never changes
// which searches were selected**." Two things make that structural rather
// than aspirational:
//
//   1. `Question.search` is carried by reference from the selection. Nothing
//      here reads it, rewrites it, or lets the model supply one.
//   2. The schema this call parses admits `{ id, text }` and nothing else, so
//      a model that returns a keyword has produced an **unparseable
//      response**, not a re-selection — and an unparseable response is
//      `llm()`'s own `unmeasured`, which degrades to the template below.
//
// **This is the free path's second Haiku call, and that is deliberate.** BUILD
// §6.7 step 4 reads "same call as step 1", which is arithmetically
// impossible: deterministic selection sits between step 1 and step 4, so this
// call's input does not exist when the profile call is issued. BP-025
// decision 2 settles it at two Haiku calls, ≈0.6¢ against a 12¢ cap. Folding
// them back into one would let the model see the candidate set before
// selection runs — exactly the coupling §6.7 forbids.
//
// **A failed phrasing degrades, it never drops.** The returned array is
// always exactly as long as the selection handed in: a missing question would
// silently change the denominator every other number on the AI-answers card
// is read against. `phrasing` records which of the two produced each wording.
//
// **Cold-start law (§6.6).** An empty selection is a complete result —
// `zero` with `[]`, and no model call, because there is nothing to word.
//
// The template forms are mechanical transforms of the keyword — BUILD §6.7
// step 4's own "best X" / "X vs Y" shapes — not sentences the product speaks
// in its own voice, so no copy key is minted here (BP-025 decision 3).
import { COUNTRIES, DEFAULT_LOCALE, type Locale } from "@/lib/locale/locales";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measured, measuredZero, type Measured } from "@/lib/measure/measured";
import type { SelectedSearch } from "./select";
import { templateQuestion } from "./template";

// The mechanical forms live beside this call rather than inside it, so a
// caller that words a search without buying one reaches no model seam.
export { templateQuestion } from "./template";

/** BP-025 `## Public interface`. */
export interface Question {
  id: string; // stable within a scan; the matrix keys on it
  text: string; // the wording only
  search: SelectedSearch; // carried, never returned by the model
  phrasing: "template" | "model";
}

/** `.strictObject` per element: a response carrying a `keyword`, a `volume`
 *  or a `rank` does not parse, so the model has no field to re-select in.
 *
 *  The list rides inside one `questions` field (issue #512): `llm()` asks
 *  for every answer as a tool call, and a tool's input is an object,
 *  so a top-level array is wrapped here and unwrapped below. */
const PHRASING_SCHEMA = z.strictObject({
  questions: z.array(z.strictObject({ id: z.string(), text: z.string() })),
});

/** The fixed instruction the phrasing call carries ahead of the keywords
 *  (issue #519), the way `profile.ts` carries `PROFILE_TASK`: the
 *  schema says what shape an answer takes, this says what a question is.
 *  Every clause is traceable:
 *
 *   - one question per keyword, standing for that search and no other —
 *     §6.7 step 4 ("the LLM only words the question"); REQ-006 c13 /
 *     REQ-007 c6 (the wording never changes which search it stands for);
 *   - in a buyer's own words, as asked of an AI assistant — §6.7 step 1's
 *     "buyer vocabulary"; REQ-006's "what AI tells buyers";
 *   - no brand, product or company the keyword does not itself name, and no
 *     "best" / "top" it does not carry — either would make it a different
 *     search (§6.7 step 3's own-brand drop and intent shapes; step 4,
 *     "phrasing never changes which searches were selected"). A keyword that
 *     names brands ("X vs Y") keeps them, as step 4's own template does;
 *   - one sentence ending in a question mark — step 4's template forms;
 *   - the market's language — the site's own (SPEC §6, owner D66): US
 *     English is this sentence as it always read; any other locale is told
 *     to the model beside it, by the seam (`llm`'s `locale`).
 *
 *  No REQ fixes the question mark, so `PHRASING_SCHEMA` does not enforce it:
 *  a wording without one is still the same measured search. */
export function phraseTask(locale: Locale): string {
  return (
    "Each entry under `keywords` is a search buyers type into Google. For each one, write the question " +
    "a buyer in this market would ask an AI assistant instead: one question per keyword, in the buyer's " +
    "own words, standing for that search and no other. " +
    'Name no brand, product or company the keyword does not itself name, and add no "best" or "top" ' +
    "the keyword does not carry. " +
    "Each question is one sentence and ends with a question mark, in the market's language: " +
    `${locale.language}, as searched on Google in ${COUNTRIES[locale.country].location}. ` +
    "Answer with one entry per keyword: its `id`, unchanged, and the question as `text`; no other field."
  );
}

const idOf = (search: SelectedSearch): string => `q${search.rank}`;

/** The selected searches in the template's words, at no cost. */
export function templateQuestions(selected: readonly SelectedSearch[], locale?: Locale): Question[] {
  return selected.map((search) => ({ id: idOf(search), text: templateQuestion(search.keyword, locale?.language ?? "en"), search, phrasing: "template" }));
}

/**
 * One question per selected search, in the selection's own order, each
 * carrying the search it stands for.
 *
 * Exactly one `llm()` call is issued, and only for a non-empty selection. Its
 * input is the fixed `phraseTask`, then the ids and keywords of the selected
 * searches and nothing else of them — no volume, no intent, no rank, no
 * unselected row of the market — so the model cannot see, and therefore
 * cannot influence, what selection decided.
 */
export async function phraseQuestions(
  c: CostContext,
  a: { selected: SelectedSearch[]; locale?: Locale; signal?: AbortSignal }
): Promise<Measured<Question[]>> {
  if (a.selected.length === 0) {
    logPhrasing(0, 0);
    return measuredZero<Question[]>([], new Date());
  }

  const worded = await llm(c, {
    site: "question-phrasing",
    input: {
      task: phraseTask(a.locale ?? DEFAULT_LOCALE),
      keywords: a.selected.map((search) => ({ id: idOf(search), keyword: search.keyword })),
    },
    schema: PHRASING_SCHEMA,
    tier: "haiku",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
    signal: a.signal,
  });

  const wordings = new Map<string, string>();
  if (worded.kind !== "unmeasured") {
    for (const item of worded.value.questions) {
      if (!wordings.has(item.id)) wordings.set(item.id, item.text);
    }
  }

  const questions = templateQuestions(a.selected, a.locale).map((question): Question => {
    const text = wordings.get(question.id)?.trim();
    return text !== undefined && text !== "" ? { ...question, text, phrasing: "model" } : question;
  });

  logPhrasing(questions.length, questions.filter((q) => q.phrasing === "template").length);
  // Always `measured`: the questions exist however they were worded. The
  // wording is not the measurement — the searches are.
  return measured(questions, worded.at);
}

/** BP-025 `## NFR budget`: "phrasing fallbacks". Counts only — never a
 *  question's wording and never a keyword. */
function logPhrasing(questions: number, fallbacks: number): void {
  console.log(JSON.stringify({ event: "question_phrasing", questions, fallbacks }));
}
