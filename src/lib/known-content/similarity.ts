// How close two topics are, as one number: it orders the links a page is offered and a page's related reading.
//
// Trigram set similarity: a string is lower-cased, split on anything that is not a letter or a digit, and each word
// gives the trigrams of `"  word "`, so a short word still yields some and a word boundary is part of what is compared.
// The score is `|A ∩ B| / |A ∪ B|`, which is symmetric and stable under rewording that keeps the words.

/** The trigrams of one string. */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word === "") continue;
    const padded = `  ${word} `;
    for (let start = 0; start + 3 <= padded.length; start++) {
      out.add(padded.slice(start, start + 3));
    }
  }
  return out;
}

/**
 * How alike two topics are, 0 to 1.
 *
 * Two texts with no words are identical (1). One empty text shares nothing
 * with a text that says something (0).
 */
export function topicSimilarity(a: string, b: string): number {
  const left = trigrams(a);
  const right = trigrams(b);
  if (left.size === 0 && right.size === 0) return 1;
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared++;
  return shared / (left.size + right.size - shared);
}
