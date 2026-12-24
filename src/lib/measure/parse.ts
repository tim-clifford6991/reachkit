// BUILD §5 — one fetched document to the counted facts every driver reads.
// src/lib/measure/parse.ts — WO-251, BP-010
//
// One fetched HTML document, one pass, to the counted facts every driver in
// WO-252 is computed from — headings, question-shaped headings, direct-
// answer blocks, evidence tokens, structured data, Open Graph tags and the
// document's own access gates. Deterministic and total: no fetch, no clock,
// no JavaScript execution, no headless browser, and no locale-dependent
// collation (BP-010 `## Error & edge behavior`). `OnPageFacts` is derived
// here, not copied from a blueprint — see this WO's `rests-on` row 2 and
// its `## Interfaces` section, flagged for the architect to fold into
// BP-010's `## Public interface`.
//
// **Counts only.** No score, no ratio, no floor and no coefficient appears
// in this file; those are WO-252's (`## Out of scope`). The one pin this
// file reads is the direct-answer character window and the (unused-here)
// answerability floor, both transcribed to `SCORING` by WO-251's own first
// file-plan row — never written as a literal here (`structure.md` rule 5).
import { parseMarkup } from "@/lib/markup";
import { SCORING } from "@/lib/config/constants";

/** The counted facts of one fetched document. Named by BP-010's
 *  `measureDomain` return type and by BP-012's `StoredReport`
 *  (`onPage: OnPageFacts // BP-010`); declared here for the first time.
 *  Counts only: nothing in this type is a score, a ratio, a floor or a
 *  band. Empty denominators read 0, never null. */
export interface OnPageFacts {
  url: string;
  /** `BUILD.md` §5: "question-shaped headings ÷ all headings". */
  headings: number;
  /** §5: "question-shaped = ends `?` or opens with how/what/why/when/
   *  where/which/who/can/do/does/is/are". */
  questionShapedHeadings: number;
  /** §5: "question headings whose first block is 40–320 visible chars".
   *  The window is BP-005's pin; this field is the count that passed it. */
  directAnswerHeadings: number;
  /** §5's evidence density inputs, counted raw. The saturating log curve
   *  over them is WO-252's, not this file's. */
  numerals: number;
  dates: number;
  outboundCitations: number;
  visibleChars: number;
  /** BP-010 `## Module / boundary`: "the parsers (headings, answer blocks,
   *  evidence density, schema, OG)". Types and property names as written
   *  in the document, lowercased; no interpretation. */
  schemaTypes: readonly string[];
  openGraphProperties: readonly string[];
  /** The document's own access gates. REQ-004 c7's case — "a home document
   *  the scan read that tells every reader not to index it" — is
   *  `noindex && noindexAppliesToEveryReader`. What that *means* for the
   *  score is WO-252's; what it means for the blocked-readers count is
   *  BP-024's. */
  noindex: boolean;
  noindexAppliesToEveryReader: boolean;
}

// ── Internal parsing surface ────────────────────────────────────────────
//
// A hand-rolled, regex-and-scan parser — not a DOM library. WO-251's own
// file plan bounds this order to six files and adds no dependency; a real
// DOM (jsdom or otherwise) is also how "no headless browser is used"
// (BP-010) is read literally, not just for script execution.

const NOISE_BLOCKS = ["script", "style", "template"];

/** One `<name …>inner</name>` of a document; `end` is past its closing tag. */
interface Span {
  name: string;
  attrs: string;
  inner: string;
  start: number;
  end: number;
}

/** Each `<name …>inner</name>` for any of `names`, left to right, as
 *  `/<(names)\b[^>]*>([\s\S]*?)<\/\1>/gi` finds them, in one pass over the document. */
export function elementsOf(html: string, names: readonly string[]): Span[] {
  const open = new RegExp(`<(${names.join("|")})\\b`, "gi");
  const closes = new Map(names.map((name) => [name, new RegExp(`</${name}>`, "gi")]));
  const neverClosed = new Set<string>();
  const out: Span[] = [];
  for (let m = open.exec(html); m !== null; m = open.exec(html)) {
    const name = asciiLowerCase(m[1] ?? "");
    const closeRe = closes.get(name);
    if (closeRe === undefined || neverClosed.has(name)) continue;
    const gt = html.indexOf(">", open.lastIndex);
    if (gt < 0) break;
    closeRe.lastIndex = gt + 1;
    const close = closeRe.exec(html)?.index ?? -1;
    if (close < 0) {
      neverClosed.add(name);
      continue;
    }
    const end = close + name.length + 3;
    out.push({ name, attrs: html.slice(open.lastIndex, gt), inner: html.slice(gt + 1, close), start: m.index, end });
    open.lastIndex = end;
  }
  return out;
}

/** The document with each of `names`' elements replaced by one space. */
export function withoutElements(html: string, names: readonly string[]): string {
  let out = "";
  let at = 0;
  for (const el of elementsOf(html, names)) {
    out += `${html.slice(at, el.start)} `;
    at = el.end;
  }
  return out + html.slice(at);
}

/** The document without its `<!-- … -->` comments, in one pass; an unclosed
 *  `<!--` and all after it stay, as the lazy expression left them. */
export function withoutComments(html: string): string {
  let out = "";
  let at = 0;
  for (let open = html.indexOf("<!--"); open >= 0; open = html.indexOf("<!--", at)) {
    const close = html.indexOf("-->", open + 4);
    if (close < 0) break;
    out += html.slice(at, open);
    at = close + 3;
  }
  return out + html.slice(at);
}

/** The document up to its last `>`, the only part a `[^>]*>` expression can
 *  match, so it reads each tag once. */
export function throughLastTag(html: string): string {
  return html.slice(0, html.lastIndexOf(">") + 1);
}

/** ASCII-only case fold — never the runtime's `toLowerCase`/
 *  `toLocaleLowerCase`, so a document's or process's locale can never
 *  change which characters map to which (BP-010: "no locale-dependent
 *  collation"). Only `A`–`Z` move; every other code unit, including any
 *  non-ASCII letter, passes through untouched. */
export function asciiLowerCase(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : input[i];
  }
  return out;
}

// A small, fixed named-entity table plus numeric character references.
// Deterministic and total: an entity this table does not know is left as
// written, never guessed.
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const codePoint = isHex ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return whole;
        }
      }
      return whole;
    }
    const known = NAMED_ENTITIES[body];
    return known ?? whole;
  });
}

function stripTags(html: string): string {
  const tagged = throughLastTag(html);
  return tagged.replace(/<[^>]*>/g, " ") + html.slice(tagged.length);
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The words of a run of text between tags, decoded as `renderedText` decodes them. */
function wordsOf(text: string): { chars: number; count: number } {
  const words = decodeEntities(text).match(/\S+/g) ?? [];
  return { chars: words.reduce((sum, word) => sum + word.length, 0), count: words.length };
}

/** `renderedText(html.slice(from, to)).length` for a `from` where a tag of
 *  `tagged` (`html` through its last `>`) ends, read off one pass over the
 *  text between tags, so each block is not rendered again from its start. */
function renderedLengths(html: string, tagged: string): (from: number, to: number) => number {
  const starts: number[] = [];
  const chars = [0];
  const counts = [0];
  const add = (from: number, to: number): void => {
    const words = wordsOf(html.slice(from, to));
    starts.push(from);
    chars.push((chars[chars.length - 1] ?? 0) + words.chars);
    counts.push((counts[counts.length - 1] ?? 0) + words.count);
  };
  const tag = /<[^>]*>/g;
  let at = 0;
  for (let m = tag.exec(tagged); m !== null; m = tag.exec(tagged)) {
    add(at, m.index);
    at = tag.lastIndex;
  }
  add(at, html.length);
  const segmentAt = (position: number): number => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= position) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const tails = new Map<number, { chars: number; count: number }>();
  return (from, to) => {
    const first = segmentAt(from);
    // The run's last text, with any `<…` it ends inside, joins its words as the run itself does.
    const last = segmentAt(to);
    let tail = last < first ? { chars: 0, count: 0 } : tails.get(to);
    if (tail === undefined) tails.set(to, (tail = wordsOf(html.slice(starts[last] ?? 0, to))));
    const whole = last < first ? 0 : last;
    const wordChars = (chars[whole] ?? 0) - (chars[first] ?? 0) + tail.chars;
    const wordCount = (counts[whole] ?? 0) - (counts[first] ?? 0) + tail.count;
    return wordCount === 0 ? 0 : wordChars + wordCount - 1;
  };
}

/** The document's rendered text, over an already noise-stripped fragment. */
function renderedText(fragment: string): string {
  return collapseWhitespace(decodeEntities(stripTags(fragment)));
}

// Block-level tags a direct-answer block can be. A heading is deliberately
// excluded and instead treated as a terminator below — a question-shaped
// heading immediately followed by another heading, with nothing in
// between, has given no answer (rule 1.1 — an internal parsing boundary,
// not a customer promise).
const BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "ul",
  "ol",
  "table",
  "blockquote",
  "pre",
  "figure",
  "header",
  "footer",
  "aside",
  "nav",
  "form",
  "main",
  "dl",
  "address",
]);

const HEADING_TAG_RE = /^h[1-6]$/;
const OPEN_TAG_RE = /<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;

/** Each opening of a tag's name in `html`, by where its `>` ends, paired
 *  with the index of the `<` of the closing tag that matches it (depth
 *  counted, so a nested element of the same name does not end the block
 *  early), or -1 where the document never closes it. One pass per name. */
function closesOf(html: string, tagName: string): Map<number, number> {
  const tagRe = new RegExp(`<(/?)${tagName}\\b[^>]*?(/?)>`, "gi");
  const closes = new Map<number, number>();
  const open: number[] = [];
  for (let match = tagRe.exec(html); match !== null; match = tagRe.exec(html)) {
    if (match[1] === "/") {
      const opened = open.pop();
      if (opened !== undefined) closes.set(opened, match.index);
    } else if (match[2] !== "/") {
      open.push(tagRe.lastIndex);
      closes.set(tagRe.lastIndex, -1);
    }
  }
  return closes;
}

/** The first block-level element after `fromIndex`, or `null` if the next
 *  thing that qualifies is another heading (no block) or the document
 *  simply ends first. Tags are read off `tagged`, `html` through its last
 *  `>`. Only ever reads `html`; never fetches, never times anything. */
function firstBlockAfter(html: string, tagged: string, fromIndex: number, closes: (tagName: string) => Map<number, number>): { from: number; to: number } | null {
  OPEN_TAG_RE.lastIndex = fromIndex;
  let match: RegExpExecArray | null;
  while ((match = OPEN_TAG_RE.exec(tagged)) !== null) {
    const tagName = asciiLowerCase(match[1] ?? "");
    const selfClosing = match[2] === "/";
    if (HEADING_TAG_RE.test(tagName)) {
      return null;
    }
    if (!selfClosing && BLOCK_TAGS.has(tagName)) {
      const contentStart = OPEN_TAG_RE.lastIndex;
      // An opening the pass did not see sits inside another tag's markup, and is taken as never closed.
      const closeIndex = closes(tagName).get(contentStart) ?? -1;
      return { from: contentStart, to: closeIndex === -1 ? html.length : closeIndex };
    }
    // Any other tag (an inline element, a void element like `<br>` or
    // `<img>`) is not itself a block — keep scanning past it.
  }
  return null;
}

// The twelve openers `BUILD.md` §5 names, and no other token — order kept
// as written there.
const QUESTION_OPENERS: readonly string[] = [
  "how",
  "what",
  "why",
  "when",
  "where",
  "which",
  "who",
  "can",
  "do",
  "does",
  "is",
  "are",
];
const OPENER_RE = new RegExp(`^(${QUESTION_OPENERS.join("|")})\\b`);

function isQuestionShaped(headingText: string): boolean {
  const trimmed = headingText.trim();
  if (trimmed.endsWith("?")) return true;
  return OPENER_RE.test(asciiLowerCase(trimmed));
}

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];

function numeralCount(text: string): number {
  const matches = text.match(/\d+/g);
  return matches ? matches.length : 0;
}

// A bounded, deterministic date-shaped-token battery — never a clock read,
// never `Date`-parsed. ISO, US-slash, and "Month day[, year]" /
// "day Month[, year]" forms.
const MONTH_NAMES =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE_RE = new RegExp(
  [
    `\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b`, // ISO: 2026-09-04
    `\\b\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}\\b`, // US slash: 9/4/2026
    `\\b(?:${MONTH_NAMES})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, // September 4, 2026
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH_NAMES})\\.?(?:,?\\s+\\d{4})?\\b`, // 4 September 2026
  ].join("|"),
  "gi"
);

function dateCount(text: string): number {
  const matches = text.match(DATE_RE);
  return matches ? matches.length : 0;
}

/** How the measure reads a document's tags: `<script>` and `<style>` are text, never markup, and every other
 *  element — `<noscript>` and `<pre>` included — is parsed. */
export const MARKUP_OPTIONS = { blockTextElements: { script: true, style: true } } as const;

function outboundCitationCount(html: string, pageUrl: string): number {
  let baseHost = "";
  try {
    baseHost = new URL(pageUrl).hostname;
  } catch {
    baseHost = "";
  }
  let count = 0;
  for (const anchor of parseMarkup(html, MARKUP_OPTIONS)?.querySelectorAll("a[href]") ?? []) {
    const href = anchor.getAttribute("href") ?? "";
    if (!href) continue;
    try {
      const resolved = new URL(href, pageUrl || undefined);
      if (
        (resolved.protocol === "http:" || resolved.protocol === "https:") &&
        resolved.hostname !== baseHost
      ) {
        count++;
      }
    } catch {
      // Not a resolvable URL (relative with no base, `mailto:`, malformed)
      // — never a citation, never a throw.
    }
  }
  return count;
}

// ── Structured data (JSON-LD + microdata) and Open Graph ──────────────

const JSON_LD_TYPE_RE = /\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json')/i;
const ITEMTYPE_RE = /\bitemtype\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

function collectJsonLdTypes(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonLdTypes(item, out);
    return;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const type = obj["@type"];
    if (typeof type === "string") {
      out.push(type);
    } else if (Array.isArray(type)) {
      for (const t of type) if (typeof t === "string") out.push(t);
    }
    for (const key of Object.keys(obj)) {
      if (key === "@type") continue;
      collectJsonLdTypes(obj[key], out);
    }
  }
}

function schemaTypesOf(withoutComments: string): readonly string[] {
  const types: string[] = [];
  for (const script of elementsOf(withoutComments, ["script"])) {
    if (!JSON_LD_TYPE_RE.test(script.attrs)) continue;
    const body = script.inner;
    try {
      const parsed: unknown = JSON.parse(body);
      collectJsonLdTypes(parsed, types);
    } catch {
      // Malformed JSON-LD — never thrown, never counted.
    }
  }
  let match: RegExpExecArray | null;
  ITEMTYPE_RE.lastIndex = 0;
  while ((match = ITEMTYPE_RE.exec(withoutComments)) !== null) {
    const value = match[1] ?? match[2] ?? "";
    if (value) types.push(value);
  }
  return types.map(asciiLowerCase);
}

interface MetaGates {
  openGraphProperties: string[];
  noindex: boolean;
  noindexAppliesToEveryReader: boolean;
}

function scanMetaTags(withoutComments: string): MetaGates | null {
  const openGraphProperties: string[] = [];
  let sawAnyNoindex = false;
  let sawGenericNoindex = false;
  const head = parseMarkup(withoutComments, MARKUP_OPTIONS);
  if (head === null) return null;

  for (const tag of head.querySelectorAll("meta")) {
    const property = tag.getAttribute("property");
    if (property && asciiLowerCase(property).startsWith("og:")) {
      openGraphProperties.push(asciiLowerCase(property));
    }
    const name = tag.getAttribute("name");
    const content = tag.getAttribute("content");
    if (name && content) {
      const tokens = asciiLowerCase(content)
        .split(",")
        .map((t) => t.trim());
      if (tokens.includes("noindex")) {
        sawAnyNoindex = true;
        if (asciiLowerCase(name) === "robots") {
          sawGenericNoindex = true;
        }
      }
    }
  }

  return {
    openGraphProperties,
    noindex: sawAnyNoindex,
    noindexAppliesToEveryReader: sawGenericNoindex,
  };
}

/** Strips `<script>`, `<style>`, `<template>` and comment nodes, then
 *  takes the document's text content. No JavaScript is executed and no
 *  headless browser is used (BP-010 `## Error & edge behavior`). */
export function visibleText(html: string): string {
  return renderedText(withoutElements(withoutComments(html), NOISE_BLOCKS));
}

/** Deterministic and total: any string parses, including an empty one,
 *  which yields every count at 0. Never throws. */
/** `null` where the page was not read, so neither its noindex nor its counts are stated. */
export function parseOnPage(a: { url: string; html: string }): OnPageFacts | null {
  try {
    const html = a.html;
    const uncommented = withoutComments(html);
    const cleaned = withoutElements(uncommented, NOISE_BLOCKS);
    const tagged = throughLastTag(cleaned);
    const renderedLength = renderedLengths(cleaned, tagged);
    const pairs = new Map<string, Map<number, number>>();
    const closes = (tagName: string): Map<number, number> => {
      let found = pairs.get(tagName);
      if (found === undefined) pairs.set(tagName, (found = closesOf(tagged, tagName)));
      return found;
    };

    let headings = 0;
    let questionShapedHeadings = 0;
    let directAnswerHeadings = 0;

    for (const heading of elementsOf(cleaned, HEADINGS)) {
      headings++;
      const headingText = renderedText(heading.inner);
      if (isQuestionShaped(headingText)) {
        questionShapedHeadings++;
        const blockAfter = firstBlockAfter(cleaned, tagged, heading.end, closes);
        const blockChars = blockAfter === null ? 0 : renderedLength(blockAfter.from, blockAfter.to);
        if (blockChars >= SCORING.directAnswerCharsMin && blockChars <= SCORING.directAnswerCharsMax) {
          directAnswerHeadings++;
        }
      }
    }

    const wholeVisibleText = renderedText(cleaned);
    const numerals = numeralCount(wholeVisibleText);
    const dates = dateCount(wholeVisibleText);
    const outboundCitations = outboundCitationCount(cleaned, a.url);
    const visibleChars = wholeVisibleText.length;

    const schemaTypes = schemaTypesOf(uncommented);
    const gates = scanMetaTags(uncommented);
    if (gates === null) return null;
    const { openGraphProperties, noindex, noindexAppliesToEveryReader } = gates;

    return {
      url: a.url,
      headings,
      questionShapedHeadings,
      directAnswerHeadings,
      numerals,
      dates,
      outboundCitations,
      visibleChars,
      schemaTypes,
      openGraphProperties,
      noindex,
      noindexAppliesToEveryReader,
    };
  } catch {
    // Total: a parse of a malformed, truncated or non-HTML document never
    // throws — every count reads 0, never an exception (BP-006 already
    // turned every failure into a typed outcome; this file does not
    // reintroduce the exception path node removed).
    return {
      url: a.url,
      headings: 0,
      questionShapedHeadings: 0,
      directAnswerHeadings: 0,
      numerals: 0,
      dates: 0,
      outboundCitations: 0,
      visibleChars: 0,
      schemaTypes: [],
      openGraphProperties: [],
      noindex: false,
      noindexAppliesToEveryReader: false,
    };
  }
}
