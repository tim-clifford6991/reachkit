// SPEC §7 (2026-10-04, D41 stage 2) — the context pack.
//
// One JSON object per page: everything the writer is handed, and nothing else it may write from. It is stored with
// the draft (`drafts.meta.pack`), shown on the draft screen under *written from your business*, and cached on disk
// by `npm run page` (D43) — so a page can always be read beside what it was written from.
//
// It holds the knowledge base and the founder's answers with the never-claim
// list, the market and the rivals, the target question, every published and
// planned page of the site, the business facts read off the site's own
// pages, the research claims with their addresses and read dates, and — by
// type — the questions buyers were recorded asking, what the latest pass
// measured, or the web results of the last 30 days.
//
// **Code then holds the pack against the template's *pack must hold* line** (`missingFrom`, `../standard.ts`). A pack short of it writes
// nothing: the page stops, naming what is missing by its handle. And **what a new page adds** (D12, issue 1143) is
// counted here, over the pack, before the write call: the facts whose words are on none of the top results read.
//
// **What the pages above a page cover** (`../rules/gaps.ts`): on a new how-to or Q&A, the pack carries `gaps` — the subtopics two or more of the top results head a section with
// that the page heads none with, each with the claims of the pack it may be written from. A gap no claim speaks to is
// not carried.
//
// Pure. The reads are the caller's (`../index.ts`, `scripts/page/`).
import { SHAPES, modelInstruction } from "@/lib/locale/language";
import type { Language, Locale } from "@/lib/locale/locales";
import { ADDS, PACK } from "@/lib/config/constants";
import { misstatedFacts, siteFactsOf } from "@/lib/market/prompts/misstated";
import { GENERIC_TOKENS, brandOf } from "@/lib/market/questions/select";
import { templateQuestion } from "@/lib/market/questions/template";
import { hotFacts } from "@/lib/hot/facts";
import { explainsTopic, type WrittenType } from "@/lib/opportunities/content-type";
import type { SitePage } from "@/lib/opportunities/site-pages";
import type { Opportunity, PageType } from "@/lib/opportunities/types";
import type { StoredReport } from "@/lib/scan/report";
import { derivePurpose } from "@/lib/site-profile/purpose";
import type { LinkTarget } from "../links/select";
import { COVERING, headingGaps, topicWords } from "../rules/gaps";
import { alikeHeadings } from "../rules/headings";
import { statedPrices } from "../rules/rivals";
import { renderOf } from "../rules/text";
import { templateOf, TEMPLATES, type PackNeed } from "../templates";
import type { WritingMarket } from "../voice/market";
import type { PromptKnowledge, PromptProfile } from "../voice/profile-block";
import { chooseVoice, type PageVoice, type WritingVoice } from "../voice/register";
import type { SourcedFact } from "./grounding";
import { agesOf, newestCredible, type SourceAges } from "./claims";
import { belongs, byTier, subjectStems, type SourceMix } from "./source-tier";
import { neverASource, staleRivalPrice } from "./original";
import { ownDataFact, type OwnDataFact } from "./own-data";
import type { BuyersAsk, JudgedResult, MarketFact, MarketResearch, ResearchedProduct } from "./research";
import { reportFactsAllowed } from "./report-scope";
import { comparisonTable } from "./table";
import { builtFromOutside, missingFrom } from "../standard";

export interface PackFact {
  passage: string;
  url: string;
  readAt: string;
  /** A measurement of the report's own (issue 1163), not a page of theirs. */
  report?: true;
}

/** A market fact as the pack stores it: its read time as an ISO string. */
export type PackClaim = Omit<MarketFact, "readAt"> & { readAt: string };

/** What the latest complete pass measured, as a research page states it. */
export interface PackMeasurements {
  measuredAt: string;
  score: number | null;
  engines: string[];
  /** One row a measured question: whether an AI answer appeared, whether it
   *  named the business, and how many other sites — or, for a tracked buyer
   *  prompt, how many of the market's rivals — it named. */
  questions: { search: string; answered: boolean; namesBusiness: boolean; citedSites: number }[];
}

/** One subtopic the pages above a page cover and it does not (issue
 *  1521): a heading as the highest-placed of them words it, how many of the
 *  top results head a section with it, and the addresses of the pack's
 *  claims a section on it may be written from. */
export interface PackGap {
  heading: string;
  coveredBy: number;
  claims: string[];
}

/** One fact the pack holds that the top results do not state (D12). */
export interface AddedClaim {
  claim: string;
  business: boolean;
}

/** What the row keeps (`drafts.meta.adds`), and the review screen lists. */
export interface AddsRecord {
  claims: AddedClaim[];
  /** A new page short of the bar. */
  short: boolean;
}

export interface ContextPack {
  version: 1;
  type: WrittenType;
  /** A live page an earlier rule refreshed: its title was its live one, so it is not judged as a new page's. */ refreshed?: true;
  /** The query's own type, where the ladder fell from it to `type`: the needs the page keeps of it (`packNeeds`). */ own?: WrittenType;
  builtAt: string;
  /** The site's country and language (SPEC §6, owner D66, issue 1311),
   *  where they are not the United States and English: the page is written
   *  in this language, for buyers in this country, and its questions and
   *  searches are in it. Absent on a pack built before D66 and on every US
   *  English one, which is what every pack was. */
  locale?: Locale;
  target: { question: string; searches: string[]; promise?: string; /** The title the row was planned with. */ title?: string }; /** Its search is about ideas or a method (`explainsTopic`). */ ideas?: true;
  business: {
    name: string | null;
    domain: string;
    category: string;
    byline: string | null;
    voice: string | null;
    /** The site's market in force (`sites.market`), where one is stored. */
    market: unknown;
    rivals: string[];
  };
  /** The knowledge base and the founder's answers, bounded for a prompt. */
  profile: PromptProfile | null;
  neverClaim: string[];
  /** Business facts: passages of the site's own pages, word for word. */
  facts: PackFact[];
  /** The business passage a new topic's fit was judged on (§6), which its business section states; `url` is `null` for the founder's. A
   *  page on a dated event in the market (`src/lib/hot`) is `hot`, and its title never says news words. */
  fitFact?: { passage: string; url: string | null }; hot?: true;
  /** Market facts: claims read off public pages, word for word. */
  claims: PackClaim[];
  /** The rivals whose own pages yielded a claim, with the amounts those pages state where they state any. */
  products: (ResearchedProduct & { prices?: string[] })[];
  /** Issue 1508: on a page of alternatives to one product, its domain. It
   *  has a row in the table, marked, and is not one of the options. */
  baseline?: string;
  /** *Current insights* (issue 1262): each dated news result that was read,
   *  and whether it was judged to be about the market. Only one that was has
   *  a claim in `claims`. */
  news?: JudgedResult[];
  /** What the research cites, by tier and by age: stored with the pack at `meta.pack.mix` and `meta.pack.ages`. */
  mix?: SourceMix; ages?: SourceAges;
  /** Every published and planned page of the site. */
  pages: SitePage[];
  /** The site's own pages this page links. */
  links: { url: string; label: string; purpose: string | null }[];
  /** What buyers were seen to ask about the target, each with a fact in
   *  this pack that answers it (issue 1263; D61). A Q&A's sections are
   *  these; every other new page heads a section with one where it is what
   *  the section answers (issue 1390). */
  questions: string[];
  /** The voice the page is written in (issue 1390). Absent on a pack built
   *  before it, which was written as the house rules alone said. */
  voice?: PageVoice;
  measurements: PackMeasurements | null;
  /** Issue 1521: the subtopics the page may add a
   *  section on. Absent on every other pack, and where there are none. */
  gaps?: PackGap[];
  adds: AddsRecord;
  /** What the template's *pack must hold* line asks that this pack lacks. */
  missing: PackNeed[];
  /** Issue 1539: facts of the business an AI answer misstated, on this
   *  page's topic — what an answer said (`says`) and what the site's own
   *  page (`url`; `null`, the founder) states (`site`). The page states
   *  `site` plainly. Absent where there is none, and on every pack before. */
  corrections?: PackCorrection[];
  /** The one fact of the site's own measured data a page about that measurement states once, where one is on its topic. */
  ownData?: OwnDataFact;
}

export interface PackCorrection {
  says: string;
  site: string;
  url: string | null;
}

/** Every statement the pack carries, beside its passages, that a page may
 *  repeat a figure or a phrase from: the knowledge base's own words, and what
 *  the pass measured on a research page. */
export function packStatements(pack: ContextPack): string[] {
  const knowledge = pack.profile?.knowledge;
  const measured = pack.measurements;
  return [
    ...(pack.profile === null ? [] : [pack.profile.job ?? "", ...pack.profile.products, ...pack.profile.promises]),
    ...(knowledge === undefined
      ? []
      : [
          ...knowledge.offerings.flatMap((offering) => [offering.name, ...offering.features, ...offering.prices, ...offering.uses]),
          ...knowledge.differentiators.map((item) => item.text),
          ...knowledge.proof.map((item) => item.text),
          ...knowledge.audience.map((item) => item.text),
          ...knowledge.problems.map((item) => item.text),
          ...knowledge.questions.map((item) => item.text),
        ]),
    ...(measured === null
      ? []
      : [
          `${measured.score ?? ""} ${measured.questions.length} ${measured.questions.filter((q) => q.answered).length} ` +
            `${measured.questions.filter((q) => q.namesBusiness).length} ${measured.engines.length} ` +
            measured.questions.map((q) => `${q.search} ${q.citedSites}`).join(" "),
        ]),
    ...(pack.ownData === undefined ? [] : [pack.ownData.passage]),
  ].filter((text) => text !== "");
}

export { topicWords };

export function shares(words: ReadonlySet<string>, text: string): boolean {
  if (words.size === 0) return true;
  for (const word of topicWords(text)) if (words.has(word)) return true;
  return false;
}

export const fold = (text: string): string =>
  text.replace(/\s+/g, " ").trim().toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-");

/** Every statement the knowledge base makes, as text. */
export function knowledgeTexts(knowledge: PromptKnowledge | undefined): string[] {
  if (knowledge === undefined) return [];
  return [
    ...knowledge.offerings.flatMap((offering) => [offering.name, ...offering.features, ...offering.prices, ...offering.uses]),
    ...knowledge.differentiators.map((item) => item.text),
    ...knowledge.audience.map((item) => item.text),
    ...knowledge.problems.map((item) => item.text),
    ...knowledge.proof.map((item) => item.text),
    ...knowledge.questions.map((item) => item.text),
    ...[...knowledge.integrations, ...(knowledge.hours ?? [])].map((item) => item.text),
  ];
}

/** What the latest complete pass measured, or `null` where none is. */
export function measurementsOf(report: StoredReport): PackMeasurements | null {
  if (!report.complete) return null;
  const score = report.verdict.scoreAndBand;
  // The tracked buyer prompts are the weekly AI measure (SPEC §6, D19): where
  // the pass asked them, they are what it measured.
  const prompts = report.prompts;
  if (prompts !== undefined && prompts.asked.length > 0) {
    return {
      measuredAt: new Date(report.verdict.measuredAt).toISOString(),
      score: score.kind === "unmeasured" ? null : score.value.score,
      engines: [...new Set(prompts.answers.map((answer) => answer.engine))],
      questions: prompts.asked.map((asked) => {
        const answers = prompts.answers.filter((answer) => answer.promptId === asked.id);
        return {
          search: asked.text,
          answered: answers.length > 0,
          namesBusiness: answers.some((answer) => answer.named || answer.linked),
          citedSites: new Set(answers.flatMap((answer) => answer.rivals)).size,
        };
      }),
    };
  }
  if (report.aiAnswers === null) return null;
  const rows = report.aiAnswers.rows;
  const engines = [
    ...new Set(rows.flatMap((row) => row.engines.filter((cell) => cell.cell.kind !== "unmeasured").map((cell) => cell.engine))),
  ];
  return {
    measuredAt: new Date(report.verdict.measuredAt).toISOString(),
    score: score.kind === "unmeasured" ? null : score.value.score,
    engines,
    questions: rows.map((row) => {
      const answered = row.engines.map((engine) => engine.cell).filter((cell) => cell.kind === "answered");
      return {
        search: row.question.search,
        answered: answered.length > 0,
        namesBusiness: answered.some((cell) => cell.namesCustomer),
        citedSites: new Set(answered.flatMap((cell) => cell.citedDomains)).size,
      };
    }),
  };
}

/** What a text is about once the words every search shares are set aside
 *  ("best", "tool", "pricing"): what tells one market from another. */
function subjectWords(text: string): Set<string> {
  return new Set([...topicWords(text)].filter((word) => !GENERIC_TOKENS.has(word)));
}

interface NamedRival {
  name: string;
  domain: string;
}

/** A question names a rival by its name, every word of it, or by its
 *  domain's own label ("aeoengine"). */
function namesRival(question: string, rival: NamedRival): boolean {
  const said = new Set(question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const name = rival.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (name.length > 0 && name.every((word) => said.has(word))) || said.has(brandOf(rival.domain));
}

/**
 * A question that says a rival's name in another sense of the word (issue
 * 1506): "Profound alternative word?" asks for a synonym, not for a rival
 * to Profound. It names a rival and asks about the word itself — its
 * meaning, a synonym, how it is said — in any language's words
 * (`SHAPES.wordSense`). Not a buyer question, whatever the market.
 */
function otherSenseOfRival(question: string, rivals: readonly NamedRival[]): boolean {
  if (!rivals.some((rival) => namesRival(question, rival))) return false;
  return SHAPES.wordSense.test(question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim());
}

/** The fewest words a related search has to be read as a question (D61). */
const RELATED_MIN_WORDS = 3;

const ASKS_PRICE_RE = SHAPES.asksPrice;

/**
 * The pack holds a fact that answers the question (issue 1263). One that
 * names rivals needs a claim read off each one's own page — its pricing page
 * where the question asks what it costs. Any other needs a business fact or
 * a market claim that shares two of its subject words, or its one.
 */
function answerable(
  question: string,
  a: { facts: readonly PackFact[]; claims: readonly PackClaim[]; knowledge: PromptKnowledge | undefined; rivals: readonly NamedRival[]; target: string }
): boolean {
  const named = a.rivals.filter((rival) => namesRival(question, rival));
  if (named.length > 0) {
    const price = ASKS_PRICE_RE.test(question);
    return named.every((rival) => a.claims.some((claim) => claim.product === rival.domain && (!price || claim.kind === "rival_pricing")));
  }
  const words = subjectWords(question);
  if (words.size === 0) return false;
  // A question in two of the target's own words is the target's: its own research answers it in its own words.
  if ([...words].filter((word) => subjectWords(a.target).has(word)).length >= 2 && a.claims.some((claim) => ["top_result", "study", "primary"].includes(claim.kind) && shares(words, claim.passage))) return true;
  const need = Math.min(2, words.size);
  const asked = new Set((a.knowledge?.questions ?? []).map((item) => item.text));
  const held = [
    ...a.facts.map((fact) => fact.passage),
    ...a.claims.map((claim) => claim.passage),
    // A question the knowledge base recorded is not a fact that answers one.
    ...knowledgeTexts(a.knowledge).filter((text) => !asked.has(text)),
  ];
  return held.some((text) => {
    const stated = subjectWords(text);
    let shared = 0;
    for (const word of words) if (stated.has(word) && ++shared >= need) return true;
    return false;
  });
}

/** Two questions are one where they read alike and the subject words of one hold the other's: "How much does a boiler
 *  cost?" and "How much does a plumber cost?" read alike and are two. */
function sameQuestion(one: string, other: string, language: Language): boolean {
  if (!alikeHeadings(one, other)) return false;
  const [a, b] = [subjectStems(one, language), subjectStems(other, language)];
  const within = (x: ReadonlySet<string>, y: ReadonlySet<string>) => [...x].every((word) => y.has(word));
  return within(a, b) || within(b, a);
}

/**
 * The questions a page may answer (SPEC §7 *Answers deeply*): Google's "People also ask" for the target and its related
 * searches, then on a Q&A short of five the question headings of the top pages it read. Each holds half the subject
 * words of the page's question or one of its searches and has a fact in the pack that answers it. One another page of the site answers
 * is that page's: it is returned under `elsewhere`, with the address to link where that page is live.
 *
 * A tracked buyer prompt is never one: templated for measuring, it would ask one question seven times.
 */
function buyerQuestions(a: {
  report: StoredReport;
  asked: BuyersAsk | undefined;
  /** The page's own question and its searches: a question on none of them is another page's. */
  targets: readonly string[];
  /** The places the business serves, which say where and never what. */
  places: readonly string[];
  market: WritingMarket | null;
  rivals: readonly string[];
  facts: readonly PackFact[];
  claims: readonly PackClaim[];
  knowledge: PromptKnowledge | undefined;
  language: Language;
  /** What each other live or planned page of the site answers: its search and, live, its question headings. */
  others: readonly { url: string | null; answers: readonly string[] }[];
  /** A Q&A's top pages read, whose question headings it may take. */
  headed: readonly { url: string; headings?: string[] }[];
}): { questions: string[]; elsewhere: { question: string; url: string }[] } {
  const flat = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  // Every product a question could name: the rivals in force, the ones the
  // conclusion names beside them, and the stored report's. Only a rival in
  // force is researched, so a question naming any other has no claim.
  const rivals: NamedRival[] = [];
  for (const rival of [
    ...(a.market?.market?.rivals ?? []),
    ...(a.market?.concluded ?? []),
    ...[...a.rivals, ...(a.report.rivals.kind === "unmeasured" ? [] : a.report.rivals.value.map((rival) => rival.domain))].map((domain) => ({
      name: brandOf(domain),
      domain,
    })),
  ]) {
    if (!rivals.some((known) => known.domain === rival.domain)) rivals.push(rival);
  }
  // A related search is worded as the question it asks. One of a word or two is a name or a topic ("hubspot"), which
  // nobody is asking anything by.
  const related = (a.asked?.related ?? []).filter((row) => row.search.trim().split(/\s+/).length >= RELATED_MIN_WORDS).map((row) => templateQuestion(row.search, a.language));
  // SPEC §6 (D49, issue 1270): a label of the market nobody searches is never printed.
  const labels = (a.market?.unsearched ?? []).map(flat);
  const tracked = new Set((a.report.prompts?.asked ?? []).map((asked) => flat(asked.text)));
  const asked = [...(a.asked?.peopleAlsoAsk ?? []), ...related]
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter((text) => text !== "" && !otherSenseOfRival(text, rivals) && !tracked.has(flat(text)) && !labels.some((label) => flat(text).includes(label)))
    .filter((text) => answerable(text, { facts: a.facts, claims: a.claims, knowledge: a.knowledge, rivals, target: a.targets.join(" ") }));
  const headed = a.headed.flatMap((page) =>
    (page.headings ?? []).filter((text) => /\?\s*$/.test(text) && a.claims.some((claim) => claim.url === page.url && shares(subjectWords(text), claim.passage)))
  );
  const questions: string[] = [];
  const elsewhere: { question: string; url: string }[] = [];
  for (const [index, text] of [...asked, ...headed].entries()) {
    if (index >= asked.length && questions.length >= 5) break;
    if (!a.targets.some((target) => belongs(text, target, a.language, a.places)) || questions.some((held) => alikeHeadings(held, text))) continue;
    const theirs = a.others.filter((page) => page.answers.some((answer) => sameQuestion(answer, text, a.language)));
    const live = theirs.find((page) => page.url !== null);
    if (theirs.length === 0) questions.push(text);
    else if (live?.url != null) elsewhere.push({ question: text, url: live.url });
  }
  return { questions: questions.slice(0, PACK.questions), elsewhere };
}

/**
 * What a new page adds (SPEC §7, D12; a check over the pack since D41): its facts whose words are on none of the top
 * results read. A business fact counts; a market claim where read off a rival's own page, a study or a primary source,
 * never a top result. On a page built from outside facts (issue 1486) the report's own measurements are no gain.
 */
export function packAdds(a: {
  facts: readonly PackFact[];
  claims: readonly PackClaim[];
  topResults: readonly { url: string; text: string }[];
  newPage: boolean;
  /** Whether the report's measurements count (issue 1163). Absent, they do. */
  reportCounts?: boolean;
}): AddsRecord {
  const top = a.topResults.map((result) => fold(result.text));
  const absent = (passage: string): boolean => !top.some((text) => text.includes(fold(passage)));
  const claims: AddedClaim[] = [
    ...a.facts.filter((fact) => absent(fact.passage) && (a.reportCounts !== false || fact.report !== true)).map((fact) => ({ claim: fact.passage, business: true })),
    ...a.claims
      .filter((claim) => claim.kind !== "top_result" && absent(claim.passage))
      .map((claim) => ({ claim: claim.passage, business: false })),
  ].slice(0, ADDS.maxClaims);
  return { claims, short: a.newPage && claims.length < ADDS.min };
}

/**
 * The target's words a business's own facts can state (issue 1477). A
 * rival's name is not one: "peec ai alternatives" and "profound vs otterly"
 * are about the market those rivals sell in, and no business describes
 * itself by its rivals' names. Where the target is nothing but names and
 * the words every search shares, the market's own words stand for it: its
 * category and the job it is concluded to do, as the pack carries them.
 */
export function ownTopicWords(pack: Pick<ContextPack, "target" | "business">): Set<string> {
  const market = pack.business.market as { job?: unknown; rivals?: unknown } | null;
  const rivals = Array.isArray(market?.rivals) ? (market.rivals as { name?: unknown; domain?: unknown }[]) : [];
  const named = new Set([
    ...pack.business.rivals.map(brandOf),
    ...rivals.flatMap((rival) => [
      ...(typeof rival.name === "string" ? topicWords(rival.name) : []),
      ...(typeof rival.domain === "string" ? [brandOf(rival.domain)] : []),
    ]),
  ]);
  const own = (text: string) => new Set([...topicWords(text)].filter((word) => !named.has(word)));
  const target = own(pack.target.searches.join(" "));
  if ([...target].some((word) => !GENERIC_TOKENS.has(word))) return target;
  return own(`${pack.business.category} ${typeof market?.job === "string" ? market.job : ""}`);
}

/**
 * The rivals a "vs" search sets against each other without the business
 * (owner ruling R31), each by name and domain; empty on any other search.
 */
export function rivalsOnlyVersus(pack: Pick<ContextPack, "target" | "business">): NamedRival[] {
  const search = (pack.target.searches[0] ?? pack.target.question).toLowerCase();
  if (!SHAPES.versus.test(search)) return [];
  const own = { name: pack.business.name ?? brandOf(pack.business.domain), domain: pack.business.domain };
  if (namesRival(search, own) || namesRival(search, { name: brandOf(pack.business.domain), domain: pack.business.domain })) return [];
  const market = pack.business.market as { rivals?: unknown } | null;
  const listed = Array.isArray(market?.rivals) ? (market.rivals as { name?: unknown; domain?: unknown }[]) : [];
  const rivals: NamedRival[] = [];
  for (const rival of [
    ...listed.flatMap((each) => (typeof each.name === "string" && typeof each.domain === "string" ? [{ name: each.name, domain: each.domain }] : [])),
    ...pack.business.rivals.map((domain) => ({ name: brandOf(domain), domain })),
  ]) {
    if (!rivals.some((known) => known.domain === rival.domain) && namesRival(search, rival)) rivals.push(rival);
  }
  return rivals.length >= 2 ? rivals : [];
}

/**
 * The facts AI answers misstated that a page on this target owns (issue
 * 1539): a price where the target asks what something costs or names the
 * fact's words, a count or a place where the target names the fact's words.
 * Read from the stored report's answers against the knowledge base, at no
 * cost.
 */
export function correctionsFor(a: {
  report: Pick<StoredReport, "prompts">;
  knowledge: PromptKnowledge | undefined;
  target: readonly string[];
  language: Language;
}): PackCorrection[] {
  if (a.knowledge === undefined || a.report.prompts === undefined) return [];
  const asked = a.target.join(" ");
  const words = subjectWords(asked);
  return misstatedFacts({ answers: a.report.prompts.answers, facts: siteFactsOf(a.knowledge), language: a.language })
    .filter((fact) => (fact.kind === "price" && ASKS_PRICE_RE.test(asked)) || [...topicWords(fact.siteSays)].some((word) => words.has(word)))
    .map((fact) => ({ says: fact.aiSays, site: fact.siteSays, url: fact.url }));
}

export interface PackInputs {
  type: WrittenType;
  /** The query's own type, where the ladder fell from it to `type`. */ own?: WrittenType;
  opportunity: Pick<Opportunity, "family" | "targetQuery" | "targetRef" | "absorbedQueries" | "title"> & { evidence?: Opportunity["evidence"]; source?: Opportunity["source"] };
  site: { businessName: string | null; domain: string; doNotClaim: readonly string[]; rivals: readonly string[] };
  category: string;
  market?: unknown;
  /** The market in force, as the page is written for it (issue 1248): what a
   *  Q&A's measured questions are held to. Absent on a lead's page. */
  writingFor?: WritingMarket | null;
  byline: string | null;
  voice: string | null;
  profile: PromptProfile | null;
  /** The customer's own passages, the ones about the target first. */
  facts: readonly SourcedFact[];
  research: MarketResearch;
  report: StoredReport;
  sitePages: readonly SitePage[];
  links: readonly LinkTarget[];
  /** A product page keeps its type's former sections: it takes no gaps. */
  pageType?: PageType | null;
  /** The measurements the site's last research page was written from. */
  previousResearch?: PackMeasurements | null;
  now: Date;
  /** The site's country and language (D66). Absent is the United States in
   *  English. */
  locale?: Locale;
  /** The voice the customer fixed in Settings (`sites.writing_voice`);
   *  `null` or absent, it is chosen for the page (issue 1390). */
  writingVoice?: WritingVoice | null;
  /** The site's other live pages, with their Markdown. Absent reads as none. */
  livePages?: readonly { url: string; markdown: string }[];
}

/** A section headed by a question, as a live page's Markdown holds it. */
const QUESTION_HEADING_RE = /^##[ \t]+(.+\?)[ \t]*$/gm;

/** A page's words as a reader meets them, folded for a verbatim match. */
const pageText = (markdown: string): string => fold(renderOf(markdown));

/** On how many of `pages` (each already `pageText`) a passage is stated
 *  word for word. */
function statedOn(passage: string, pages: readonly string[]): number {
  const words = fold(passage);
  return words === "" ? 0 : pages.filter((page) => page.includes(words)).length;
}

/**
 * The site's own passages in the order they are offered (issue 1509): one
 * already stated on `PACK.repeatedOn` or more of the site's live pages goes
 * last, each group in the order it came. A café's "open since 1998" is
 * still a fact of the café; it is simply not what the next page leads with.
 */
export function freshFirst<T extends { fact: { passage: string } }>(facts: readonly T[], livePages: readonly string[]): T[] {
  const pages = livePages.map(pageText);
  const repeated = (sourced: T): boolean => statedOn(sourced.fact.passage, pages) >= PACK.repeatedOn;
  return [...facts.filter((sourced) => !repeated(sourced)), ...facts.filter(repeated)];
}

export function buildPack(a: PackInputs): ContextPack {
  const searches = [...new Set([...(a.opportunity.targetQuery === null ? [] : [a.opportunity.targetQuery]), ...a.opportunity.absorbedQueries])];
  const angle = a.opportunity.evidence !== undefined && "angle" in a.opportunity.evidence ? a.opportunity.evidence.angle : null, question = (angle == null ? null : a.opportunity.title) ?? searches[0] ?? a.opportunity.title ?? a.opportunity.targetRef; // a kept angle is the page's question
  const livePages = a.livePages ?? [], language = a.locale?.language ?? "en";
  // Issue 1490: the site's own measurements only on a research page.
  const allowed = freshFirst(
    a.facts.filter((sourced) => !neverASource(sourced.fact.url) && (sourced.report !== true || reportFactsAllowed(a.type))),
    livePages.map((page) => page.markdown)
  );
  const packFacts = (from: readonly SourcedFact[]): PackFact[] =>
    from.slice(0, PACK.facts).map(({ fact, report }) => ({ passage: fact.passage, url: fact.url, readAt: fact.readAt.toISOString(), ...(report === true ? { report: true as const } : {}) }));
  // SPEC §7 (owner D59, issue 1287): a rival's price read more than 30 days ago is not handed to the writer. A product
  // left with no claim of its own is no longer one the page may name; one whose own pages state amounts carries them.
  const current = a.research.facts.filter((fact) => !neverASource(fact.url) && !staleRivalPrice({ kind: fact.kind, readAt: fact.readAt.toISOString() }, a.now));
  // Best tier first (SPEC §7 *The content standard*), newest credible first inside each.
  const claims: PackClaim[] = byTier(newestCredible(current, a.now)).map(({ readAt, ...fact }) => ({ ...fact, readAt: readAt.toISOString() }));
  const products = a.research.products
    .map((product) => ({ ...product, pages: product.pages.filter((url) => current.some((fact) => fact.product === product.domain && fact.url === url)), ...((prices) => (prices.length === 0 ? {} : { prices }))(statedPrices(product.domain, claims)) }))
    .filter((product) => product.pages.length > 0);
  const newPage = a.opportunity.family === "write" || a.opportunity.family === "earn";
  const fit = a.opportunity.evidence?.family === "write" || a.opportunity.evidence?.family === "earn" ? (a.opportunity.evidence.fitFact ?? null) : null;
  const business = { name: a.site.businessName, domain: a.site.domain, category: a.category, byline: a.byline, voice: a.voice, market: a.market ?? null, rivals: [...a.site.rivals] };
  const theirs = a.sitePages.map((page) => ({ url: page.status === "published" ? (page.url ?? null) : null, answers: page.question === null ? [] : [page.question, templateQuestion(page.question, language)] }));
  const { questions, elsewhere } = buyerQuestions({
    report: a.report,
    asked: a.research.asked,
    targets: [question, ...searches],
    places: [a.locale?.place?.name ?? "", a.locale?.place?.region ?? "", ...(a.profile?.knowledge?.places ?? []).map((place) => place.text)],
    market: a.writingFor ?? null,
    rivals: a.site.rivals,
    facts: packFacts(allowed),
    claims,
    knowledge: a.profile?.knowledge,
    language,
    others: [...theirs, ...livePages.map((page) => ({ url: page.url, answers: [...page.markdown.matchAll(QUESTION_HEADING_RE)].map((match) => match[1]!) }))],
    headed: a.type === "qa" ? (a.research.topResults ?? []) : [],
  });
  // A passage on the target or its questions, the fit fact, or the business's own product, pricing or about page; never a page about something
  // else, nor a demo widget's readout ("▲ 128 1 · 12 2 · 31"), mostly tokens with no letter: data on show, not the business speaking.
  const topic = new Set([...ownTopicWords({ target: { question, searches }, business }), ...questions.flatMap((text) => [...topicWords(text)])]);
  const businessPage = (url: string): boolean => ["product", "features", "pricing", "about"].includes(derivePurpose({ url, title: "", h1: "" }));
  const widget = (passage: string): boolean => passage.split(/\s+/).filter((token) => !/\p{L}/u.test(token)).length * 2 > passage.split(/\s+/).length;
  const facts = packFacts(allowed.filter(({ fact, report }) => report === true || fact.passage === fit?.text || (!widget(fact.passage) && (businessPage(fact.url) || shares(topic, fact.passage)))));
  // A new page's planned sections are what it covers already; the business's own section is no subtopic.
  const ideas = a.type === "qa" && explainsTopic({ targetQuery: searches[0] ?? null, source: a.opportunity.source ?? null, pageType: a.pageType ?? null }) ? { ideas: true as const } : {}, planned = templateOf({ type: a.type, ...ideas }).sections.filter((slot) => slot.repeat === undefined && slot.key !== "business").map((slot) => slot.key.replace(/_/g, " "));
  const covered =
    COVERING.has(a.type) && a.pageType !== "product" ? [...planned, ...questions] : null;
  const gaps = covered === null ? [] : headingGaps({ topResults: a.research.topResults ?? [], covered, target: question, claims });
  const pack: Omit<ContextPack, "missing"> = {
    version: 1,
    type: a.type, ...ideas, ...(a.own === undefined ? {} : { own: a.own }),
    builtAt: a.now.toISOString(),
    ...(a.locale === undefined || modelInstruction({ country: a.locale.country, language: a.locale.language }) === null ? {} : { locale: { country: a.locale.country, language: a.locale.language } }),
    target: { question, searches, ...(angle == null ? {} : { promise: angle.promise }), ...(a.opportunity.title?.trim() ? { title: a.opportunity.title } : {}) },
    business,
    profile: a.profile,
    neverClaim: [...a.site.doNotClaim],
    facts,
    ...(fit == null ? {} : { fitFact: { passage: fit.text, url: fit.source.kind === "page" ? fit.source.url : null } }), ...(hotFacts(a.opportunity).length === 0 ? {} : { hot: true as const }),
    claims,
    products,
    ...(a.research.baseline === undefined || a.type !== "listicle" ? {} : { baseline: a.research.baseline }),
    ...(a.research.news === undefined ? {} : { news: a.research.news }),
    ...(a.research.mix === undefined ? {} : { mix: a.research.mix }), ages: agesOf(claims, a.now),
    pages: a.sitePages.filter((page) => typeof page.url !== "string" || !neverASource(page.url)).slice(0, PACK.pages).map((page) => {
      const answers = elsewhere.filter((each) => each.url === page.url).map((each) => each.question);
      return answers.length === 0 ? page : { ...page, answers };
    }),
    links: a.links.filter((link) => !neverASource(link.url)).map((link) => ({ url: link.url, label: link.label, purpose: link.source === "site" ? link.purpose : null })),
    questions,
    voice: chooseVoice({
      setting: a.writingVoice ?? null,
      voiceText: a.voice,
      category: a.category,
      question,
      type: a.type,
      language: a.locale?.language ?? "en",
    }),
    measurements: a.type === "research" ? measurementsOf(a.report) : null,
    ...(gaps.length === 0 ? {} : { gaps }),
    adds: packAdds({ facts, claims, topResults: a.research.topResults ?? [], newPage, reportCounts: !builtFromOutside(a.type, a.own) }),
  };
  const missing = missingFrom(pack, a.previousResearch ?? null);
  const corrections = correctionsFor({ report: a.report, knowledge: a.profile?.knowledge, target: [question, ...searches], language: a.locale?.language ?? "en" });
  // SPEC §7 (D47): a comparison short of an own price, or with no table for want of rivals, still gets a page as a Q&A,
  // which states no price. A table short only of `RESEARCH.optionsMin` options stays short, and the day goes on.
  const table = TEMPLATES.listicle.blocks.table;
  const noComparison = table !== undefined && comparisonTable(pack, table.rivals) === null;
  if (a.type === "listicle" && (missing.includes("own_price") || (missing.includes("options") && noComparison))) return buildPack({ ...a, type: "qa" });
  const ownData = !reportFactsAllowed(a.type) ? null : ownDataFact(a.report, [question, ...searches], business.name ?? business.domain, a.locale?.language);
  return { ...pack, missing, ...(corrections.length === 0 ? {} : { corrections }), ...(ownData === null ? {} : { ownData }) };
}

/** The pack as the row keeps it, read back. `null` on a row written before
 *  the pack, or whose blob this build does not recognise. */
export function readPack(meta: unknown): ContextPack | null {
  const pack = (meta as { pack?: unknown } | null)?.pack as Partial<ContextPack> | undefined;
  if (pack === undefined || pack === null || typeof pack !== "object") return null;
  if (pack.version !== 1 || typeof pack.type !== "string" || !Array.isArray(pack.facts) || !Array.isArray(pack.claims)) return null;
  if (Object.hasOwn(TEMPLATES, pack.type)) return pack as ContextPack;
  // A version an earlier rule wrote as an update reads as the type its page was first written as.
  const first = (pack as { live?: { type?: string } | null }).live?.type ?? "";
  return { ...(pack as ContextPack), type: Object.hasOwn(TEMPLATES, first) ? (first as WrittenType) : "documentation", refreshed: true };
}
