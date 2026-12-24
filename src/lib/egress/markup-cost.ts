// Whether `node-html-parser` can read a fetched document within its budget, weighed by the parser itself.
//
// The parser reads the document once with `parseNoneClosedTags`, and the elements it leaves open are read off the
// tree it builds: the chain of last children from the root, each still ending where its first child begins, as no
// closing tag stretched it. A last element with no children is counted open, so the count is never below the
// parser's own.
import { HTMLElement, parse, type Node, type Options } from "node-html-parser";

// The option sets readers parse fetched pages with; each reads raw text differently, so each is weighed.
const READER_OPTIONS: readonly Partial<Options>[] = [
  {},
  { blockTextElements: { script: true, style: true } },
  { blockTextElements: { script: false, style: false, noscript: false } },
];

// Fifty times the weight of the sloppiest ordinary page measured.
const BUDGET = 5_000_000;

/** Whether reading `html` would cost the parser more than its budget: such a page is refused as too large. */
export function tooCostlyToParse(html: string): boolean {
  return READER_OPTIONS.some((options) => weight(html, options) > BUDGET);
}

/** The document's weight under one option set; 0 where it closes what it opens. */
function weight(html: string, options: Partial<Options>): number {
  const root = parse(html, { ...options, parseNoneClosedTags: true });
  let open = 0;
  for (let node: HTMLElement = root; ; ) {
    const last = node.childNodes[node.childNodes.length - 1];
    if (!(last instanceof HTMLElement)) break;
    const first = last.childNodes[0];
    if (first !== undefined && last.range[1] > first.range[0]) break;
    open++;
    if (first === undefined) break;
    node = last;
  }
  if (open === 0) return 0;
  let nodes = 0;
  const pending: Node[] = [root];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    nodes++;
    for (const child of next.childNodes) pending.push(child);
  }
  return open * nodes;
}
