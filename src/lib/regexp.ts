/** `text` as a regular expression that matches it literally. `RegExp.escape` replaces this once production runs Node 24. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
