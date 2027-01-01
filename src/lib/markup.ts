// The one way markup is parsed: `node-html-parser`, given only text it can read within its budget.
//
// Each text is first read by the parser itself with `parseNoneClosedTags`, under the options it is about to be
// parsed with, and three figures are read off that tree. The elements left open are the chain of last children from
// the root, each still ending where its first child begins, as no closing tag stretched it; a last element with no
// children is counted open, so the count is never below the parser's own. The depth is the longest path from the
// root, which repair never lengthens. The nodes are every node of the tree.
import { HTMLElement, parse, type Node, type Options } from "node-html-parser";

// Against the heaviest ordinary pages measured: over thirty times for the first two, 1.35 times for the nodes.
const OPEN_BUDGET = 5_000_000;
const DEPTH_BUDGET = 100_000_000;
const NODE_BUDGET = 150_000;
// The parser walks a tree by recursion, so a tree far deeper than any ordinary page is not read.
const MOST_DEPTH = 1_000;

// The last few verdicts, since readers parse one page many times with the same options.
const verdicts = new Map<string, Map<string, boolean>>();
const REMEMBERED = 8;

/** What each JSON-LD script of a document holds; one that is not JSON says nothing. */
export function jsonLdOf(root: HTMLElement | null): unknown[] {
  return (root?.querySelectorAll('script[type="application/ld+json"]') ?? []).flatMap((script) => {
    try {
      return [JSON.parse(script.rawText) as unknown];
    } catch {
      return [];
    }
  });
}

/** `html` parsed with `options`; `null` where it is past the budget and was not read, so a caller gives its own
 *  could-not-read answer and never reads it as a page with nothing in it. */
export function parseMarkup(html: string, options: Partial<Options> = {}): HTMLElement | null {
  const key = JSON.stringify(options);
  const known = verdicts.get(html);
  const remembered = known?.get(key);
  if (remembered !== undefined) return remembered ? parse(html, options) : null;
  const weighing: Partial<Options> = { ...options, parseNoneClosedTags: true };
  const { root, open, depth, nodes } = weighed(html, weighing);
  const verdict = open * nodes <= OPEN_BUDGET && depth * nodes <= DEPTH_BUDGET && nodes <= NODE_BUDGET && depth <= MOST_DEPTH;
  if (known === undefined) {
    if (verdicts.size >= REMEMBERED) verdicts.delete(verdicts.keys().next().value ?? "");
    verdicts.set(html, new Map([[key, verdict]]));
  } else known.set(key, verdict);
  if (!verdict) return null;
  if (open > 0) return parse(html, options);
  // Nothing left open, so the parser has nothing to repair: this is its tree, once every node's shared options are its own.
  delete weighing.parseNoneClosedTags;
  return root;
}

/** The tree `weighing` builds from `html`, with its elements left open at the end, its depth and its nodes. */
function weighed(html: string, weighing: Partial<Options>): { root: HTMLElement; open: number; depth: number; nodes: number } {
  const root = parse(html, weighing);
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
  return { root, open, depth, nodes };
}

/** `remove()` for each of `elements`, one rebuild of each parent's children rather than one per element. */
export function removeAll(elements: readonly HTMLElement[]): void {
  const gone = new Set<Node>(elements);
  const parents = new Set<HTMLElement>();
  for (const element of elements) if (element.parentNode !== null) parents.add(element.parentNode);
  for (const parent of parents) parent.childNodes = parent.childNodes.filter((child) => !gone.has(child));
  for (const element of elements) element.parentNode = null;
}
