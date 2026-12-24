// Whether `node-html-parser` can read a fetched document within its budget, weighed by the parser itself.
//
// The parser reads the document once with `parseNoneClosedTags`, and two figures are read off the tree it builds.
// The elements it leaves open are the chain of last children from the root, each still ending where its first child
// begins, as no closing tag stretched it; a last element with no children is counted open, so the count is never
// below the parser's own. The tree's depth is the longest path from the root, which repair never lengthens.
import { HTMLElement, parse, type Node, type Options } from "node-html-parser";
import { elementsOf } from "@/lib/measure/parse";

// The option sets readers parse fetched pages with; each reads raw text differently, so each is weighed.
const READER_OPTIONS: readonly Partial<Options>[] = [
  {},
  { blockTextElements: { script: true, style: true } },
  { blockTextElements: { script: false, style: false, noscript: false } },
];
// Raw text under some of those sets and markup under others; where none holds a `<`, the sets build one tree.
const RAW_IN_SOME = ["noscript", "pre", "textarea", "title", "iframe", "xmp", "noembed", "noframes"];
const RAW_IN_SOME_RE = new RegExp(`<(?:${RAW_IN_SOME.join("|")})\\b`, "gi");

// Each fifty to a hundred times the sloppiest ordinary page measured.
const OPEN_BUDGET = 5_000_000;
const DEPTH_BUDGET = 100_000_000;

/** Whether reading `html` would cost the parser more than its budget: such a page is refused as too large. */
export function tooCostlyToParse(html: string): boolean {
  const sets = oneTree(html) ? READER_OPTIONS.slice(0, 1) : READER_OPTIONS;
  return sets.some((options) => {
    const { open, depth, nodes } = weigh(html, options);
    return open * nodes > OPEN_BUDGET || depth * nodes > DEPTH_BUDGET;
  });
}

/** Whether every option set reads `html` into the same elements. */
function oneTree(html: string): boolean {
  const openings = html.match(RAW_IN_SOME_RE)?.length ?? 0;
  if (openings === 0) return true;
  const closed = elementsOf(html, RAW_IN_SOME);
  return closed.length === openings && closed.every((element) => !element.inner.includes("<"));
}

/** Elements left open at the end, depth and nodes of the tree one option set builds. */
function weigh(html: string, options: Partial<Options>): { open: number; depth: number; nodes: number } {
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
  let nodes = 0;
  let depth = 0;
  const pending: [Node, number][] = [[root, 0]];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [node, level] = next;
    nodes++;
    if (level > depth) depth = level;
    for (const child of node.childNodes) pending.push([child, level + 1]);
  }
  return { open, depth, nodes };
}
