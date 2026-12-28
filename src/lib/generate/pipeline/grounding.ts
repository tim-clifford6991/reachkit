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
// **There is no fallback for the business fact.** A page stands on at least one passage of the
// customer's own, and the model's knowledge is never a source: a site with no readable measured
// text yields `no_fact`, and the day has no page. What a rival's page or a study says is the
// *second* pool (SPEC §7, *Two pools of facts*) — read by `./research.ts`, cited beside the
// sentence that uses it, and never a substitute for this one.
//
// **The report's measurements are business facts** (SPEC §7): what the latest complete report
// measured is stated in sentences by `report-facts.ts` and read here as one more page, sourced to
// the report's own address and dated by the measurement.
//
// **One page is never the whole grounding.** The pages are taken in turn, one passage each per round, the passages that
// share the target search's topic words first, so the facts come from as many pages as there are and speak to the question.
import nlp from "compromise";
import { PASSAGE_MAX_CHARS, PASSAGE_MIN_CHARS, REPEATED_ON_PAGES, REPEATED_ON_SHARE } from "@/lib/config/constants";
import { readLatestMeasuredText, readMeasuredText, readPageText, type MeasuredText } from "@/lib/measure/text";
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { topicWords } from "@/lib/opportunities/intent";
import { isReadForFacts, listedPages } from "@/lib/site-profile/knowledge/priority";
import { derivePurpose } from "@/lib/site-profile/purpose";
import type { PagePurpose } from "@/lib/site-profile/types";
import { readReportPage } from "./report-facts";
import type { GroundedFact } from "../rules/types";
import { checkGrounding } from "../rules/grounding";
import { opensOnBackReference } from "../rules/standalone";
import { saysAny, splitSentences } from "../rules/text";
import { withBefore } from "../fact";
import { urlKey } from "../links/select";
import { withoutWhen } from "./dated";
import { namedIn } from "./source-tier";

/** A sentence carrying a numeral says something a reader can check against
 *  the page. Preferred over one that does not; a page with none still
 *  grounds a draft on its longest ordinary statement rather than failing,
 *  because §8 asks for a verifiable fact, not for a number. */
const NUMERAL_RE = /\d/;

/** Ends as a sentence ends, allowing a closing quote or bracket. */
const SENTENCE_END_RE = /[.!?]["'”’)\]]?$/;

/** A skip link or a doubled search label run into a sentence, and all before
 *  it: what follows is still the page's own words, quotable as they stand. */
const CHROME_LEAD_RE =
  /^.*\b(?:skip to (?:main )?(?:content|navigation)|zum (?:haupt)?inhalt (?:springen|wechseln)|aller au contenu|saltar al contenido|(search|suche|suchen|rechercher|buscar) \1(?: clear)?)\b\s*/i;
/** An empty catalogue or a cookie banner is chrome whole; a bakery's own cookies are not. */
const CHROME_RE =
  /\b(?:no products found|keine produkte gefunden|aucun produit trouv|no se encontraron productos)|\b(?:we use|this (?:web)?site uses) cookies\b.*\b(?:to|and similar)\b.*\b(?:experience|analytics|consent|accept|privacy|browsing)/i;

/** Prose, not a label: it ends in punctuation and it has a verb (SPEC §5, "keeps a sentence only
 * where it is prose"). Menus, tiles and figures ("Discoverability Score 62") fail one or both. The
 * verb is found by an English tagger, so another language's sentence is held to its punctuation
 * only. */
function readsAsProse(sentence: string, language: Language = "en"): boolean {
  return SENTENCE_END_RE.test(sentence) && (language !== "en" || nlp(sentence).verbs().length > 0);
}

/** Pages whose own subject is the business: a block that opens on "It costs…" there is about what it sells. */
const OWN_SUBJECT: readonly PagePurpose[] = ["product", "features", "pricing", "about"];
const HOME_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i;
/** The other product a page sets the business beside: `/compare/moz`, `/vs/moz`, `/moz-alternative`. */
const COMPARED_RE = /\/(?:compare|comparisons?|vs|versus|alternatives?|vergleich|alternativen?)\/([^/]+)\/?$|\/(?:vs|versus)-([^/]+)\/?$|\/([^/]+)-alternative\/?$/i;
/** "This room sleeps four": at the head of a block it points at what the page shows, not at a sentence before. */
const THIS_RE = /^(?:this|these|diese[rs]?|dies)(?!\p{L})/iu;

/** Where a page's passages are read: its address and language, and the site's example phrases, which join no passage. */
interface PassagePage {
  url: string;
  examples: ReadonlySet<string>;
  language: Language;
}

/** Whether a page's sentence says whom it is about: `named` by itself, `heads` at the head of a block too. On a page
 *  comparing one other product only one that names either product or speaks as "we" does; elsewhere, any that does not
 *  lean on the sentence before. */
function subjectsOf({ url, language }: Omit<PassagePage, "examples">): Record<"named" | "heads", (sentence: string) => boolean> {
  const pathname = URL.canParse(url) ? new URL(url).pathname : "/", pack = languagePack(language);
  const slug = COMPARED_RE.exec(pathname)?.slice(1).find((each) => each !== undefined)?.split("-") ?? [];
  const products = slug.length === 0 || slug.some((word) => /^(?:vs|versus)$/i.test(word)) ? [] : [registrableDomain(url) ?? url, ...slug.map((_, i) => slug.slice(0, i + 1).join(" "))].map((name) => ({ domain: name, name }));
  const leans = (sentence: string): boolean => opensOnBackReference(sentence, language) || pack.subjectBefore.test(sentence);
  const named = (sentence: string): boolean => !leans(sentence) && (products.length === 0 || pack.ownVoice?.test(sentence) === true || namedIn(sentence, products).length > 0);
  if (products.length > 0) return { named, heads: named };
  const purpose = derivePurpose({ url, title: "", h1: "" }), own = HOME_RE.test(pathname) || OWN_SUBJECT.includes(purpose);
  return { named, heads: (sentence) => own || named(sentence) || (purpose !== "blog" && THIS_RE.test(sentence)) };
}

/** A block's sentences, each that leaves its subject in the sentence before kept with it as one passage. One that does
 *  not fit beside its subject, or whose block never names it, is left out: alone it reads as the business's own. */
function withSubjects(sentences: readonly string[], page: PassagePage): string[] {
  const { named, heads } = subjectsOf(page);
  const out: string[] = [];
  let open = false;
  for (const [at, sentence] of sentences.entries()) {
    const kept = `${out.at(-1) ?? ""} ${sentence}`;
    if ((at === 0 ? heads : named)(sentence)) open = out.push(sentence) > 0;
    else if (open && kept.length <= PASSAGE_MAX_CHARS && SENTENCE_END_RE.test(sentence) && !page.examples.has(sentence) && !CHROME_RE.test(kept)) out[out.length - 1] = kept;
    else open = false;
  }
  return out;
}

/** The text is one block per line (`@/lib/measure/prose`): a sentence
 *  never runs across two blocks. */
function candidateSentences(text: string, prose = readsAsProse, page?: PassagePage): string[] {
  return text
    .split("\n")
    .map((block) => splitSentences(block).map((sentence) => sentence.replace(/\s+/g, " ").trim().replace(CHROME_LEAD_RE, "")))
    .flatMap((sentences) => (page === undefined ? sentences : withSubjects(sentences, page)))
    .filter(
      (sentence) =>
        sentence.length >= PASSAGE_MIN_CHARS && sentence.length <= PASSAGE_MAX_CHARS && prose(sentence) && !CHROME_RE.test(sentence)
    );
}

/** Document order among the sentences that carry a numeral, then document order among the rest.
 * Deterministic: the same page always grounds the same way, so a regeneration is not a different
 * fact by accident. Exported for readiness, which asks what kind of passage a site's pages hold
 * before a day is planned on them. */
export function orderedPassages(text: string, prose = readsAsProse, page?: PassagePage): string[] {
  const sentences = candidateSentences(text, prose, page);
  return [
    ...sentences.filter((sentence) => NUMERAL_RE.test(sentence)),
    ...sentences.filter((sentence) => !NUMERAL_RE.test(sentence)),
  ];
}

/** A line of an example, as the passages are normalised: its sentences and
 *  the whole line, so a caption is matched however the page breaks it. */
export function examplePhrases(line: string): string[] {
  const whole = line.replace(/\s+/g, " ").trim();
  return [whole, ...splitSentences(whole).map((sentence) => sentence.trim())];
}

/**
 * Each page's passages, minus what is not the business speaking: a page not read for facts, such as
 * a legal or gallery page, yields none (six of the eight reachkit.app pages a round read were its
 * scan gallery, which is about other businesses), a passage the site repeats on three or more pages
 * and on more than half of them is chrome, and a phrase any page of the site shows inside an
 * example is an example wherever it appears. Every caller that reads passages over a set of pages
 * reads them here, so a footer's sentence is dropped however the facts are read.
 */
export function sitePassages<P extends { url: string; text: string; examples?: readonly string[] }>(
  pages: readonly P[],
  language: Language = "en"
): { page: P; passages: string[] }[] {
  const demo = new Set(pages.flatMap((page) => (page.examples ?? []).flatMap(examplePhrases)));
  // The verb check is the costly step and reads one sentence alone, so it runs once a page's passages are read: a reader that stops early skips it.
  const read = pages.map((page) => ({ page, passages: orderedPassages(page.text, () => true, { url: page.url, language, examples: demo }) }));
  const onPages = new Map<string, Set<string>>();
  for (const { page, passages } of read) {
    for (const passage of passages) onPages.set(passage, (onPages.get(passage) ?? new Set()).add(page.url));
  }
  const repeated = (passage: string): boolean => {
    const count = onPages.get(passage)?.size ?? 0;
    return count >= REPEATED_ON_PAGES && count > pages.length * REPEATED_ON_SHARE;
  };
  return read.map(({ page, passages }) => {
    let kept: string[] | undefined;
    return { page, get passages() { return (kept ??= isReadForFacts(page.url) ? passages.filter((passage) => !repeated(passage) && !saysAny(passage, demo) && readsAsProse(passage, language)) : []); } };
  });
}

/** One passage of the customer's own page, with the page text it was read
 *  from — what the grounding rule re-verifies it against. */
export interface SourcedFact {
  fact: GroundedFact;
  sourceText: string;
  /** What its page says just before it (`wordsBefore`), kept only where the customer lets it be said. */
  before?: string;
  /** Read off the report's own page, not one of the customer's: a measurement, which no page of
   * theirs states. */
  report?: true;
}

/** What a page says just before a passage: the sentence or line there, with the one before it where that is too short to be a
 *  fact itself ("When does the offer end? On 15 January."). Only a reader can tell that "by then" or „dieser Preis“ points
 *  back, in any language, so the writer is handed every passage with these words and no passage is changed or dropped. */
export function wordsBefore(text: string, passage: string): string | undefined {
  const at = text.indexOf(passage), from = Math.max(0, at - 3 * PASSAGE_MAX_CHARS);
  const said = at < 0 ? [] : text.slice(from, at).split("\n").flatMap(splitSentences).map((piece) => piece.trim()).filter((piece) => /\p{L}|\d/u.test(piece));
  const last = said.at(-1) ?? "", both = [said.at(-2) ?? "", last].join(" ").trim();
  const before = last.length < PASSAGE_MIN_CHARS && both.length <= PASSAGE_MAX_CHARS ? both : last;
  return before === "" || before.length > PASSAGE_MAX_CHARS || CHROME_RE.test(before) ? undefined : before;
}

/** The facts without any day the words before them name, and without a fact that itself points to that day ("start by then"):
 *  a page can live longer than the offer it repeats. A fact that states its own day first points to that one, and stays. */
export function withoutMovedDays(facts: readonly SourcedFact[], language: Language): SourcedFact[] {
  const pointsBack = ({ before, fact: { passage } }: SourcedFact): boolean => {
    const pointer = withoutWhen(before) === before ? null : languagePack(language).pointsToDay.exec(passage);
    const upTo = pointer === null ? "" : passage.slice(0, pointer.index + pointer[0].length);
    return upTo !== "" && withoutWhen(upTo) === upTo;
  };
  const gone = facts.filter(pointsBack);
  return withBefore(facts.filter((sourced) => !gone.includes(sourced)), (before) => !gone.some(({ fact }) => before.includes(fact.passage))).map(({ before: said, ...alone }) => {
    const before = withoutWhen(said);
    return before === undefined ? alone : { ...alone, before };
  });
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
  /** The search the page is being written for, where the caller knows it. Only an ordering: a page
   * that shares none of its words is still offered, after the ones that do. */
  target?: string;
  /** Only the site's latest scan and the latest free scan of its domain, for
   *  a screen that shows the facts; a page is never written from this read. */
  latest?: true;
}

/**
 * Every passage of the customer's own measured pages that the site still lists, in the order a brief
 * should meet them: the passages that share the target search's topic words first, then
 * one passage from each page in turn.
 *
 * Uncapped, because the callers that look a *recorded* passage back up
 * (`../recheck.ts`, and the pinned-fact check on a rewrite) have to be able to
 * find one the brief chose however deep it sat.
 */
export async function readAllFacts(a: FactRead): Promise<SourcedFact[]> {
  const [measured, report, { language }, inventory] = await Promise.all([
    a.latest ? readLatestMeasuredText(a.siteId) : readMeasuredText({ siteId: a.siteId, newest: true, customerOnly: true }),
    readReportPage(a.siteId),
    import("@/lib/locale/site").then(({ writingLocale }) => writingLocale(a.siteId)),
    siteInventory(a.siteId),
  ]);
  return factsInOrder({ measured, report, language, inventory, target: a.target });
}

/** `readAllFacts` once its rows are read: pure, so a stored site replays at no cost. */
function factsInOrder(a: { measured: readonly MeasuredText[]; report: MeasuredText | null; language: Language; inventory: readonly { url: string }[]; target?: string }): SourcedFact[] {
  const { report, language } = a;
  // Freshest first where the site lists no page: `readMeasuredText` orders by read date.
  const own = sitePassages(listedPages(newestReads(a.measured).reverse(), a.inventory), language);
  // The report is one more page in the rotation, after the site's own — and
  // only beside them: a site none of whose pages yields a passage is not
  // written from its measurements alone.
  const queues =
    report === null || own.every((queue) => queue.passages.length === 0)
      ? own
      : // Its address is under the gallery's own path on reachkit.app, and it
        // is composed here, not crawled: it is read as it stands.
        [...own, { page: report, passages: orderedPassages(report.text) }];
  const wanted = topicWords(a.target ?? "", language);
  const shared = (passage: string): number => [...topicWords(passage, language)].filter((word) => wanted.has(word)).length;
  const rows = queues.flatMap((queue, at) => queue.passages.map((passage, round) => ({ queue, passage, round, at, shared: shared(passage) })));
  const out: SourcedFact[] = [];
  const seen = new Set<string>();
  for (const { queue, passage } of rows.sort((x, y) => y.shared - x.shared || x.round - y.round || x.at - y.at)) {
    if (seen.has(passage)) continue;
    seen.add(passage);
    out.push({
      fact: { url: queue.page.url, readAt: queue.page.measuredAt, passage },
      sourceText: queue.page.text,
      ...(report !== null && queue.page.url === report.url ? { report: true as const } : { before: wordsBefore(queue.page.text, passage) }),
    });
  }
  return out;
}

/** The pages the site's latest crawl listed; none where it cannot be read, which narrows nothing. */
async function siteInventory(siteId: string): Promise<readonly { url: string }[]> {
  const [{ siteDomainOf }, { readSiteProfile }] = await Promise.all([import("@/lib/known-content/store"), import("@/lib/site-profile/store")]);
  const domain = await siteDomainOf(siteId).catch(() => null);
  return domain === null ? [] : ((await readSiteProfile(domain).catch(() => null))?.inventory ?? []);
}

/**
 * The site's demo phrases (SPEC §7): what its pages' example elements said. None of it is the
 * business speaking, and a generated page that repeats a line of it is stopped
 * (`../rules/demo.ts`).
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
  // A refused passage may hold several sentences, and any one of them can stand before another fact.
  const sentences = factsOff.flatMap(splitSentences).map((sentence) => sentence.trim()).filter((sentence) => SENTENCE_END_RE.test(sentence));
  return withBefore(all.filter((sourced) => !saysAny(sourced.fact.passage, off)), (before) => !saysAny(before, off) && !sentences.some((sentence) => before.includes(sentence)));
}
