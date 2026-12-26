// SPEC §7 — the rules that read what the page was handed.
//
// Each checks the finished page against what its context pack holds: the customer's own passages,
// the market claims, and the searches the page targets. (`no_new_question_heading` retired with the
// outline.) A draft can only state what those carry, so each rule fails a page that reaches past
// them:
//
//   traceable_numerals       a figure no fact, no target search and no page it links carries;
//   first_block_answers      an opening that does not answer: a short-answer
//                            box outside 40–60 words, or — on a page with no
//                            box — an opening block that is not a paragraph
//                            inside the older bound, or that asks.
//
// Deterministic, no I/O.
import { ANSWER_FIRST_BLOCK_CHARS, PAGE_BLOCKS } from "@/lib/config/constants";
import { LANGUAGE_PACKS } from "@/lib/locale/language";
import { escapeRegExp } from "@/lib/regexp";
import { urlKey } from "../links/select";
import { answerBoxOf } from "./blocks";
import { acceptedValues, backedBy, figuresOf, isStatedFigure, measurementsIn, ownMeasurementIn } from "./figures";
import { blocksOf, sentencesOf } from "./text";
import type { RuleFailure } from "./types";

/** What the brief handed the model, as the rules read it. */
export interface BriefRuleInputs {
  /** The customer's own passages the brief selected, word for word. */
  facts: readonly string[];
  /** The target search and every search the row absorbed. */
  queries: readonly string[];
  /** The market facts the brief selected, each with the public page it was read from (SPEC §7).
   * Absent on a page written before the research step, whose rules read as they did then. */
  marketFacts?: readonly MarketFactRead[];
  /** The sentences the site's own report states (`../pipeline/report-facts.ts`), handed only to a
   * page that is not a research page (SPEC §7): no measurement they state may appear on it, linked
   * or not. Absent, nothing is withheld. */
  reportPassages?: readonly string[];
  /** The site's own counts as code laid them (`../pipeline/answer-counts.ts`): a line still as laid is not the writer's to source. */
  answerCounts?: string;
  /** The page's language, which its figures are read in. Absent, English. */
  language?: string;
  /** The pages a figure beside a link may be read from, each with its text: the customer's own and the market facts'.
   *  Absent, any link sources a figure — a re-check that holds no page's text. */
  sources?: readonly { url: string; text: string }[];
}

/** One market fact as the rules read it. `product` is the rival whose own page it was read from;
 * `about`, the rival a claim read off someone else's page is about; `plan`, the plan or tier the
 * rival's own page names it under — `null` where it is true of the product as a whole, and absent
 * on a fact recorded before plans were. */
export interface MarketFactRead {
  url: string;
  passage: string;
  kind?: string;
  product?: string;
  about?: string;
  plan?: string | null;
  /** What code worked out from the price this fact states (`../pipeline/sums.ts`), as written: a page may state one only
   *  beside a link to this fact's page, and it is no price the page publishes. */
  sums?: readonly string[];
}

/** The measurements the brief withholds from this page, as `count/total`. */
export function withheldMeasurements(brief: BriefRuleInputs): Set<string> {
  return new Set((brief.reportPassages ?? []).flatMap((passage) => measurementsIn(passage).map((each) => each.key)));
}

/** Every passage the page was handed, from either pool. */
export function poolPassages(brief: BriefRuleInputs): string[] {
  return [...brief.facts, ...(brief.marketFacts ?? []).map((fact) => fact.passage)];
}

/** A year is not a number for the figure rules (SPEC §7). */
export function isYear(raw: string): boolean {
  return /^(?:19|20)\d{2}$/.test(raw);
}

/** Every value the figures of these texts may be read as: in the page's language and, since a source may write its
 *  prices another way ("49.90 €" on a German page), in English. */
function valuesIn(texts: readonly string[], language: string): Set<string> {
  // A page's markup can split a price into spans, read back as "$ 117 . 33".
  const whole = texts.map((text) => text.replace(/(\d) ([.,]) (?=\d)/g, "$1$2"));
  return new Set(whole.flatMap((text) => [...new Set([language, "en"])].flatMap((each) => acceptedValues(text, each))));
}

/** Every value a fact of either pool or a target search states. */
export function traceableNumerals(brief: BriefRuleInputs): Set<string> {
  return valuesIn([...poolPassages(brief), ...brief.queries], brief.language ?? "en");
}

/**
 * Every value this page can state: what the brief carries, and every figure the page states beside a link to a page
 * that states it.
 *
 * A page cites a figure where it first uses it and repeats it in its takeaways or its buyer
 * questions. The repeat is the same sourced figure, and the reader finds its source on the page —
 * measured, holding each repeat to a link of its own stopped the hand-written reference page and
 * every prototype page for figures none of which was invented.
 */
export function pageTraceableNumerals(markdown: string, brief: BriefRuleInputs): Set<string> {
  const out = traceableNumerals(brief);
  const language = brief.language ?? "en";
  for (const sentence of sentencesOf(markdown)) {
    if (!sentence.hasLink) continue;
    const cited = new Set((sentence.links ?? []).map(urlKey));
    const linked = brief.sources === undefined ? null : valuesIn(brief.sources.filter((source) => cited.has(urlKey(source.url))).map((source) => source.text), language);
    const stated = linked === null ? acceptedValues(sentence.text, language) : figuresOf(sentence.text, language).flatMap((figure) => backedBy(sentence.text, figure, linked));
    for (const value of stated) out.add(value);
  }
  return out;
}

/** The figures a sentence states that nothing carries: stated (`isStatedFigure`), not a year, and with no reading
 *  among the traceable ones. */
export function untraceableIn(
  words: string,
  traceable: ReadonlySet<string>,
  language: string = "en"
): { raw: string; values: string[] }[] {
  return figuresOf(words, language).filter(
    (figure) => isStatedFigure(words, figure, language) && !isYear(figure.raw) && backedBy(words, figure, traceable).length === 0
  );
}

/** Each table under the line that says it is made up, in any language: its figures are no claim. */
const MADE_UP_RE = new RegExp(`(?:${LANGUAGE_PACKS.map((pack) => escapeRegExp(pack.madeUp)).join("|")})[^\\n]*\\n+(?:[ \\t]*\\|[^\\n]*(?:\\n|$))+`, "gu");

export function checkTraceableNumerals(a: {
  markdown: string;
  brief: BriefRuleInputs;
}): RuleFailure | null {
  const markdown = a.markdown.replace(MADE_UP_RE, "\n");
  const traceable = pageTraceableNumerals(markdown, a.brief);
  const withheld = withheldMeasurements(a.brief);
  for (const sentence of sentencesOf(markdown)) {
    // The site's own measurement on a page that is not research is not a figure this page may
    // state, whatever it links to.
    const own = ownMeasurementIn(sentence.text, withheld);
    if (own !== null) return { rule: "traceable_numerals", detail: { rule: "traceable_numerals", figure: own } };
    // Without the linked pages' text, a link sources its sentence's figures.
    if (sentence.hasLink && a.brief.sources === undefined) continue;
    const figure = untraceableIn(sentence.text, traceable, a.brief.language)[0];
    if (figure !== undefined) {
      return { rule: "traceable_numerals", detail: { rule: "traceable_numerals", figure: figure.raw } };
    }
  }
  return null;
}

export function checkFirstBlockAnswers(a: { markdown: string }): RuleFailure | null {
  // SPEC §7: "a short-answer box of 40–60 words that answers the target plainly". Counted here, in
  // words, on the page as it stands — so after the writer and after every pass that follows it.
  const box = answerBoxOf(a.markdown);
  if (box !== null) {
    const words = (box.match(/\S+/g) ?? []).length;
    const answers =
      !box.endsWith("?") && words >= PAGE_BLOCKS.answerWords.min && words <= PAGE_BLOCKS.answerWords.max;
    return answers ? null : { rule: "first_block_answers" };
  }
  const first = blocksOf(a.markdown).find((block) => !block.heading);
  if (first === undefined) return { rule: "first_block_answers" };
  const length = first.text.length;
  // Sixty words run to about 380 characters, past the older 320-character bound, so an opening
  // inside either answers: a 55-word, one-sentence answer of 335 characters was stopped for fifteen
  // of them, with no sentence to split it at.
  const short =
    length <= ANSWER_FIRST_BLOCK_CHARS.max || first.text.split(/\s+/).length <= PAGE_BLOCKS.answerWords.max;
  const answers =
    !first.quoted &&
    !first.listItem &&
    !first.text.endsWith("?") &&
    length >= ANSWER_FIRST_BLOCK_CHARS.min &&
    short;
  return answers ? null : { rule: "first_block_answers" };
}
