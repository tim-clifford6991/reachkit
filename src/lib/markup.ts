// The one way markup is parsed: `node-html-parser`, given only text it can read within its budget.
//
// Each text is first read by the parser itself with `parseNoneClosedTags`, under the options it is about to be
// parsed with, and three figures are read off that tree. The elements left open are the chain of last children from
// the root, each still ending where its first child begins, as no closing tag stretched it; a last element with no
// children is counted open, so the count is never below the parser's own. The depth is the longest path from the
// root, which repair never lengthens. The nodes are every node of the tree.
import { HTMLElement, parse, type Node, type Options } from "node-html-parser";

// Each fifty to a hundred times the sloppiest ordinary page measured.
const OPEN_BUDGET = 5_000_000;
const DEPTH_BUDGET = 100_000_000;
// Twelve times the densest ordinary page measured.
const NODE_BUDGET = 150_000;

// The last few verdicts, since readers parse one page many times with the same options.
const verdicts = new Map<string, Map<string, boolean>>();
const REMEMBERED = 8;

/** `html` parsed with `options`, or, where it is past the budget, an empty document: what a reader reads of a page
 *  with nothing in it. */
export function parseMarkup(html: string, options: Partial<Options> = {}): HTMLElement {
  const key = JSON.stringify(options);
  const known = verdicts.get(html);
  const remembered = known?.get(key);
  if (remembered !== undefined) return remembered ? parse(html, options) : parse("", options);
  const weighing: Partial<Options> = { ...options, parseNoneClosedTags: true };
  const { root, open, depth, nodes } = weighed(html, weighing);
  const verdict = open * nodes <= OPEN_BUDGET && depth * nodes <= DEPTH_BUDGET && nodes <= NODE_BUDGET;
  if (known === undefined) {
    if (verdicts.size >= REMEMBERED) verdicts.delete(verdicts.keys().next().value ?? "");
    verdicts.set(html, new Map([[key, verdict]]));
  } else known.set(key, verdict);
  if (!verdict) return parse("", options);
  if (open > 0) return parse(html, options);
  // Nothing left open, so the parser has nothing to repair: this is its tree, once every node's shared options are its own.
  delete weighing.parseNoneClosedTags;
  return root;
}

/** Elements left open at the end, depth and nodes of the tree `options` build from `html`. */
export function markupWeight(html: string, options: Partial<Options> = {}): { open: number; depth: number; nodes: number } {
  const { open, depth, nodes } = weighed(html, { ...options, parseNoneClosedTags: true });
  return { open, depth, nodes };
}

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
