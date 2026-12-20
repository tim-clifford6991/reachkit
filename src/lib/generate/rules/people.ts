// The verbatim half of `grounding`: words shown as a review or a quotation are a source's, word for word.
//
// There is no author, byline, bio or persona column on `drafts` and none in any destination payload, so a generated
// byline has nowhere to be written to. A person the page invents in prose is the fit check's (`../claims/fit.ts`).
// What is decided here:
//
//   * a block that reports what customers say, a rating or a recommendation, with no link in the same block;
//   * a block quote with no link;
//   * a linked block quote that is not, word for word, a passage the page was handed — a cited source's or the
//     customer's own testimonial page's (SPEC §7, 2026-09-29; issue 1135).
import { blocksOf, renderOf, sourceBlocksOf } from "./text";
import type { RuleFailure } from "./types";

/** Long enough to be a remark rather than a quoted term. */
const REMARK_MIN_CHARS = 25;

/** The phrases that make a block a reported opinion of the business: what
 *  customers are said to say, a rating, a recommendation. A closed list, and
 *  each is a claim, never a word.
 *
 *  It held bare words until issue 1187 — "review", "testimonial", "our
 *  customers". Measured, those stopped two stored drafts and three evaluation
 *  drafts that reported nobody's opinion: "you review each page", a heading
 *  repeating the target search "best seo software review", and "your
 *  customers", which contains "our customers". */
const TESTIMONIAL_RES: readonly RegExp[] = Object.freeze([
  /\b(?:customers?|clients?|users?|reviewers?)\s+(?:say|says|said)\b/i,
  /\brated us\b/i,
  /\b(?:star rating|(?:five|5|four|4(?:\.\d)?)[- ]stars?)\b/i,
  /\b(?:recommends us|would recommend|highly recommend(?:s|ed)?)\b/i,
  /\bendorsed by\b/i,
]);

/** Quotation marks and whitespace are not different words. */
function squash(text: string): string {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

const LINK_RE = /\[([^\]\n]*)\]\([^)\s]+\)/g;

/** A block quote's own words: its links (the source line) and the dash or
 *  quotation marks around the remark set aside. A quote linked as a whole
 *  leaves no words that way, so it is read on its link's own words. */
function quotedWords(raw: string): string {
  const words = (text: string) => squash(renderOf(text)).replace(/[\s—–-]+$/, "").replace(/^["']+|["']+$/g, "").trim();
  const unlinked = words(raw.replace(LINK_RE, " "));
  return unlinked.length >= REMARK_MIN_CHARS ? unlinked : words(raw.replace(LINK_RE, "$1"));
}

/** Word for word from a passage the page was handed: the quote holds a
 *  whole passage, or a passage holds the whole quote. */
function isQuotation(raw: string, quotable: readonly string[]): boolean {
  const words = quotedWords(raw);
  if (words.length < REMARK_MIN_CHARS) return false;
  return quotable.some((passage) => {
    const held = squash(passage);
    return held.length > 0 && (words.includes(held) || held.includes(words));
  });
}

const TESTIMONIAL: RuleFailure = { rule: "grounding", detail: { rule: "grounding", kind: "testimonial" } };

export function checkUnsourcedTestimonial(a: {
  markdown: string;
  /** Every passage the page was handed, from either pool. Absent on a page
   *  written before the research step, where a linked block quote passes as
   *  it did then. */
  quotable?: readonly string[];
}): RuleFailure | null {
  const sources = sourceBlocksOf(a.markdown);
  for (const [index, block] of blocksOf(a.markdown).entries()) {
    // A linked block quote is admitted only word for word.
    if (block.quoted && block.hasLink && a.quotable !== undefined) {
      if (block.text.trim().length >= REMARK_MIN_CHARS && !isQuotation(sources[index]!.raw, a.quotable)) {
        return TESTIMONIAL;
      }
      continue;
    }
    if (block.hasLink) continue;
    if (TESTIMONIAL_RES.some((pattern) => pattern.test(block.text))) {
      return TESTIMONIAL;
    }
    // A block quote long enough to be a remark, carrying no link, is a
    // reported remark whether or not it names its speaker — the `>` is the
    // quotation, so no quotation mark is looked for inside it.
    if (block.quoted && block.text.trim().length >= REMARK_MIN_CHARS) {
      return TESTIMONIAL;
    }
  }
  return null;
}
