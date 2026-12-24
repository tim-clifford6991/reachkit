// SPEC §9 — what one crawled page tells the technical-issue checks.
//
// Read off the document the crawl already fetched: no second fetch, no
// script execution. The structured-data reading is `parseOnPage`'s. The
// `noindex` reading is this file's and wider than the score's, which reads
// the meta tag's `noindex` alone, so a form added here moves no score.
import type { HTMLElement } from "node-html-parser";
import { parseMarkup } from "@/lib/markup";
import { AI_READER_AGENTS, NOSNIPPET_MAIN_CONTENT_SHARE } from "@/lib/config/constants";
import { asciiLowerCase, MARKUP_OPTIONS, parseOnPage, withoutComments as uncommented } from "@/lib/measure/parse";
import { identityOf, type Identity } from "@/lib/business/identity";

export interface PageIssueFacts {
  /** The `<meta name="description">` content, trimmed; empty where absent. */
  metaDescription: string;
  /** The page tells Google not to list it: `noindex` or `none`, in a meta
   *  tag or the `X-Robots-Tag` header, for every reader or for Googlebot. */
  noindex: boolean;
  /** A `<meta name="viewport">` that sizes the page to the device. Without
   *  one a phone draws the desktop layout shrunk to fit. */
  phoneViewport: boolean;
  /** How many structured-data types the page declares. */
  schemaTypes: number;
  /** The page forbids the snippet an AI answer is built from (SPEC §9,
   *  2026-09-29, D14): `nosnippet` or `max-snippet:0` for every reader or
   *  for an answer reader, or `data-nosnippet` on the main content. Absent
   *  on a page read before issue 1145, which claims nothing. */
  snippetBlocked?: boolean;
  /** Who the page's structured data says runs the site; `null` where none
   *  says so. Absent on a page read before issue 1915, which claims nothing. */
  identity?: Identity | null;
}

/** `<meta name>` values whose robots rules reach an answer reader: every
 *  reader, or one answer reader by name. */
const SNIPPET_META_NAMES: ReadonlySet<string> = new Set([
  "robots",
  ...AI_READER_AGENTS.map((agent) => asciiLowerCase(agent)),
]);

/** The readers whose robots rules decide whether Google lists a page. */
const INDEX_READERS: ReadonlySet<string> = new Set(["robots", "googlebot"]);

const forbidsIndex = (rule: string): boolean => /^\s*(?:noindex|none)\s*$/i.test(rule);

/** `X-Robots-Tag`, where a rule may name its reader (`googlebot: noindex`) and
 *  the rules after it are that reader's. `max-snippet: 0` names a limit. */
function headerForbidsIndex(header: string): boolean {
  let reader = "robots";
  return asciiLowerCase(header).split(",").some((part) => {
    const colon = part.indexOf(":");
    const name = part.slice(0, Math.max(colon, 0)).trim();
    const named = /^[a-z][a-z0-9_-]*$/.test(name) && !/^(?:max-|unavailable_after$)/.test(name);
    if (named) reader = name;
    return INDEX_READERS.has(reader) && forbidsIndex(named ? part.slice(colon + 1) : part);
  });
}

/** The elements Google reads `data-nosnippet` on. */
const NOSNIPPET_SELECTOR = "div[data-nosnippet], span[data-nosnippet], section[data-nosnippet]";

function forbidsSnippet(content: string): boolean {
  const rules = asciiLowerCase(content).split(",").map((rule) => rule.replace(/\s+/g, ""));
  return rules.includes("nosnippet") || rules.includes("max-snippet:0");
}

const NOSNIPPET_TAGS = new Set(["div", "span", "section"]);

/** Whether an ancestor of `element` matches `NOSNIPPET_SELECTOR`, read up the tree rather than by a selector per element. */
function markedAbove(element: HTMLElement): boolean {
  for (let up = element.parentNode; up !== null; up = up.parentNode) {
    if (NOSNIPPET_TAGS.has(up.rawTagName?.toLowerCase() ?? "") && up.hasAttribute("data-nosnippet")) return true;
  }
  return false;
}

/** `data-nosnippet` around the main content: on an element that holds the
 *  page's `<main>`, or over at least half of the main content's text. A
 *  marked aside or a single price is not the page. */
function mainContentHidden(html: string): boolean {
  if (!/data-nosnippet/i.test(html)) return false;
  const root = parseMarkup(html);
  if (root === null) return false;
  const main = root.querySelector("main") ?? root.querySelector('[role="main"]') ?? root.querySelector("body") ?? root;
  if (main.closest(NOSNIPPET_SELECTOR) !== null) return true;
  const total = main.textContent.replace(/\s+/g, "").length;
  if (total === 0) return false;
  let hidden = 0;
  for (const marked of main.querySelectorAll(NOSNIPPET_SELECTOR)) {
    // A marked element inside another is already counted with its parent.
    if (markedAbove(marked)) continue;
    hidden += marked.textContent.replace(/\s+/g, "").length;
  }
  return hidden / total >= NOSNIPPET_MAIN_CONTENT_SHARE;
}

function decode(value: string): string {
  return value
    .replace(/&(?:amp|AMP);/g, "&")
    .replace(/&(?:quot|QUOT);/g, '"')
    .replace(/&(?:apos|#0*39);/g, "'")
    .replace(/&(?:lt|LT);/g, "<")
    .replace(/&(?:gt|GT);/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** `null` where the page was not read, so no fact about it is stated. */
export function readPageFacts(url: string, html: string, robotsHeader = ""): PageIssueFacts | null {
  const onPage = parseOnPage({ url, html });
  const withoutComments = uncommented(html);
  const head = parseMarkup(withoutComments, MARKUP_OPTIONS);
  if (onPage === null || head === null) return null;

  let metaDescription = "";
  let phoneViewport = false;
  let snippetBlocked = false;
  let noindex = headerForbidsIndex(robotsHeader);
  for (const tag of head.querySelectorAll("meta")) {
    const name = asciiLowerCase(tag.getAttribute("name") ?? "");
    // As written, so a stored page reads the facts it read before the parser (issue 2293).
    const value = Object.entries(tag.rawAttributes).find(([key]) => asciiLowerCase(key) === "content")?.[1] ?? "";
    if (SNIPPET_META_NAMES.has(name) && forbidsSnippet(value)) {
      snippetBlocked = true;
    }
    if (INDEX_READERS.has(name) && value.split(",").some(forbidsIndex)) noindex = true;
    if (name === "description" && metaDescription === "") {
      metaDescription = decode(value);
    } else if (name === "viewport") {
      const content = asciiLowerCase(value).replace(/\s+/g, "");
      if (content.includes("width=device-width")) phoneViewport = true;
    }
  }

  return {
    metaDescription,
    noindex,
    phoneViewport,
    schemaTypes: onPage.schemaTypes.length,
    snippetBlocked: snippetBlocked || mainContentHidden(withoutComments),
    identity: identityOf(onPage.schemaTypes),
  };
}
