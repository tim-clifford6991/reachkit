// BUILD §8 hard rule 1 — the grounding read.
//
// "≥1 verifiable fact from the customer's own live pages, carried with its
// source URL + read date." The pages are the ones the measurement engine
// already read for this site, re-read out of the `fetches` ledger by
// `readMeasuredText` — **not** fetched again here. BUILD §6.4's never-pull
// list names "per-draft re-probing" outright, and the bytes are already in
// hand: a second read of the customer's own server for text the product
// holds is exactly what that rule forbids.
//
// **The passage is chosen by code, not by a prompt.** §8's rules are
// enforced in code, and grounding is the first of them: a model asked to
// pick a fact can pick one the page does not contain, and the check would
// then be a check of the model's honesty rather than of the page. So this
// module selects the passage deterministically out of the page's own
// rendered text, and the hard rule afterwards re-verifies that the recorded
// passage still occurs there word for word — which it does by construction,
// and would not if any later step rewrote it.
//
// **There is no fallback for the business fact.** A page stands on at least
// one passage of the customer's own, and the model's knowledge is never a
// source: a site with no readable measured text yields `no_fact`, and the
// day has no page. What a rival's page or a study says is the *second* pool
// (SPEC §7, 2026-09-29, *Two pools of facts*; issue 1135) — read by
// `./research.ts`, cited beside the sentence that uses it, and never a
// substitute for this one.
//
// **The report's measurements are business facts** (SPEC §7, 2026-10-03,
// issue 1163): what the latest complete report measured is stated in
// sentences by `report-facts.ts` and read here as one more page, sourced to
// the report's own address and dated by the measurement.
//
// **One page is never the whole grounding.** The pages are taken in turn, one passage each per round, the pages that
// share the target search's words first, so the facts come from as many pages as there are and speak to the question.
import nlp from "compromise";
import { readLatestMeasuredText, readMeasuredText, readPageText, type MeasuredText } from "@/lib/measure/text";
import { isReadForFacts } from "@/lib/site-profile/knowledge/priority";
import { readReportPage } from "./report-facts";
import type { GroundedFact } from "../rules/types";
import { checkGrounding } from "../rules/grounding";
import { urlKey } from "../links/select";

/** A passage short enough to quote and long enough to say something. */
const PASSAGE_MIN_CHARS = 40;
const PASSAGE_MAX_CHARS = 300;

/** A sentence carrying a numeral says something a reader can check against
 *  the page. Preferred over one that does not; a page with none still
 *  grounds a draft on its longest ordinary statement rather than failing,
 *  because §8 asks for a verifiable fact, not for a number. */
const NUMERAL_RE = /\d/;

const SENTENCE_SPLIT_RE = /(?<=[.!?])\s+/;

/** Ends as a sentence ends, allowing a closing quote or bracket. */
const SENTENCE_END_RE = /[.!?]["'”’)\]]?$/;

/** A passage is the site's chrome, not something one page says, where it
 *  repeats on at least this many of the site's pages **and** on more than
 *  half of them (SPEC §5, 2026-10-03, issue 1163). The count alone cut real
 *  claims on a small site: on six pages, a promise made on three is the
 *  site saying it three times, not a menu. */
const REPEATED_ON_PAGES = 3;
const REPEATED_ON_SHARE = 0.5;

/** A skip link or a doubled search label run into a sentence, and all before
 *  it: what follows is still the page's own words, quotable as they stand. */
const CHROME_LEAD_RE =
  /^.*\b(?:skip to (?:main )?(?:content|navigation)|zum (?:haupt)?inhalt (?:springen|wechseln)|aller au contenu|saltar al contenido|(search|suche|suchen|rechercher|buscar) \1(?: clear)?)\b\s*/i;
/** An empty catalogue or a cookie banner is chrome whole; a bakery's own cookies are not. */
const CHROME_RE =
  /\b(?:no products found|keine produkte gefunden|aucun produit trouv|no se encontraron productos)|\b(?:we use|this (?:web)?site uses) cookies\b.*\b(?:to|and similar)\b.*\b(?:experience|analytics|consent|accept|privacy|browsing)/i;

/** Prose, not a label: it ends in punctuation and it has a verb (SPEC §5,
 *  2026-09-29 — "keeps a sentence only where it is prose"). Menus, tiles
 *  and figures ("Discoverability Score 62") fail one or both. */
function readsAsProse(sentence: string): boolean {
  return SENTENCE_END_RE.test(sentence) && nlp(sentence).verbs().length > 0;
}

/** The text is one block per line (`@/lib/measure/prose`): a sentence
 *  never runs across two blocks. */
function candidateSentences(text: string, prose = readsAsProse): string[] {
  return text
    .split("\n")
    .flatMap((block) => block.split(SENTENCE_SPLIT_RE))
    .map((sentence) => sentence.replace(/\s+/g, " ").trim().replace(CHROME_LEAD_RE, ""))
    .filter(
      (sentence) =>
        sentence.length >= PASSAGE_MIN_CHARS && sentence.length <= PASSAGE_MAX_CHARS && prose(sentence) && !CHROME_RE.test(sentence)
    );
}

/** Document order among the sentences that carry a numeral, then document
 *  order among the rest. Deterministic: the same page always grounds the
 *  same way, so a regeneration is not a different fact by accident.
 *  Exported for readiness, which asks what kind of passage a site's pages
 *  hold before a day is planned on them (issue 478). */
export function orderedPassages(text: string, prose = readsAsProse): string[] {
  const sentences = candidateSentences(text, prose);
  return [
    ...sentences.filter((sentence) => NUMERAL_RE.test(sentence)),
    ...sentences.filter((sentence) => !NUMERAL_RE.test(sentence)),
  ];
}

/** A line of an example, as the passages are normalised: its sentences and
 *  the whole line, so a caption is matched however the page breaks it. */
export function examplePhrases(line: string): string[] {
  const whole = line.replace(/\s+/g, " ").trim();
  return [whole, ...whole.split(SENTENCE_SPLIT_RE).map((sentence) => sentence.trim())];
}

/**
 * Each page's passages, minus what is not the business speaking: a page
 * not read for facts, such as a legal or gallery page, yields none (issue 1249:
 * six of the eight reachkit.app pages a round read were its scan gallery,
 * which is about other businesses), a passage the site repeats on three or more pages and
 * on more than half of them is chrome, and a phrase any page of the site
 * shows inside an example is an example wherever it appears. Every caller
 * that reads passages over a set of pages reads them here, so a footer's
 * sentence is dropped however the facts are read.
 */
export function sitePassages<P extends { url: string; text: string; examples?: readonly string[] }>(
  pages: readonly P[]
): { page: P; passages: string[] }[] {
  // The verb check is the costly step and reads one sentence alone, so it runs once a page's passages are read: a reader that stops early skips it.
  const read = pages.map((page) => ({ page, passages: orderedPassages(page.text, () => true) }));
  const onPages = new Map<string, Set<string>>();
  for (const { page, passages } of read) {
    for (const passage of passages) onPages.set(passage, (onPages.get(passage) ?? new Set()).add(page.url));
  }
  const repeated = (passage: string): boolean => {
    const count = onPages.get(passage)?.size ?? 0;
    return count >= REPEATED_ON_PAGES && count > pages.length * REPEATED_ON_SHARE;
  };
  const demo = new Set(pages.flatMap((page) => (page.examples ?? []).flatMap(examplePhrases)));
  return read.map(({ page, passages }) => {
    let kept: string[] | undefined;
    return { page, get passages() { return (kept ??= isReadForFacts(page.url) ? passages.filter((passage) => !repeated(passage) && !demo.has(passage) && readsAsProse(passage)) : []); } };
  });
}

/** Content words, as both sides of the overlap count them. Two letters or
 *  fewer is not a word that tells two pages apart. */
function wordsOf(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2)
  );
}

/** How many of the target's own words a page's text carries. */
function sharedWords(wanted: ReadonlySet<string>, held: ReadonlySet<string>): number {
  let shared = 0;
  for (const word of wanted) if (held.has(word)) shared++;
  return shared;
}

/** The pages that speak to the target search first, freshest first within
 *  a tie — and plain freshest-first where no target is given, which is what
 *  every caller that asks only "has this site a fact at all" wants. Stable:
 *  the same pages always order the same way, so a regeneration is not a
 *  different fact by accident. */
function aboutTheQuestionFirst(pages: readonly MeasuredText[], target?: string): MeasuredText[] {
  const ordered = [...pages].reverse(); // freshest first: `readMeasuredText` orders by read date, then URL
  const wanted = wordsOf(target ?? "");
  if (wanted.size === 0) return ordered;
  return ordered
    .map((page, index) => ({ page, index, shared: sharedWords(wanted, wordsOf(page.text)) }))
    .sort((x, y) => y.shared - x.shared || x.index - y.index)
    .map((row) => row.page);
}

/** One passage of the customer's own page, with the page text it was read
 *  from — what the grounding rule re-verifies it against. */
export interface SourcedFact {
  fact: GroundedFact;
  sourceText: string;
  /** Read off the report's own page, not one of the customer's (issue
   *  1163): a measurement, which no page of theirs states. */
  report?: true;
}

/** A row's fit fact, which a page quotes word for word linked to its page, kept only where that page's stored read says
 *  it (hard rule 1's check): a digest of an offering's name and uses is on no page. A founder's answer links no page. */
export function fitFactRead<T extends { text: string; source: { kind: "page"; url: string } | { kind: "founder" } }>(fit: T | null | undefined, facts: readonly SourcedFact[]): T | null {
  if (fit == null || fit.source.kind !== "page") return fit ?? null;
  const key = urlKey(fit.source.url);
  return key !== null && facts.some(({ fact, sourceText }) => urlKey(fact.url) === key && checkGrounding({ grounded: { ...fact, passage: fit.text }, sourceText }) === null) ? fit : null;
}

/** A row's recorded passage among today's allowed facts, else on its own page's newest stored read, whichever scan read it
 *  last (hard rule 1): the picker's horizon and filters choose new passages only. Undefined where the page no longer says
 *  it or the customer switched it off. */
export async function recordedRead(siteId: string, recorded: { passage: string; url: string }, facts: readonly SourcedFact[] = []): Promise<SourcedFact | undefined> {
  const { refusedPassages } = await import("../voice/confirmed"), today = facts.find((sourced) => sourced.fact.passage === recorded.passage);
  if (today !== undefined || (await refusedPassages({ siteId })).includes(recorded.passage)) return today;
  const says = (page: MeasuredText | null) => page !== null && urlKey(page.url) === urlKey(recorded.url) && checkGrounding({ grounded: { ...recorded, readAt: page.measuredAt }, sourceText: page.text }) === null;
  const own = await readPageText(siteId, recorded.url), page = says(own) ? own : await readReportPage(siteId);
  return page === null || !says(page) ? undefined : { fact: { url: recorded.url, readAt: page.measuredAt, passage: recorded.passage }, sourceText: page.text, ...(page === own ? {} : { report: true as const }) };
}

/** Each URL's newest read only (hard rule 1's source): a sentence an older read had is not on the page now, and a passage
 *  carries the date of the read that says it. An empty shell's read replaces no read that has text. */
export function newestReads<P extends { url: string; text: string; measuredAt: Date }>(pages: readonly P[]): P[] {
  const key = (page: P): string => urlKey(page.url) ?? page.url, rank = (page: P): number => (page.text === "" ? 0 : 1e15) + page.measuredAt.getTime();
  const best = new Map<string, number>();
  for (const page of pages) best.set(key(page), Math.max(best.get(key(page)) ?? -Infinity, rank(page)));
  return pages.filter((page) => best.get(key(page)) === rank(page));
}

export interface FactRead {
  siteId: string;
  /** The search the page is being written for, where the caller knows it.
   *  Only an ordering: a page that shares none of its words is still offered,
   *  after the ones that do (issue 900). */
  target?: string;
  /** Only the site's latest scan and the latest free scan of its domain, for
   *  a screen that shows the facts; a page is never written from this read. */
  latest?: true;
}

/**
 * Every passage of the customer's own measured pages, in the order a brief
 * should meet them: the pages that speak to the target search first, then
 * one passage from each page in turn.
 *
 * Uncapped, because the callers that look a *recorded* passage back up
 * (`../edit.ts`, and the pinned-fact check on a rewrite) have to be able to
 * find one the brief chose however deep it sat.
 */
export async function readAllFacts(a: FactRead): Promise<SourcedFact[]> {
  const [measured, report] = await Promise.all([
    a.latest ? readLatestMeasuredText(a.siteId) : readMeasuredText({ siteId: a.siteId, newest: true, customerOnly: true }),
    readReportPage(a.siteId),
  ]);
  const own = sitePassages(aboutTheQuestionFirst(newestReads(measured), a.target));
  // The report is one more page in the rotation, after the site's own — and
  // only beside them: a site none of whose pages yields a passage is not
  // written from its measurements alone.
  const queues =
    report === null || own.every((queue) => queue.passages.length === 0)
      ? own
      : // Its address is under the gallery's own path on reachkit.app, and it
        // is composed here, not crawled: it is read as it stands.
        [...own, { page: report, passages: orderedPassages(report.text) }];
  const out: SourcedFact[] = [];
  const seen = new Set<string>();
  const rounds = Math.max(0, ...queues.map((queue) => queue.passages.length));
  for (let round = 0; round < rounds; round++) {
    for (const queue of queues) {
      const passage = queue.passages[round];
      if (passage === undefined || seen.has(passage)) continue;
      seen.add(passage);
      out.push({
        fact: { url: queue.page.url, readAt: queue.page.measuredAt, passage },
        sourceText: queue.page.text,
        ...(report !== null && queue.page.url === report.url ? { report: true as const } : {}),
      });
    }
  }
  return out;
}

/**
 * The site's demo phrases (SPEC §7, D41 stage 4): what its pages' example
 * elements said. None of it is the business speaking, and a generated page
 * that repeats a line of it is stopped (`../rules/demo.ts`).
 */
export async function readDemoPhrases(a: { siteId: string }): Promise<string[]> {
  const measured = await readMeasuredText({ siteId: a.siteId, newest: true });
  return [...new Set(measured.flatMap((page) => [...(page.examples ?? [])]))];
}

/**
 * The same passages, minus the ones the customer switched off on Settings › Your business: a passage they refused is
 * never quoted. A pure filter: the caller reads the refusals once (`../voice/confirmed.ts`), so the writer, an edit,
 * the opportunities store and Settings put no database behind this module. `tests/build/grounding-callers.test.ts`
 * holds every quoting path to it.
 */
export function allowedFacts(
  all: readonly SourcedFact[],
  factsOff: readonly string[]
): SourcedFact[] {
  if (factsOff.length === 0) return [...all];
  const off = new Set(factsOff);
  return all.filter((sourced) => !off.has(sourced.fact.passage));
}
