// BUILD §4.1: the screen's sections, built from the engine's own values, kept out of `store.ts` (a plain copy) and `run.ts` (an ordering of calls).
// Nothing here measures: it re-shapes, filters and labels, and a missing input is `null` or an empty list, never a zero.
import { AI_READER_AGENTS, AI_TRAINING_CRAWLERS, TRACKED_QUESTIONS_MAX } from "@/lib/config/constants";
import { addressesOf, domainOf, ownOf, type Own } from "@/lib/host";
import {
  cellForAnswer,
  engineColumns,
  overviewCellFor,
  type AiAnswersCard,
  type BatteryAnswers,
  type EngineCell,
} from "@/lib/market/questions/matrix";
import { rivalsNamed } from "@/lib/market/prompts/answer";
import type { Question } from "@/lib/market/questions/phrase";
import type { MarketSet } from "@/lib/market/questions/market-set";
import type { RivalCandidate } from "@/lib/market/rivals/derive";
import { isOwnDomain, registrableDomain } from "@/lib/market/rivals/domains";
import type { AccessRules } from "@/lib/egress/types";
import { measured, type Measured } from "@/lib/measure/measured";
import { outcomeOf } from "@/lib/measure/partition";
import type { Verdict } from "@/lib/measure/verdict";
import { isPlaceholder } from "@/lib/measure/placeholder";
import { copy } from "@/lib/presentation/copy";
import { fromStored } from "@/lib/presentation/generated";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import type { MarketAiAnswer, MarketSerp } from "@/lib/market/views";
import type { PageQuestionCandidate } from "@/lib/market/questions/tracked";
import type {
  AiAnswersSection,
  AnswerCell,
  PresenceSection,
  PageQuestionRow,
  PageQuestionsSection,
  PromptEngine,
  RetiredPageQuestion,
  StoredQuestion,
  StoredReport,
} from "./report";

/** The access rules as a report keeps them. */
export function accessRulesOf({ origin, absent, disallowsAll, disallowedAgents }: AccessRules): AccessRules {
  return { origin, absent, disallowsAll, disallowedAgents };
}

/** Whether a stored report still holds the raw robots rules. */
export function holdsRawRules(stored: unknown): boolean {
  return (stored as { robots?: { value?: { rules?: unknown } } } | null)?.robots?.value?.rules !== undefined;
}

/** A stored report without its raw rules, nor those of the original a re-score kept beside it. */
export function withoutRawRules(stored: Record<string, unknown>): Record<string, unknown> {
  const { robots, previous } = stored as { robots?: { value?: AccessRules }; previous?: Record<string, unknown> };
  return {
    ...stored,
    ...(robots?.value === undefined ? {} : { robots: { ...robots, value: accessRulesOf(robots.value) } }),
    ...(previous === undefined ? {} : { previous: withoutRawRules(previous) }),
  };
}

/** Which AI readers the home document's access rules block, in the pinned
 *  list's own order. `Verdict.blockedReaders` is the *count* of exactly
 *  this list — one measurement, two readings, and the count is not
 *  recomputed here. A policy that could not be read blocks nobody we can
 *  name: the empty list, beside a `blockedReaders` that is `unmeasured`,
 *  which is the pair that says "we could not tell". */
export function blockedAgentsOf(
  robots: Measured<AccessRules>
): readonly (typeof AI_READER_AGENTS)[number][] {
  if (robots.kind === "unmeasured") return [];
  const policy = robots.value;
  if (policy.absent) return [];
  if (policy.disallowsAll) return [...AI_READER_AGENTS];
  return AI_READER_AGENTS.filter((token) => policy.disallowedAgents[token] === true);
}

/** The training crawlers the access rules turn away by name: a founder's choice, shown and never counted. A blanket `Disallow` names nobody. */
export function trainingOptOutOf(
  robots: Measured<AccessRules>
): readonly (typeof AI_TRAINING_CRAWLERS)[number][] {
  if (robots.kind === "unmeasured" || robots.value.absent) return [];
  const policy = robots.value;
  return AI_TRAINING_CRAWLERS.filter((token) => policy.disallowedAgents[token] === true);
}

/** The category the profile inferred, shown beside the score. Unmeasured, empty or a placeholder (`<UNKNOWN>`) all read `null`: none may be guessed into one. */
export function categoryOf(market: Measured<MarketSet>): string | null {
  if (market.kind === "unmeasured") return null;
  const category = market.value.profile.category.trim();
  return isPlaceholder(category) ? null : category;
}

/** Whether the report's market stands, from the report alone: its searches, answers and rivals were measured in it, so none is drawn where it was withdrawn or never measured. */
export function marketStands(report: { market: Measured<unknown> }): boolean {
  return report.market.kind !== "unmeasured";
}

/** A part is cut off when the pass stopped at one of its two ceilings with its market read: a retry reads the market back, so one with none could ask nothing. */
export function cutByCeiling(report: { market: Measured<unknown>; stoppedReason: string | null }): boolean {
  return marketStands(report) && (report.stoppedReason === "time_ceiling" || report.stoppedReason === "spend_ceiling");
}

/** One question as the screen stores it: numbered, the wording behind `GeneratedText` (reached only through `renderQuestion`), and no volume.
 *  The one place the screen's projection of the twelve is built, so the two never disagree. */
function storedQuestionOf(question: Question, n: number): StoredQuestion {
  return {
    n,
    wording: fromStored("questions.wording", question.text),
    search: question.search.keyword,
  };
}

/** One rival's row of the dot matrix: the same twelve cells, read for that
 *  rival instead of for the customer. A cell's `citedDomains` carries the
 *  rival's own domain where the answer named it and nothing where it did
 *  not, so the row's "cited on n of m" count is a filter over the row
 *  itself and never a second measurement. `namesCustomer` is the
 *  customer's fact and stays `false` on every rival row. */
export function rivalCellsOf(cells: readonly AnswerCell[], rivalDomain: string): readonly AnswerCell[] {
  const rival = registrableDomain(rivalDomain);
  return cells.map((cell): AnswerCell => {
    if (cell.kind !== "answered") return cell;
    const cited = rival !== null && cell.citedDomains.some((domain) => isOwnDomain(domain, rival));
    return { kind: "answered", citedDomains: cited ? [rival as string] : [], namesCustomer: false };
  });
}

/** `AiAnswersCard` as the screen stores it, plus the measurement date, the customer's own domain and one row per rival for the dot matrix.
 *  §6.2's three columns travel with each row from the card; a question without a card row gets `engineColumns` of its own cell, one implementation.
 *  Rival rows count Google's answers alone, as the approved card renders; counting across engines would change a rendered figure.
 *  `null` where the twelve were never phrased: the section is absent and named, never an empty card. */
export function answersSectionOf(a: {
  card: AiAnswersCard;
  questions: Measured<Question[]>;
  rivals: readonly RivalCandidate[];
  ownDomain: Own;
  measuredAt: Date;
}): AiAnswersSection | null {
  if (a.questions.kind === "unmeasured") return null;

  const cells = a.card.rows.map((row) => row.cell);
  const rows = a.questions.value.map((question, index) => {
    const cell = cells[index] ?? ({ kind: "unmeasured", reason: "not_attempted" } as const);
    const engines = a.card.rows[index]?.engines ?? engineColumns({ overview: cell, ownDomain: a.ownDomain });
    return { question: storedQuestionOf(question, index + 1), cell, engines };
  });

  return {
    measuredSearches: a.card.measuredSearches,
    answeredSearches: a.card.answeredSearches,
    customerCitations: a.card.customerCitations,
    measuredAt: a.measuredAt,
    ownDomain: registrableDomain(domainOf(a.ownDomain)) ?? domainOf(a.ownDomain),
    rivals: a.rivals.map((rival) => ({ domain: rival.domain, cells: rivalCellsOf(cells, rival.domain) })),
    rows,
    coverage: a.card.coverage,
    reusedFrom: a.card.reusedFrom,
  };
}

/** Each answered column with the rivals its text named, read from what it said in `BATTERY_ENGINES` order; a column whose text was not read stays without. */
function withRivals(
  engines: readonly EngineCell[],
  said: readonly ({ text?: string; citedDomains: readonly string[] } | undefined)[],
  ownDomain: Own,
  rivals: readonly { name: string; domain: string }[] | null
): EngineCell[] {
  return engines.map((engine, j) => {
    const text = said[j]?.text;
    if (rivals === null || engine.cell.kind !== "answered" || text === undefined) return engine;
    return { ...engine, rivals: rivalsNamed({ text, citedDomains: said[j]?.citedDomains ?? [], ownDomain, rivals }) };
  });
}

type SerpRead = Measured<MarketSerp> | undefined;

/** What a result's AI Overview said, for `withRivals`. */
function overviewSaid(serp: SerpRead): { text?: string; citedDomains: readonly string[] } | undefined {
  return serp === undefined || serp.kind === "unmeasured" ? undefined : { text: serp.value.aiOverview.text, citedDomains: serp.value.aiOverview.referenceDomains };
}

/** The result is bought for the page's own search, so its rows are kept for the page's place, not only its AI cell. */
function organicOf(serp: SerpRead): PageQuestionRow["organic"] {
  if (serp === undefined || serp.kind === "unmeasured") return null;
  return serp.value.organic.flatMap((row) =>
    typeof row.url === "string" && row.url !== "" ? [{ url: row.url, position: row.position, ...(row.title ? { title: row.title } : {}) }] : []
  );
}

/** What a result or an answer read after the pass is read for. */
export interface LateReading {
  ownDomain: Own;
  siteName: string | null;
  town?: string;
  rivals: readonly { name: string; domain: string }[] | null;
}

/** A stored page question with its Google result read after the pass: only what that result says changes, and the battery's columns stand. */
export function withLateSerp(
  row: PageQuestionRow,
  serp: Measured<MarketSerp>,
  a: LateReading
): PageQuestionRow {
  const cell = overviewCellFor(serp, a.ownDomain, a.siteName, a.town);
  const engines = row.engines.map((engine) =>
    engine.engine === "ai_overview" ? withRivals([{ engine: engine.engine, cell }], [overviewSaid(serp)], a.ownDomain, a.rivals)[0]! : engine
  );
  return { ...row, cell, engines, organic: organicOf(serp) };
}

/** A stored page question with one engine's answer read after the pass: only that column changes, and only where it held no answer. */
export function withLateAnswer(row: PageQuestionRow, engine: PromptEngine, answer: MarketAiAnswer, a: LateReading): PageQuestionRow {
  const engines = row.engines.map((held) =>
    held.engine !== engine || held.cell.kind !== "unmeasured"
      ? held
      : withRivals([{ engine, cell: cellForAnswer(measured(answer, new Date()), a.ownDomain, a.siteName, a.town) }], [answer], a.ownDomain, a.rivals)[0]!
  );
  return { ...row, engines };
}

/** The page questions as the report stores them, beside the twelve, rows shaped by `engineColumns` like the card's.
 *  It counts nothing: the score's AI Presence counts are `aiAnswers`', and a second set here would invite the wrong sum.
 *  Numbered on from the twelve, since the screen draws one list and the cap is on it. `null` where none were asked or retired, never an empty section. */
export function pageQuestionsSectionOf(a: {
  asked: readonly (PageQuestionCandidate & { depth: number })[];
  /** One per asked question, in the order they were asked — the same
   *  positional pairing `serps` and `battery` keep for the twelve. */
  serps: readonly Measured<MarketSerp>[];
  battery: readonly BatteryAnswers[];
  retired: readonly RetiredPageQuestion[];
  /** How many questions the market itself contributed this week, so
   *  `tracked` is the whole set and not this half of it. */
  selected: number;
  ownDomain: Own;
  /** The site's name, as `namesSite` reads it; `null` where none is known. */
  siteName?: string | null;
  /** The one place a local business serves, where it serves one. */
  town?: string;
  /** The market's rivals each answer is read for; `null` where no market is concluded, which leaves `rivals` unread. */
  rivals?: readonly { name: string; domain: string }[] | null;
  measuredAt: Date;
}): PageQuestionsSection | null {
  if (a.asked.length === 0 && a.retired.length === 0) return null;

  const domain = registrableDomain(domainOf(a.ownDomain)) ?? domainOf(a.ownDomain);
  const ownDomain = ownOf({ domain, answersAt: addressesOf(a.ownDomain)[1] });
  const rows = a.asked.map((candidate, index): PageQuestionRow => {
    const cell = overviewCellFor(a.serps[index], ownDomain, a.siteName ?? null, a.town);
    const serp = a.serps[index];
    return {
      publicationId: candidate.publicationId,
      liveUrl: candidate.liveUrl,
      question: {
        n: a.selected + index + 1,
        wording: fromStored("questions.wording", candidate.question),
        search: candidate.search,
      },
      cell,
      engines: withRivals(
        engineColumns({
          overview: cell,
          ...(a.battery[index] === undefined ? {} : { battery: a.battery[index] as BatteryAnswers }),
          ownDomain,
          siteName: a.siteName ?? null,
          town: a.town,
        }),
        [
          overviewSaid(serp),
          ...[a.battery[index]?.aiMode, a.battery[index]?.chatgpt].map((m) => (m === undefined || m.kind === "unmeasured" ? undefined : m.value)),
        ],
        ownDomain,
        a.rivals ?? null
      ),
      organic: organicOf(serp),
      depth: candidate.depth,
    };
  });

  return {
    measuredAt: a.measuredAt,
    ownDomain: domain,
    tracked: a.selected + rows.length,
    cap: TRACKED_QUESTIONS_MAX,
    rows,
    retired: a.retired,
  };
}

/** Each result card's figure, `null` where it counted over no search: nothing measured is said plainly, never as a count. */
export function aiFigureOf(section: AiAnswersSection | null): string | null {
  return section === null || section.answeredSearches === 0 ? null : copy("report.figure.of", { count: String(section.customerCitations), total: String(section.answeredSearches) });
}

export function presenceFigureOf(section: PresenceSection | null): string | null {
  return section === null || section.measuredSearches === 0 ? null : copy("report.figure.of", { count: String(section.you.top10Count), total: String(section.measuredSearches) });
}

/** The longest quote the card shows, in characters: one sentence, never a page. */
const QUOTE_MAX = 240;

/** A node of the parsed answer, as far as a quote reads it. */
type Md = { type: string; value?: string; children?: Md[] };

/** Citation markers the Markdown parser reads as words: `[1]`, `[1, 2]`, `[1-3]`, `[^note]`, `【1】`, `^1^`, and a
 *  superscript number, except a unit's own power ("m²"). */
const CITATION = /\[\^[^\]]*\]|\[\d+(?:\s*[,–-]\s*\d+)*\]|【[^】]*】|\^\d+\^|(?<!\b(?:[kcmd]?m|ft|in|yd|mi))[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g;

/** A link whose words are only a citation number: the citation, not the answer's words. */
const CITATION_LINK = /^\s*[[【]?\^?\d+(?:\s*[,–-]\s*\d+)*[\]】]?\s*$/;

/** What a quote may not hold after the parse: an address, a bracket or one emptied of its citations, a tag, note or strikethrough mark, a table bar or a list mark. */
const NOT_WORDS = /https?:|www\.|[[\]【】<>|*^]|\([^\p{L}\p{N}]*\)|~~|^(?:\d+[.)]|[•+–-])\s/u;

/** A phrase's own words: a link keeps its words, a line break is a space, and images, raw HTML and anything else go. */
function wordsOf(node: Md, bold: string[]): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value ?? "";
  // A superscript's number would read as the answer's own word, so it marks the sentence as no clean quote.
  if (node.type === "html") return /^<sup\b/i.test(node.value ?? "") ? "<" : " ";
  if (node.type === "break") return " ";
  if (!["strong", "emphasis", "link", "linkReference"].includes(node.type)) return "";
  const words = (node.children ?? []).map((child) => wordsOf(child, bold)).join("");
  if (node.type.startsWith("link") && CITATION_LINK.test(words)) return "";
  if (node.type === "strong") bold.push(words.trim());
  return words;
}

/** The answer's paragraphs in order, list items and quotes included; headings, code and tables are not prose. */
function paragraphsOf(node: Md): Md[] {
  if (node.type === "paragraph") return [node];
  return ["root", "list", "listItem", "blockquote"].includes(node.type) ? (node.children ?? []).flatMap(paragraphsOf) : [];
}

/** The first sentence of the answer's first paragraph that holds words, with the names it set in bold; `null` where that is no clean sentence. */
function sentenceOf(raw: string, language?: string): { text: string; bold: string[] } | null {
  const tree = fromMarkdown(raw, { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] }) as Md;
  for (const paragraph of paragraphsOf(tree)) {
    const bold: string[] = [];
    // A mark that starts a word (".NET", ".io") keeps the space before it.
    const said = (paragraph.children ?? []).map((child) => wordsOf(child, bold)).join("");
    // A footnote's own definition is a source, not the answer.
    if (/^\s*\[\^[^\]]*\]:/.test(said)) continue;
    const words = said.replace(CITATION, "").replace(/\s+/g, " ").replace(/ ([.,!?;:)])(?= |$|[.,!?;:)])/g, "$1").trim();
    if (words === "") continue;
    // The platform's sentence rules hold in any script and leave the answer's own "e.g." a word; a quote is a whole sentence.
    const text = [...new Intl.Segmenter(language, { granularity: "sentence" }).segment(words)][0]?.segment.trim();
    if (text === undefined || !/[.!?。！？؟…]["”’»)]?$/u.test(text) || text.length > QUOTE_MAX || text.split(" ").length < 4 || NOT_WORDS.test(text)) return null;
    // A cut after an initial or a short title ("J.", "Dr.", "z.") is half a sentence when the paragraph goes on.
    const last = [...new Intl.Segmenter(language, { granularity: "word" }).segment(text)].filter((w) => w.isWordLike).at(-1)?.segment ?? "";
    if (text.length < words.length && text.endsWith(`${last}.`) && /^(?:\p{L}|\p{Lu}\p{Ll}{1,2})$/u.test(last)) return null;
    return { text, bold: bold.filter((name) => name !== "" && text.includes(name)) };
  }
  return null;
}

/** One AI answer's first sentence, quoted as it was written, with the search
 *  it was asked for and the names the answer itself set in bold. The first
 *  answer that named a competitor and kept its text; `null` where no answer
 *  kept any, so nothing is ever made up. */
export function answerQuoteOf(
  section: AiAnswersSection,
  serps: StoredReport["serps"],
  language?: string
): { search: string; text: string; bold: readonly string[] } | null {
  for (const [i, row] of section.rows.entries()) {
    if (row.cell.kind !== "answered" || row.cell.citedDomains.length === 0) continue;
    const serp = serps[i];
    const raw = serp !== undefined && serp.kind !== "unmeasured" ? serp.value.aiOverview.text : undefined;
    const quote = raw === undefined ? null : sentenceOf(raw, language);
    if (quote === null) continue;
    return { search: row.question.search, text: quote.text, bold: [...new Set(quote.bold)] };
  }
  return null;
}

/** Whether a section or a factor of a stored report is missing. The twelve are a battery, not a section: they miss only when none was measured.
 *  The late reads decide a stored pass's status again with this. */
export function sectionMissingOf(
  r: Pick<StoredReport, "ownRanked" | "market" | "questions" | "serps"> & { aiAnswers: unknown; presence: unknown; verdict: Pick<Verdict, "missing"> }
): boolean {
  const noQuestionMeasured = r.serps.length > 0 && r.serps.every((serp) => serp.kind === "unmeasured");
  return r.aiAnswers === null || r.presence === null || r.verdict.missing.length > 0 || !outcomeOf(r.ownRanked).read || r.market.kind === "unmeasured" || r.questions.kind === "unmeasured" || noQuestionMeasured;
}
