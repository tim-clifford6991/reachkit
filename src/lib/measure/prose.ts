// SPEC §5 (2026-09-29, #1127) · issue #1130 — the text a fact may be read from.
//
// "Navigation, buttons, footers and example or demo widgets are never facts
// (drafted rule: a passage repeated on three or more pages, or inside an
// element marked as an example, is dropped)."
//
// `parse.ts`'s `visibleText` is what the measurement scores a page on, and
// it stays the whole rendered document. This is the narrower read the
// facts are taken from: the same document with its chrome and its examples
// removed, one line per block, so a heading or a menu item never runs on
// into the sentence after it. The repetition half of the rule needs every
// page at once and lives with the passages (`generate/pipeline/grounding.ts`).
import { HTMLElement, TextNode, type Node } from "node-html-parser";
import { parseMarkup, removeAll } from "@/lib/markup";
import { pageQuestions } from "./questions";
import { visibleText } from "./parse";

/** What a page wears on every page, and what is never read as prose. */
const CHROME = "script, style, template, noscript, svg, nav, header, footer, button, [aria-hidden], [hidden]";
const CHROME_TAGS = new Set(["script", "style", "template", "noscript", "svg", "nav", "header", "footer", "button"]);
const isChrome = (element: HTMLElement): boolean =>
  CHROME_TAGS.has(tagOf(element)) || element.hasAttribute("aria-hidden") || element.hasAttribute("hidden");
/** An element holding one of these is a container, not a notice. */
const BLOCK_TAGS = new Set(["p", "div", "section", "article", "li", "table"]);

/** A class, id or data attribute that names the element as an example. */
const EXAMPLE_TOKEN_RE = /(?:^|[\s_-])(?:example|demo|specimen|mock|mockup|placeholder|dummy)(?:$|[\s_-])/i;

/** A short line saying that what it sits beside is an example: "An example
 *  business.", "Demo data", "Example dashboard", "Demo video coming soon",
 *  "Illustrative figures". Not "For example, …", which is a sentence using
 *  the word. */
const EXAMPLE_NOTICE_RE =
  /^(?:this is )?(?:an? )?(?:example|demo|sample|illustrative)\b|\b(?:example|demo|sample|illustrative) (?:business|company|data|dashboard|account|report|site|store|video|figures|numbers|widget|chart|preview)\b|\bfor illustration\b/i;
const EXAMPLE_NOTICE_MAX_CHARS = 120;
const EXAMPLES_READ = 10;

/** A name under a domain reserved for examples (RFC 2606):
 *  `harbourbikes.example`, `rival-one.example.net`. No business is at one,
 *  so the line that names one is a widget's and not a fact (issue 1249).
 *  Only that line goes: a page of documentation says `api.example.com` in
 *  the middle of real prose. */
const RESERVED_DOMAIN_RE = /\b(?:[a-z0-9-]+\.)+example\b|\b(?:[a-z0-9-]+\.)*example\.(?:com|net|org)\b/i;

/** Containers too wide to be "the example" a notice captions, or to be an
 *  example themselves. */
const PAGE_LEVEL = new Set(["html", "body", "main"]);

/** An element that holds this share of what the page says is the page, not
 *  a widget on it (issue 1314). A site builder writes its theme's options
 *  into the classes of `body` or of the one wrapper inside it — Squarespace's
 *  `tweak-header-search-placeholder-show`, Jimdo's `j-m-dummy-styles` — and
 *  the whole page was then dropped as an example: no line of two real
 *  businesses' sites reached their knowledge base. */
const WHOLE_PAGE_SHARE = 0.9;

/** `data-example`, `data-demo`: the attribute itself says it. */
const EXAMPLE_ATTRIBUTE_RE = /^data-(?:example|demo|specimen)$/i;

function markedAsExample(element: HTMLElement): boolean {
  for (const [name, value] of Object.entries(element.attributes)) {
    if (EXAMPLE_ATTRIBUTE_RE.test(name) && value !== "false") return true;
    if ((name === "class" || name === "id" || name.startsWith("data-")) && EXAMPLE_TOKEN_RE.test(value)) return true;
  }
  return false;
}

const tagOf = (element: HTMLElement): string => element.rawTagName?.toLowerCase() ?? "html";

/** What a reader asks of an element's `text`: its letters (characters other than whitespace), the text with its
 *  whitespace collapsed while it is short enough to be a notice, and whether its trimmed text holds a space. */
interface TextSummary {
  letters: number;
  short: string | null;
  inner: boolean;
  lead: boolean;
  trail: boolean;
}

const summaryOf = (text: string): TextSummary => {
  const letters = text.replace(/\s+/g, "").length;
  const spaces = /\s/.test(text);
  return {
    letters,
    short: letters <= EXAMPLE_NOTICE_MAX_CHARS ? text.replace(/\s+/g, " ") : null,
    inner: /\S\s+\S/.test(text),
    lead: letters === 0 ? spaces : /^\s/.test(text),
    trail: letters === 0 ? spaces : /\s$/.test(text),
  };
};

const joined = (a: TextSummary, b: TextSummary): TextSummary => {
  const letters = a.letters + b.letters;
  return {
    letters,
    short: letters <= EXAMPLE_NOTICE_MAX_CHARS && a.short !== null && b.short !== null ? (a.short + b.short).replace(/\s+/g, " ") : null,
    inner: a.inner || b.inner || (a.letters > 0 && b.letters > 0 && (a.trail || b.lead)),
    lead: a.letters > 0 ? a.lead : a.lead || b.lead,
    trail: b.letters > 0 ? b.trail : b.trail || a.trail,
  };
};

/** Each element's `TextSummary`, built from its children up as the parser builds `text`, so no text is read twice. */
function textSummaries(root: HTMLElement): Map<HTMLElement, TextSummary> {
  const order: HTMLElement[] = [];
  const pending = [root];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    order.push(next);
    for (const child of next.childNodes) if (child instanceof HTMLElement) pending.push(child);
  }
  const summaries = new Map<HTMLElement, TextSummary>();
  for (const element of order.reverse()) {
    const tag = element.rawTagName ?? "";
    if (/^(script|style)$/i.test(tag)) summaries.set(element, summaryOf(element.rawText));
    else if (/^br$/i.test(tag)) summaries.set(element, summaryOf("\n"));
    else {
      let summary = summaryOf("");
      let raw = "";
      const run = (): void => {
        if (raw !== "") summary = joined(summary, summaryOf(new TextNode(raw).text));
        raw = "";
      };
      for (const child of element.childNodes) {
        if (child instanceof HTMLElement) {
          run();
          summary = joined(summary, summaries.get(child) ?? summaryOf(child.text));
        } else if (child.nodeType === 8) run();
        else raw += child.rawText;
      }
      run();
      summaries.set(element, summary);
    }
  }
  return summaries;
}

/** The element a notice captions: its parent, unless that is the page. */
function captioned(notice: HTMLElement): HTMLElement {
  const parent = notice.parentNode;
  return parent === null || PAGE_LEVEL.has(tagOf(parent)) ? notice : parent;
}

/** One block per line, each line's whitespace collapsed. */
function blockLines(structured: string): string[] {
  return structured
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
}

export interface Prose {
  /** The document's prose: chrome and examples removed, one block per line. */
  text: string;
  /** What the examples said, one block per line — the site's demo and
   *  caption phrases (issue 1163). A page that repeats one of them outside
   *  the marked element is still repeating an example, so the facts read
   *  drops it across the whole site (`generate/pipeline/grounding.ts`). */
  examples: string[];
  /** The questions the page itself asks and answers (`./questions.ts`). */
  questions: string[];
}

/** The elements marked or captioned as an example. A notice or a reserved
 *  domain is read only outside the chrome, where a "Demo" button is not one. */
function examplesIn(root: HTMLElement): Set<HTMLElement> {
  const examples = new Set<HTMLElement>();
  const summaries = textSummaries(root);
  const lettersIn = (element: HTMLElement): number => summaries.get(element)?.letters ?? element.text.replace(/\s+/g, "").length;
  const wholePage = lettersIn(root.querySelector("body") ?? root) * WHOLE_PAGE_SHARE;
  // A mark on the page itself, or on the wrapper that holds all of it, is a
  // theme's setting and marks no example.
  const isThePage = (element: HTMLElement): boolean =>
    PAGE_LEVEL.has(tagOf(element)) || (wholePage > 0 && lettersIn(element) >= wholePage);
  // Which elements sit in the chrome and which hold a block, read in one walk rather than a selector per element.
  const inChrome = new Set<HTMLElement>();
  const holdsBlock = new Set<HTMLElement>();
  const order: HTMLElement[] = [];
  const pending: [HTMLElement, boolean][] = [[root, false]];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [element, under] = next;
    const inside = under || isChrome(element);
    if (inside) inChrome.add(element);
    order.push(element);
    for (const child of element.childNodes) if (child instanceof HTMLElement) pending.push([child, inside]);
  }
  for (const element of order.reverse()) {
    const parent = element.parentNode;
    if (parent !== null && (holdsBlock.has(element) || BLOCK_TAGS.has(tagOf(element)))) holdsBlock.add(parent);
  }
  for (const element of root.querySelectorAll("*")) {
    if (markedAsExample(element) && !isThePage(element)) examples.add(element);
    if (holdsBlock.has(element) || inChrome.has(element)) continue;
    // Past the most a notice holds in letters alone, its text is longer still and is never read.
    const text = summaries.get(element)?.short?.trim();
    if (text === undefined) continue;
    // A notice marked as an example itself still captions what it sits
    // beside (issue 1163): the sign-in panel's caption carries the mark,
    // and the figures it captions are its siblings.
    if (text.length <= EXAMPLE_NOTICE_MAX_CHARS && EXAMPLE_NOTICE_RE.test(text)) examples.add(captioned(element));
    else if (text.length <= EXAMPLE_NOTICE_MAX_CHARS && RESERVED_DOMAIN_RE.test(text)) examples.add(element);
  }
  return examples;
}

/** `remove()` in order, carried out only where a later read needs it: an element is marked, and a subtree has its
 *  marked nodes taken out when it is next read, so a parent of many marked children is rebuilt once. */
function laterRemoval(): { mark: (element: HTMLElement) => void; flush: (top: HTMLElement) => void } {
  const marked = new Set<Node>();
  // An element with a marked node somewhere below it; every ancestor of one is one too.
  const holding = new Set<HTMLElement>();
  return {
    mark(element) {
      marked.add(element);
      for (let up = element.parentNode; up !== null && !holding.has(up); up = up.parentNode) holding.add(up);
    },
    flush(top) {
      const pending = holding.has(top) ? [top] : [];
      for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
        holding.delete(next);
        const kept: Node[] = [];
        for (const child of next.childNodes) {
          if (marked.has(child)) child.parentNode = null;
          else {
            kept.push(child);
            if (child instanceof HTMLElement && holding.has(child)) pending.push(child);
          }
        }
        next.childNodes = kept;
      }
    },
  };
}

/** Total: any string parses, and one that is not HTML yields its text; `null` where it was not read. */
export function prose(html: string): Prose | null {
  const root = parseMarkup(html, { comment: false });
  if (root === null) return null;
  // Read before the chrome goes: an FAQ's questions are often buttons, and
  // its schema is a script.
  const questions = pageQuestions(root);
  removeAll(root.querySelectorAll(CHROME).filter((element) => element.getAttribute("aria-hidden") !== "false"));
  // Two elements of several words each with nothing between are laid out apart ("Day 2" over "Your first page…").
  const summaries = textSummaries(root);
  const spaced = (node: Node | undefined): boolean => node instanceof HTMLElement && (summaries.get(node)?.inner ?? false);
  for (const parent of [root, ...root.querySelectorAll("*")]) {
    const children = parent.childNodes;
    const kept: Node[] = [];
    children.forEach((child, i) => {
      kept.push(child);
      if (spaced(child) && spaced(children[i + 1])) {
        const gap = parseMarkup("<div></div>", { comment: false })?.childNodes[0];
        if (gap !== undefined) {
          gap.parentNode = parent;
          kept.push(gap);
        }
      }
    });
    if (kept.length !== children.length) parent.childNodes = kept;
  }
  const said: string[] = [];
  const removal = laterRemoval();
  // An example inside another is read again with it, so what is read of them stops at a multiple of the page.
  let read = 0;
  for (const element of examplesIn(root)) {
    removal.flush(element);
    if (read <= EXAMPLES_READ * html.length) {
      const structured = element.structuredText;
      read += structured.length;
      said.push(...blockLines(structured));
    }
    removal.mark(element);
  }
  removal.flush(root);
  const body = root.querySelector("body") ?? root;
  return { text: blockLines(body.structuredText).join("\n"), examples: [...new Set(said)], questions };
}

/** The whole rendered page with its examples gone, chrome kept: what the
 *  profile reads, so a demo's businesses are never taken for the site's rivals. */
export function pageTextWithoutExamples(html: string): string | null {
  const root = parseMarkup(html, { comment: false });
  if (root === null) return null;
  removeAll([...examplesIn(root)]);
  return visibleText(root.toString());
}
