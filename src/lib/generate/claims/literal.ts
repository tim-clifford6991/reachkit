// BUILD §8 hard rule 4 — the do-not-claim check's word match.
//
// **It is a leaf.** The draft editor runs it on every pause, in the browser, and `./check.ts` runs it
// on the server, so it imports nothing a client bundle must not carry, and the mark on screen and
// the verdict on the row are one comparison.
import { escapeRegExp } from "@/lib/regexp";

/** The same normalisation the list hash uses, applied to the draft's text,
 *  so the literal pass is case- and spacing-insensitive in exactly the way
 *  the list is. */
export function normaliseClaimText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

/** Returns the customer's own entry — the one they
 *  recorded, in the case and spacing they recorded it in — never the
 *  normalised form the match was made on. */
export function literalClaimMatch(text: string, list: readonly string[]): string | null {
  const haystack = normaliseClaimText(text);
  for (const entry of list) {
    const needle = normaliseClaimText(entry);
    if (needle.length === 0) continue;
    // From the start of a word, so "cure" is not read in "secure"; the end stays open for "cures" and German compounds ("Garantiezeit").
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(needle)}`, "u").test(haystack)) return entry;
  }
  return null;
}
