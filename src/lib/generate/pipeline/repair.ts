// A stopped draft is repaired from its failures, not re-rolled blind.
//
// Two things, both read off the battery's own failures:
//
//   1. **A repair in code** for the rules whose breach is mechanical. Nothing here writes a word: a repair drops a
//      sentence (and the paragraph or section it leaves broken), or links a figure to the page that states it. The battery
//      then reads the repaired text again, so a repair is never trusted.
//
//   2. **What the next attempt is told** (`fixNotes`): each rule the page broke and the sentences that broke it, so a
//      regeneration is written against its failures rather than from the same inputs blind.
//
// Deterministic, no I/O. The rules' own text model (`../rules/text.ts`) is the only notion of a block and a sentence
// used here, so a repair and the check that reads it cannot disagree about where a sentence ends.
import type { Instead } from "../claims/fit";
import { literalClaimMatch } from "../claims/literal";
import { widenNumberLinks } from "../links/text";
import { isYear, pageTraceableNumerals, poolPassages, untraceableIn, withheldMeasurements, type BriefRuleInputs } from "../rules/brief";
import { figuresOf, isStatedFigure, ownMeasurementIn } from "../rules/figures";
import { urlKey } from "../links/select";
import { hostOf } from "@/lib/host";
import { answerBoxOf, renumberSteps } from "../rules/blocks";
import { namesBrand } from "../rules/brand";
import { checkUnsourcedTestimonial, quotable, quotationsIn } from "../rules/people";
import type { ProseRuleInputs } from "../rules/prose";
import { leansBack } from "../rules/standalone";
import { checkRivalSource, factPageKeys, hostToken, labelOf, unsourcedRivalFigure } from "../rules/rivals";
import { blocksOf, hasLink, laidWords, linksOf, pageText, renderOf, sentencesOf, sourceBlocksOf, splitSentences, type PageWords } from "../rules/text";
import type { HardRule, RuleFailure } from "../rules/types";
import { languagePack, speaksAsWe } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { GENERIC_TOKENS } from "@/lib/market/questions/select";
import { escapeRegExp } from "@/lib/regexp";
import { topicWords } from "../rules/gaps";
import type { Template } from "../templates";
import type { ContextPack } from "./pack";
import { isSentence, linkedPassage, sourceSentence } from "./compose";
import { opensOnProduct } from "./source-tier";
import type { PageParts } from "./write";

/** The rules a repair in code is tried for, in the order it is applied. */
export const MECHANICAL_RULES: readonly HardRule[] = Object.freeze([
  "traceable_numerals",
  // A rival's figure left without its page is linked to the fact's page that states it; a sentence still unsourced is
  // dropped. The FAQ is the fix call's.
  "rival_claim",
  // A sentence the fit check named is put in the words it gave, or dropped where it gave none code can keep; every
  // business sentence of a list page it could not read is dropped. The whole short answer is never dropped.
  "fit_claim",
  // A sentence stating a do-not-claim entry word for word is dropped, so the customer's no costs no fix call.
  "do_not_claim",
] as const);

/** A rule the first attempt broke and the sentences that broke it, as the
 *  next attempt's prompt carries them. Model-facing only, never shown. */
export interface FixNote {
  rule: HardRule;
  sentences: string[];
}

/** What the rules about the business's own name read. */
export interface SiteNames {
  businessName: string | null;
  domain: string;
}

/** One rule's repair, as the row records it (`drafts.meta.repairs`). */
export interface RepairRecord {
  rule: HardRule;
  cleared: boolean;
  /** The sentences the repair dropped, where it records them. */
  dropped?: string[];
  /** The sentences that said more than is known, each with what stands in its place. */
  corrected?: Correction[];
  /** Why a repair did not clear its rule, so a stop is read off its row: it edited nothing, or the rule's failures it left;
   *  for a rival figure, the sentences stating it and the rivals the check read. */
  unchanged?: true;
  left?: (NonNullable<RuleFailure["detail"]> | RuleFailure)[];
  sentences?: string[];
  rivals?: string[];
}

export interface Correction { from: string; to: string }

/** One rule's record, from the failures the repaired text `again` still has (`null`: the repair edited nothing). */
export function repairRecordOf(rule: HardRule, dropped: string[] | undefined, repaired: string, again: readonly RuleFailure[] | null, rivals: readonly string[]): RepairRecord {
  const left = (again ?? []).filter((failure) => failure.rule === rule).map((failure) => failure.detail ?? failure);
  const figures = left.flatMap((detail) => ("figure" in detail && typeof detail.figure === "string" && detail.figure !== "" ? [detail.figure] : []));
  const said = rule === "rival_claim" ? { sentences: sentencesOf(repaired).filter((s) => figures.some((figure) => numeralRe(figure).test(s.text))).slice(0, NOTE_SENTENCES_MAX).map((s) => s.raw), rivals: [...rivals] } : {};
  return { rule, cleared: again !== null && left.length === 0, ...(dropped === undefined ? {} : { dropped }), ...(again === null ? { unchanged: true as const } : left.length === 0 ? {} : { left, ...said }) };
}

export interface RepairInputs {
  brief: BriefRuleInputs;
  /** The customer's own pages the page's facts were read from, by address,
   *  with the text the measurement read on them. */
  sources: readonly { url: string; text: string }[];
  /** The rivals recorded for the site, for the rival-figure repair; the business's own pages (`domain`) never source one's figure. */
  rivals?: readonly string[]; domain?: string;
  /** Every product the page may name, this business among them: what a sentence of the short answer names to stand alone. */
  products?: readonly { domain: string; name?: string | null }[];
  /** What the prose check reads, so a phrase it counts too often is dropped by its own count. */
  prose?: ProseRuleInputs;
  /** The sentences the fit check named (`fit_claim`'s `detail.sentences`). */
  fit?: readonly string[];
  /** What the fit check gave to stand for each sentence that says more than is known. */
  instead?: Instead;
  /** The free first page, whose judgement reads again what a drop leaves: a named sentence goes alone, and a named heading with its section. */
  judgedAgain?: true;
  /** The customer's do-not-claim list. */
  doNotClaim?: readonly string[];
  /** The heading code lays the page's table under, once the words are settled. */
  tabled?: string;
}

/** A table's row, and the rule under its header. */
const TABLE_ROW_RE = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE_RE = /^[ \t|:-]+$/;
/** The block markers a sentence edit keeps: a quote, a heading, a list item. */
const MARKER_RE = /^[ \t]*(?:>[ \t]?|#{1,6}[ \t]+|(?:[-*+]|\d+[.)])[ \t]+)/;
const NOTE_SENTENCES_MAX = 5;

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
const wordsOf = (markdownFragment: string): string => collapse(renderOf(markdownFragment));

/** The numeral standing alone — not the "12" inside "120" or "1.25", and not the "2" glued into
 * "B2B". */
function numeralRe(raw: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\d.,])${escapeRegExp(raw)}(?![\\p{L}\\d])`, "u");
}

interface Edit { from: number; to: number; text: string }

function applyEdits(markdown: string, edits: readonly Edit[]): string {
  let out = markdown;
  for (const edit of [...edits].sort((x, y) => y.from - x.from)) {
    out = out.slice(0, edit.from) + edit.text + out.slice(edit.to);
  }
  return out.replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "");
}

/** A sentence of one word, in any language: "Yes.", "Nein." */
const ONE_WORD_RE = /^\p{L}+[.!]?$/u;

/** Each sentence of each block outside a table through `fn`: a string replaces it, `null` drops it. A table's rows are
 *  never sentences, and a heading's own words are never dropped. What a drop leaves is judged by position, so it holds in
 *  any language: a block that loses any sentence but its last goes whole, and a section that loses its first paragraph
 *  goes with its heading. Kept: the short answer up to a lost sentence and from the next that opens on one of `products`, so
 *  none is read as being about another; where its first is lost the answer as it stands, for the check to stop, or
 *  without it (`unchecked`: no check reads the page for that sentence again);
 *  a section whose table answers its heading, `tabled` naming the one code lays later; and the page's closing line.
 *  With `leans` a lost sentence takes only the ones after it that lean on it, and the one word before it ("Yes.") that is an
 *  answer only with it, and its section stands on what is left. */
function mapSentences(markdown: string, fn: (piece: string, heading: boolean) => string | null, tabled?: string, unchecked = false, leans?: (piece: string) => boolean, products: RepairInputs["products"] = []): string {
  const blocks = sourceBlocksOf(markdown).map((block) => {
    const marker = MARKER_RE.exec(block.raw)?.[0] ?? "", level = marker.trim().startsWith("#") ? marker.trim().length : 0;
    const table = TABLE_ROW_RE.test(block.raw.split("\n")[0]!);
    const pieces = table ? [] : splitSentences(block.raw.slice(marker.length));
    const mapped = pieces.map((piece) => fn(piece, level > 0) ?? (level > 0 ? piece : null));
    if (leans !== undefined) {
      for (let n = 1; n < mapped.length; n++) if (mapped[n - 1] === null && leans(pieces[n]!)) mapped[n] = null;
      for (let n = 1; n < mapped.length; n++) if (mapped[n] === null && ONE_WORD_RE.test(wordsOf(pieces[n - 1]!))) mapped[n - 1] = null;
    }
    const lost = mapped.indexOf(null), answer = markdown.slice(0, block.from).trim() === ":::answer";
    if (answer && lost > 0) for (let n = lost + 1; n < mapped.length; n++) if (mapped[n - 1] === null && !opensOnProduct(wordsOf(pieces[n]!), products)) mapped[n] = null;
    const kept = lost === -1 ? mapped : answer && lost === 0 && !unchecked ? pieces : lost === pieces.length - 1 ? mapped.slice(0, lost) : answer || leans !== undefined ? mapped.filter((piece) => piece !== null) : [];
    const text = kept.length === 0 ? "" : marker + kept.join(" ");
    return { ...block, level, table, paragraph: marker === "" && !table, text: kept.every((piece, n) => piece === pieces[n]) && kept.length === pieces.length ? block.raw : text };
  });
  if (leans !== undefined) blocks.forEach((block, at) => {
    const next = blocks[at + 1], boxed = markdown.slice(0, block.from).trim() === ":::answer";
    if (block.paragraph && !boxed && next?.paragraph === true && next.text === "" && ONE_WORD_RE.test(wordsOf(block.raw))) block.text = "";
  });
  const closing = blocks.map((block) => block.paragraph).lastIndexOf(true);
  const edits: Edit[] = [];
  for (let at = 0; at < blocks.length; at++) {
    const block = blocks[at]!, heading = blocks[at - 1];
    if (block.text === block.raw) continue;
    const next = blocks.findIndex((each, n) => n > at && each.level > 0 && each.level <= (heading?.level ?? 0));
    const end = next === -1 ? blocks.length : next;
    const opens = block.text === "" && block.paragraph && heading !== undefined && heading.level > 0;
    // What is left of the section: never the list a lost line led into, a heading alone or the page's closing line.
    const led = block.raw.endsWith(":") ? blocks.findIndex((each, n) => n > at && (each.paragraph || each.table || each.level > 0)) : at + 1;
    const left = leans === undefined || led === -1 ? undefined : blocks.slice(led, end).find((each, n) => each.text !== "" && each.level === 0 && led + n !== closing);
    const stands = left !== undefined && !leans!(left.text);
    if (opens && !stands && wordsOf(heading.raw) !== tabled && !blocks.slice(at, end).some((each) => each.table)) {
      const last = closing > at && closing < end ? closing : end;
      edits.push({ from: heading.from, to: blocks[last - 1]!.to, text: "" });
      at = last - 1;
      continue;
    }
    // A list item goes with its line break, so its list stays one list.
    edits.push({ from: block.from, to: block.text === "" && !block.paragraph && markdown[block.to] === "\n" ? block.to + 1 : block.to, text: block.text });
    // The list or quote a lost line led into goes with it.
    if (!block.paragraph || !block.raw.endsWith(":") || block.text.endsWith(":")) continue;
    for (let led = blocks[at + 1]; led !== undefined && !led.paragraph && !led.table && led.level === 0; led = blocks[at + 1]) {
      edits.push({ from: led.from, to: led.to, text: "" });
      at++;
    }
  }
  return applyEdits(markdown, edits);
}

/** The figures in a sentence the traceable-numerals rule fails it for. */
function untraceable(piece: string, traceable: ReadonlySet<string>, brief: BriefRuleInputs): { raw: string; values: string[] }[] {
  return hasLink(piece) && brief.sources === undefined ? [] : untraceableIn(wordsOf(piece), traceable, brief.language);
}

/** The customer's page that states this figure as the sentence uses it —
 *  the numeral with the word beside it, so a "2024" in a footer is never
 *  taken as the source of "2024 customers". `null` where none does. */
function sourceOf(raw: string, words: string, sources: RepairInputs["sources"]): string | null {
  const at = numeralRe(raw).exec(words);
  if (at === null) return null;
  const after = /^\s*(%|\p{L}+)/u.exec(words.slice(at.index + raw.length))?.[1];
  const before = /(\p{L}+)\s*$/u.exec(words.slice(0, at.index))?.[1];
  const needle = after === "%" ? `${raw}%` : after !== undefined ? `${raw} ${after}` : before !== undefined ? `${before} ${raw}` : null;
  // A price in its currency is specific alone: "€29 a month" is what "Lite €29 /month" states.
  for (const each of [needle, /^[$€£]/.test(raw) ? raw : null]) {
    // On number boundaries, so "4 of" is never read off "14 of".
    const states = each === null ? null : new RegExp(`(?<![\\p{L}\\d.,])${escapeRegExp(each.toLowerCase())}(?![\\p{L}\\d])`, "u");
    const url = states === null ? undefined : sources.find((source) => states.test(collapse(source.text).toLowerCase()))?.url;
    if (url !== undefined) return url;
  }
  return null;
}

/** The cited claim in its source's own sentence, for one the writer gave a figure its source does not state: it shares
 *  another figure with it, and the page does not carry it yet. `null` where none does. */
function ownSentence(piece: string, page: string, brief: BriefRuleInputs, language: Language): string | null {
  const cited = new Set(linksOf(piece).map(urlKey));
  const said = new Set(figuresOf(wordsOf(piece), language).flatMap((figure) => figure.values));
  const claims = (brief.marketFacts ?? []).filter((fact) => cited.has(urlKey(fact.url)) && !page.includes(fact.passage) && figuresOf(fact.passage, language).some((figure) => figure.values.some((value) => said.has(value))));
  return sourceSentence(claims, page);
}

function repairNumerals(markdown: string, inputs: RepairInputs): string {
  const traceable = pageTraceableNumerals(markdown, inputs.brief);
  const withheld = withheldMeasurements(inputs.brief), language = inputs.prose?.language ?? "en";
  const laid = laidWords(inputs.brief.answerCounts);
  let page = markdown;
  return mapSentences(markdown, (piece) => {
    if (laid(piece)) return piece;
    // The site's own measurement on a page that is not research goes with its sentence; linking it
    // to the report would still state it.
    if (ownMeasurementIn(wordsOf(piece), withheld) !== null) return null;
    const figures = untraceable(piece, traceable, inputs.brief);
    if (figures.length === 0) return piece;
    const words = wordsOf(piece);
    let out = piece;
    for (const figure of figures) {
      const url = sourceOf(figure.raw, words, inputs.sources);
      // A figure no page of theirs states is dropped with its sentence, as is one beside a link that does not state it.
      if (url === null || hasLink(piece)) {
        const own = ownSentence(piece, page, inputs.brief, language);
        page += `\n${own ?? ""}`;
        return own;
      }
      out = out.replace(numeralRe(figure.raw), `[${figure.raw}](${url})`);
    }
    // A link's text is never a bare figure — it takes in the words the figure counts.
    return widenNumberLinks(out);
    // A figure with no source goes with its sentence, never with the point it stood in.
  }, inputs.tabled, false, (piece) => leansBack("", wordsOf(piece), language), inputs.products);
}

/** A rival's figure with no fact's page beside it, linked to the page among the facts' that states it as the sentence
 *  uses it, the named rival's own first. One no page states is left for the battery; a table is left whole. */
function repairRivalFigures(markdown: string, inputs: RepairInputs): string {
  const rivals = inputs.rivals ?? [], pages = factPageKeys(inputs.sources.map((source) => source.url));
  if (rivals.length === 0) return markdown;
  return mapSentences(markdown, (piece) => {
    const text = wordsOf(piece);
    const figure = unsourcedRivalFigure({ text, hasLink: hasLink(piece), links: linksOf(piece) }, rivals, pages);
    if (figure === null) return piece;
    const named = rivals.map((rival) => rival.trim().toLowerCase().split(/[.\s]/)[0] ?? "").filter((label) => label.length > 2 && text.toLowerCase().includes(label));
    const own = (url: string) => named.some((label) => hostOf(url).includes(label));
    const d = inputs.domain === undefined ? undefined : hostOf(inputs.domain);
    const theirs = inputs.sources.filter((source) => d === undefined || (hostOf(source.url) !== d && !hostOf(source.url).endsWith(`.${d}`)));
    const url = sourceOf(figure, text, theirs.sort((a, b) => Number(own(b.url)) - Number(own(a.url))));
    return url === null ? piece : piece.replace(numeralRe(figure), `[${figure}](${url})`);
  });
}

/** The page without each sentence whose rival figure `rival_claim` still fails when handed it alone; a table keeps its
 *  block and loses only such a row. */
function withoutUnsourcedRivals(markdown: string, inputs: RepairInputs): string {
  const factPages = [...inputs.sources.map((source) => source.url), ...(inputs.brief.marketFacts ?? []).map((fact) => fact.url)];
  const laid = laidWords(inputs.brief.answerCounts);
  const fails = (piece: string): boolean => !laid(piece) && checkRivalSource({ markdown: piece, rivals: [...(inputs.rivals ?? [])], factPages }) !== null;
  return mapSentences(withoutRows(markdown, (_, raw) => fails(raw)).markdown, (piece) => (fails(piece) ? null : piece), inputs.tabled, false, undefined, inputs.products);
}

/** The repairable rules among a battery's failures, in repair order; `further`: a claim that goes too far fails nothing and is put right all the same. */
export function repairable(failed: readonly RuleFailure[], further = false): HardRule[] {
  const rules = new Set([...failed.map((failure) => failure.rule), ...(further ? ["fit_claim" as const] : [])]);
  return MECHANICAL_RULES.filter((rule) => rules.has(rule));
}

/** The page with each named rule repaired in code, with the sentences each repair dropped where it records them. Returns the
 *  input unchanged where no repair applied; the caller re-runs the battery. */
export function repairRecorded(markdown: string, rules: readonly HardRule[], inputs: RepairInputs): { markdown: string; dropped: Partial<Record<HardRule, string[]>>; corrected?: Correction[] } {
  const dropped: Partial<Record<HardRule, string[]>> = {};
  let corrected: Correction[] = [];
  let out = markdown;
  for (const rule of MECHANICAL_RULES) {
    if (!rules.includes(rule)) continue;
    if (rule === "traceable_numerals") {
      out = repairNumerals(out, inputs);
    } else if (rule === "rival_claim") {
      out = withoutUnsourcedRivals(repairRivalFigures(out, inputs), inputs);
    } else if (rule === "fit_claim") {
      const named = inputs.fit ?? [];
      const unfit: { markdown: string; dropped: string[]; corrected?: Correction[] } = inputs.instead !== undefined ? withInstead(out, inputs) : inputs.judgedAgain === true ? withoutUnfit(out, withSections(out, named), inputs.tabled, inputs.products, () => false) : withoutUnfit(out, named, inputs.tabled, inputs.products);
      out = unfit.markdown;
      if (unfit.dropped.length > 0) dropped.fit_claim = unfit.dropped;
      corrected = unfit.corrected ?? [];
    } else {
      const claimed = withoutClaimed(out, inputs.doNotClaim ?? [], inputs.tabled, inputs.products);
      out = claimed.markdown;
      if (claimed.dropped.length > 0) dropped.do_not_claim = claimed.dropped;
    }
  }
  // A step dropped with its sentence leaves no gap in the count.
  return { markdown: out === markdown ? out : renumberSteps(out), dropped, ...(corrected.length === 0 ? {} : { corrected }) };
}

/** `to` with each link of `piece` on the longest run of its label's words that `to` still says and that says something; a link with none is not
 *  carried. */
function relinked(piece: string, to: string, language: Language): string {
  const { stopWords } = languagePack(language), says = (run: string): boolean => (run.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).some((word) => !stopWords.has(word));
  let out = to;
  for (const [, label = "", url = ""] of piece.matchAll(/\[([^\]\n]*)\]\(([^)\s]+)\)/g)) {
    const words = wordsOf(label).split(" "), least = Math.min(2, words.length);
    const runs = words.flatMap((_, less) => (words.length - less < least ? [] : Array.from({ length: less + 1 }, (_, at) => words.slice(at, at + words.length - less).join(" "))).filter(says));
    const bare = out.replace(/\[[^\]\n]*\]\([^)\s]+\)/g, (link) => " ".repeat(link.length));
    const run = runs.map((said) => ({ said, at: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(said)}(?![\\p{L}\\p{N}])`, "u").exec(bare)?.index })).find(({ at }) => at !== undefined);
    if (run?.at !== undefined) out = `${out.slice(0, run.at)}[${run.said}](${url})${out.slice(run.at + run.said.length)}`;
  }
  return out;
}

/** A text with each sentence of `instead` put in the words given for it, its links kept; one with none, or whose words state a figure
 *  no source holds, deny the customer's no or stand in a table, is dropped with what leans on it. The short answer gives up its first
 *  sentence too, while another still answers. */
export function withInstead(markdown: string, inputs: RepairInputs): { markdown: string; dropped: string[]; corrected: Correction[] } {
  const instead = new Map(Object.entries(inputs.instead ?? {})), language = inputs.prose?.language ?? "en", corrected: Correction[] = [];
  const traceable = pageTraceableNumerals(markdown, inputs.brief), factPages = [...inputs.sources.map((source) => source.url), ...(inputs.brief.marketFacts ?? []).map((fact) => fact.url)];
  const sound = (piece: string): boolean => untraceable(piece, traceable, inputs.brief).length === 0 && checkRivalSource({ markdown: piece, rivals: [...(inputs.rivals ?? [])], factPages }) === null && literalClaimMatch(wordsOf(piece), inputs.doNotClaim ?? []) === null;
  const put = mapSentences(markdown, (piece) => {
    const from = wordsOf(piece), to = relinked(piece, wordsOf(instead.get(from) ?? ""), language);
    if (to === "" || from === inputs.tabled || !sound(to)) return piece;
    corrected.push({ from, to: wordsOf(to) });
    return to;
  }, inputs.tabled);
  const left = [...instead.keys()].filter((from) => !corrected.some((each) => each.from === from));
  const without = (unchecked: boolean) => withoutUnfit(put, left, inputs.tabled, inputs.products, (piece) => leansBack("", piece, language), unchecked);
  const bare = without(true), answered = (answerBoxOf(bare.markdown) ?? "").trim() !== "" || (answerBoxOf(put) ?? "").trim() === "";
  return { ...(answered ? bare : without(false)), corrected };
}

/** What a source is called on a page: its host's name, or its title's last part where its address spells that ("LogicStack"). */
function namesOf(claim: { url: string; title: string }): RegExp[] {
  const letters = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const part = claim.title.split(/\s*\|\s*|\s+(?:[-–—·]|&[mn]dash;)\s+/).slice(1).at(-1)?.trim() ?? "";
  const words = part.split(/\s+/), label = letters(labelOf(hostOf(claim.url)));
  // "Pew Research" names pewresearch.org as "Pew Research Center" does; a German name may take a genitive s.
  const said = words.length > 4 ? [] : words.map((_, at) => words.slice(0, words.length - at).join(" ")).filter((name, at) => letters(name) !== "" && (at === 0 ? letters(claim.url).includes(letters(name)) || letters(name).startsWith(label) : letters(name).startsWith(label)));
  return [...said.map((name) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?!(?!s(?!\\p{L}))[\\p{L}\\p{N}])`, "u")), hostToken(hostOf(claim.url))];
}

/** The page with each sentence that names an outside source beside its figure or quotation linked to it on that name, and
 *  each that reports another of its facts as its word (`credits`). One that credits it with a quotation no claim holds goes. No word is written. */
export function withNamedSourcesLinked(markdown: string, claims: readonly Pick<ContextPack["claims"][number], "url" | "title" | "passage" | "product">[], language: Language, tabled?: string): string {
  const sources = claims.filter((claim) => claim.product === undefined).map((claim) => ({ ...claim, names: namesOf(claim), words: topicWords(`${claim.title} ${claim.passage}`), quote: quotable(claim.passage), values: new Set(figuresOf(claim.passage, language).filter((figure) => isStatedFigure(claim.passage, figure, language) && !isYear(figure.raw)).flatMap((figure) => figure.values)) }));
  const { credits } = languagePack(language), held = claims.map((claim) => quotable(`${claim.title} ${claim.passage}`));
  return mapSentences(markdown, (piece, heading) => {
    const text = wordsOf(piece);
    if (heading || speaksAsWe(text)) return piece;
    const bare = piece.replace(/`[^`]+`|\[[^\]\n]*\]\([^)\s]+\)/g, (kept) => " ".repeat(kept.length));
    const quotes = quotationsIn(text), values = figuresOf(text, language).flatMap((figure) => figure.values), words = topicWords(text);
    let invented = false;
    const said = sources.flatMap((source) => {
      const at = source.names.map((name) => name.exec(bare)).find((match) => match !== null);
      if (at === undefined) return [];
      const credited = credits.test(collapse(`${bare.slice(0, at.index)}¤${bare.slice(at.index + at[0].length)}`)), name = topicWords(at[0]);
      invented ||= credited && quotes.some((quote) => !held.some((words) => words.includes(quote)));
      if (linksOf(piece).some((link) => hostOf(link) === hostOf(source.url))) return [];
      const exact = quotes.some((quote) => source.quote.includes(quote)) || values.some((value) => source.values.has(value));
      const shared = [...words].filter((word) => source.words.has(word) && !name.has(word)).length;
      return exact || (credited && shared >= 3) ? [{ at, url: source.url, rank: shared + (exact ? 100 : 0) }] : [];
    });
    if (invented) return null;
    const best = said.sort((x, y) => y.rank - x.rank)[0];
    return best === undefined ? piece : `${piece.slice(0, best.at.index)}[${best.at[0]}](${best.url})${piece.slice(best.at.index + best.at[0].length)}`;
  }, tabled, true, (piece) => leansBack("", wordsOf(piece), language));
}

/** The page without each sentence that states a do-not-claim entry word for word, and the sentences dropped. */
export function withoutClaimed(markdown: string, list: readonly string[], tabled?: string, products?: RepairInputs["products"]): { markdown: string; dropped: string[] } {
  return withoutSentences(markdown, (words) => list.length > 0 && literalClaimMatch(words, list) !== null, tabled, false, products);
}

/** The page and its FAQ without each sentence the writer wrote about its own inputs (`writerNotes`); a FAQ answer left
 *  empty goes with its question. Only the count is logged. */
export function withoutWriterNotes<Q extends { answer: string }>(markdown: string, faq: readonly Q[], notes: RegExp | undefined, tabled?: string): { markdown: string; faq: Q[]; dropped: number } {
  if (notes === undefined) return { markdown, faq: [...faq], dropped: 0 };
  let dropped = 0;
  const drop = (text: string): string => {
    const out = mapSentences(text, (piece, heading) => (heading || !notes.test(wordsOf(piece)) ? piece : (dropped++, null)), tabled, true);
    return out === text ? text : renumberSteps(out);
  };
  const out = { markdown: drop(markdown), faq: faq.map((entry) => ({ ...entry, answer: drop(entry.answer) })).filter((entry) => entry.answer.trim() !== ""), dropped };
  if (dropped > 0) console.log(JSON.stringify({ event: "writer_note_dropped", count: dropped }));
  return out;
}

/** The page without each sentence `drops` takes, by the reader's words, and the sentences dropped. */
function withoutSentences(markdown: string, drops: (words: string) => boolean, tabled?: string, unchecked = false, products?: RepairInputs["products"], leans?: (piece: string) => boolean): { markdown: string; dropped: string[] } {
  const named: string[] = [];
  const out = mapSentences(markdown, (piece, heading) => {
    if (!drops(wordsOf(piece))) return piece;
    if (heading) return (console.log(JSON.stringify({ event: "repair_heading_kept", heading: wordsOf(piece) })), piece);
    named.push(wordsOf(piece));
    return null;
  }, tabled, unchecked, leans && ((piece) => leans(wordsOf(piece))), products);
  // The short answer keeps a first sentence that is named, so it is not recorded as dropped.
  const left = new Set(sentencesOf(out).map((sentence) => sentence.text));
  return { markdown: out === markdown ? markdown : renumberSteps(out), dropped: named.filter((words) => !left.has(words)) };
}

/** The page without each sentence or table row the fit check named, and what was dropped. Where the
 * short answer opens on one it stays, and `fit_claim` with it; a block left short is a warning. With `leans` the rest
 * of its block stands (`mapSentences`). */
export function withoutUnfit(markdown: string, sentences: readonly string[], tabled?: string, products?: RepairInputs["products"], leans?: (piece: string) => boolean, unchecked = false): { markdown: string; dropped: string[] } {
  const named = new Set(sentences);
  const rows = withoutRows(markdown, (row) => named.has(row));
  const prose = withoutSentences(rows.markdown, (words) => named.has(words), tabled, unchecked, products, leans);
  return { markdown: prose.markdown, dropped: [...rows.dropped, ...prose.dropped] };
}

/** The sentences named, and those of each section whose heading is named: they answer a question the page may not ask. */
function withSections(markdown: string, named: readonly string[]): string[] {
  const blocks = sourceBlocksOf(markdown).map((block) => ({ heading: /^#{1,6}\s/.test(block.raw), pieces: splitSentences(block.raw.replace(MARKER_RE, "")).map(wordsOf) }));
  let under = false;
  // The last block is the page's closing line, which no section holds.
  return [...named, ...blocks.slice(0, -1).flatMap(({ heading, pieces }) => ((under = heading ? named.includes(pieces.join(" ")) : under), under && !heading ? pieces : []))];
}

/** The page without each table row, never its header, whose rendered words `drops` takes, and those rows. */
function withoutRows(markdown: string, drops: (row: string, raw: string) => boolean): { markdown: string; dropped: string[] } {
  const dropped: string[] = [];
  const lines = markdown.split("\n");
  const kept = lines.filter((line, n) => {
    if (!TABLE_ROW_RE.test(line) || TABLE_RULE_RE.test(line) || TABLE_RULE_RE.test(lines[n + 1] ?? "") || !drops(wordsOf(line), line)) return true;
    dropped.push(wordsOf(line));
    return false;
  });
  return { markdown: dropped.length === 0 ? markdown : kept.join("\n"), dropped };
}

/** The page with nothing said of the business: each table row and each sentence outside a table that names it. */
export function withoutBusiness(markdown: string, site: SiteNames, tabled?: string): { markdown: string; dropped: string[] } {
  const named = (words: string): boolean => namesBrand(words, site);
  const rows = withoutRows(markdown, named);
  const prose = withoutSentences(rows.markdown, named, tabled, true);
  return { markdown: prose.markdown, dropped: [...rows.dropped, ...prose.dropped] };
}

/** The sentences of a page that break one failed rule. */
export function sentencesFor(markdown: string, failure: RuleFailure, brief: BriefRuleInputs, title: string, faq: PageWords["faq"]): string[] {
  const sentences = sentencesOf(markdown);
  switch (failure.rule) {
    // The rule is its own oracle: the quoted blocks it still fails when handed each alone are the ones that broke it.
    case "grounding": {
      const raw = sourceBlocksOf(markdown);
      const quotable = brief.marketFacts === undefined ? {} : { quotable: poolPassages(brief) };
      return blocksOf(markdown).filter((_, index) => checkUnsourcedTestimonial({ markdown: raw[index]!.raw, ...quotable }) !== null).map((block) => block.text);
    }
    case "traceable_numerals": {
      const read = pageText({ title, description: "", markdown, faq });
      const traceable = pageTraceableNumerals(read, brief);
      const withheld = withheldMeasurements(brief);
      return sourceBlocksOf(read)
        .flatMap((block) => splitSentences(block.raw))
        .filter((piece) => untraceable(piece, traceable, brief).length > 0 || ownMeasurementIn(wordsOf(piece), withheld) !== null)
        .map(wordsOf);
    }
    case "rival_claim": {
      const said = failure.detail?.rule === "rival_claim" ? failure.detail.sentence : undefined;
      const figure = failure.detail !== undefined && "figure" in failure.detail ? failure.detail.figure : null;
      return said !== undefined ? [said] : figure === null ? [] : sentences.filter((s) => !s.hasLink && numeralRe(figure).test(s.text)).map((s) => s.text);
    }
    // By the headings they name; the pipeline and the fix brief say what each asks.
    case "distinct_headings":
    case "standalone_lead":
      return failure.detail !== undefined && "headings" in failure.detail ? failure.detail.headings : [];
    case "do_not_claim":
      return failure.detail !== undefined && "matchedEntry" in failure.detail ? [failure.detail.matchedEntry] : [];
    case "fit_claim":
      return failure.detail !== undefined && "sentences" in failure.detail ? failure.detail.sentences : [];
    case "first_block_answers": {
      const first = blocksOf(markdown).find((block) => !block.heading);
      return first === undefined ? [] : [first.text];
    }
    // Not a sentence: the block the page lacks, by its handle.
    case "required_blocks":
      return failure.detail !== undefined && "block" in failure.detail ? [failure.detail.block] : [];
    // Each habit by its handle; the pipeline says each in full (`proseNotes`).
    case "plain_prose":
      return failure.detail !== undefined && failure.detail.rule === "plain_prose" ? failure.detail.faults.map((fault) => fault.tell) : [];
    default:
      return [];
  }
}

/** What the next attempt is told: every rule this page broke, with the
 *  sentences that broke it where a rule can point at them. */
export function fixNotes(
  markdown: string,
  failed: readonly RuleFailure[],
  brief: BriefRuleInputs,
  title = "",
  faq: PageWords["faq"] = []
): FixNote[] {
  // The title is the row's, which no fix call can change.
  return failed.filter((failure) => failure.rule !== "title").map((failure) => ({
    rule: failure.rule,
    sentences: [...new Set(sentencesFor(markdown, failure, brief, title, faq))].slice(0, NOTE_SENTENCES_MAX),
  }));
}

/** A fact off a page comparing a product the page does not name: `/compare/semrush` on a page about Analyze AI. */
export function offPage(pack: Pick<ContextPack, "target" | "products">, url: string): boolean {
  const compared = /\/compare\/([^/?#.-]+)/i.exec(url)?.[1]?.toLowerCase();
  return compared !== undefined && ![pack.target.question, ...pack.target.searches, ...pack.products.map((product) => product.domain)].join(" ").toLowerCase().includes(compared);
}

/** The pack's own facts on the page's subject, in its order: each shares a content word with the target or the market,
 *  and none is `offPage`. Only these ground the page ahead of its fit fact. */
export function onTopicFacts(pack: ContextPack): ContextPack["facts"] {
  const job = (pack.business.market as { job?: unknown } | null)?.job;
  const words = [...topicWords([pack.target.question, ...pack.target.searches, pack.business.category, typeof job === "string" ? job : ""].join(" "))].filter((word) => !GENERIC_TOKENS.has(word));
  return pack.facts.filter((fact) => !offPage(pack, fact.url) && words.some((word) => topicWords(fact.passage).has(word)));
}

/** A page whose row names its fit fact states it once, linked, in its business section: code adds the section where the
 *  writer left it out, as a sentence and never a quote. A founder's fact has no page to link, and a passage that is no sentence is never pasted. */
export function withFitFact(parts: PageParts, a: { pack: ContextPack; template: Pick<Template, "sections">; businessName: string | null }): PageParts {
  const fit = a.pack.fitFact;
  if (fit === undefined) return parts;
  const asked = a.template.sections.some((slot) => slot.key === "business");
  const written = parts.sections.some((section) => section.key === "business" && section.body.trim() !== "");
  if (!asked || written || fit.url === null || a.businessName === null || !isSentence(fit.passage)) return parts;
  const heading = languagePack(a.pack.locale?.language ?? "en").businessHeading(a.businessName);
  const sections = [...parts.sections.filter((section) => section.key !== "business"), { key: "business", heading, body: linkedPassage(fit.passage, fit.url) }];
  return { ...parts, sections };
}
