// SPEC §7 (2026-10-10, issue 1391) — "Descriptive link text".
//
// What a link's words must be: a name for what the reader finds at the
// other end. Never a bare number, an address, "click here", or the target
// page's slogan. Pure, and the one place that decides it — the selection
// names a page with `pageName`, `apply.ts` holds a finished body to
// `linkTextProblem`, and the numeral repair widens with `widenNumberLinks`.
//
// **A page is named by its address first.** A site's `<title>` and `<h1>`
// are often a slogan ("One plan. One page a day."); its path is what the
// page is (`/pricing`). So the name is the heading or title segment that
// shares a word with the path, and where none does it is the path's last
// segment written as words. No word here is ours and no language is
// assumed: every word comes off the customer's own page or its address.

/** The rule as a writer is told it. */
export const LINK_TEXT_RULE =
  "A link's text is words of the sentence that name what the reader finds at the other end — the page's `label` or a plain description of it. Never a bare number, never an address, never \"here\", \"click here\" or \"read more\", and never the page's slogan.";

/** Words that say a link is there and nothing about where it leads. Short
 *  on purpose, in the languages the panel's sites are written in. */
const GENERIC = new Set([
  "click here",
  "here",
  "read more",
  "learn more",
  "more",
  "link",
  "this link",
  "this page",
  "this article",
  "source",
  "website",
  "hier",
  "hier klicken",
  "mehr erfahren",
  "ici",
  "cliquez ici",
  "en savoir plus",
  "aquí",
  "leer más",
  "qui",
  "aqui",
  "saiba mais",
]);

/** A figure and nothing else: a count, a share, or an amount with its
 *  currency ("$29", "€1.597", "29 USD", "10k+"). Words beside it ("€49 a
 *  month") make it a name, judged as one. */
const FIGURE_RE = /^(?:\p{Sc}|(?:USD|EUR|GBP|CHF|CAD|AUD)\s)?\s*[~≈±+−-]?\s*\p{Sc}?\s*\d[\d\s.,'’]*\s*(?:%|\p{Sc}|[kKmM]|bn|(?:USD|EUR|GBP|CHF|CAD|AUD))?\s*\+?$/u;
const ADDRESS_RE = /^(https?:\/\/|www\.)\S+$/i;

export type LinkTextProblem = "empty" | "number" | "address" | "generic";

function squash(text: string): string {
  return text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
}

/** Why these words cannot stand as a link's text, or `null` where they can. */
export function linkTextProblem(label: string): LinkTextProblem | null {
  const text = squash(label);
  if (text === "") return "empty";
  if (FIGURE_RE.test(text)) return "number";
  if (ADDRESS_RE.test(text)) return "address";
  if (GENERIC.has(text.toLowerCase().replace(/[.!:→»>]+$/u, "").trim())) return "generic";
  return null;
}

export function linkWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2);
}

/** Two words that are one word in two forms — "scan" and "scans", "price"
 *  and "pricing" — read off their shared beginning. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  if (short < 4) return false;
  let shared = 0;
  while (shared < short && a[shared] === b[shared]) shared++;
  return shared >= 4 && shared >= short * 0.7;
}

/** A title that is a sentence about the business rather than a name for
 *  the page: it ends as a sentence does, or holds more than one. */
export function isSlogan(text: string): boolean {
  const trimmed = text.trim();
  return /[.!]$/.test(trimmed) || /[.!?]\s+\S/.test(trimmed);
}

/** True where `label` is `text` reworded: most of the words of either are
 *  the other's. */
export function resembles(label: string, text: string): boolean {
  const left = new Set(linkWords(label));
  const right = new Set(linkWords(text));
  if (left.size === 0 || right.size === 0) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared) >= 0.6;
}

/** The last segment of an address's path as words: `/features/gantt-charts`
 *  is "gantt charts". Empty for a site root and for a segment that is an id. */
function slugWords(url: string): string {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return "";
  }
  const last = path.split("/").filter((segment) => segment !== "").pop() ?? "";
  const words = last
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[-_+]+/g, " ")
    .trim();
  return /\p{L}{3,}/u.test(words) ? words : "";
}

function titleSegments(title: string): string[] {
  return title
    .split(/\s+[|·•–—-]\s+|\s*[|·•]\s*|:\s+/u)
    .map((segment) => segment.replace(/\s+/g, " ").trim())
    .filter((segment) => segment !== "");
}

/**
 * What a page is called in a link to it: the heading or title segment that
 * says what its address says, else the address's own words, else the first
 * heading that is not a slogan. Empty where the page gives no words at all
 * — such a page has nothing to link with and is left out.
 */
export function pageName(page: { url: string; title: string; h1: string }): string {
  const said = [page.h1.replace(/\s+/g, " ").trim(), ...titleSegments(page.title)].filter(
    (text) => text !== "" && !isSlogan(text) && linkTextProblem(text) === null
  );
  const slug = slugWords(page.url);
  const wanted = linkWords(slug);
  if (wanted.length > 0) {
    const named = said.find((text) => linkWords(text).some((word) => wanted.some((want) => sameWord(word, want))));
    if (named !== undefined) return named;
    return slug.charAt(0).toUpperCase() + slug.slice(1);
  }
  return said[0] ?? "";
}

const CODE_OR_NUMBER_LINK_RE = /(`[^`]+`)|\[(\s*[\d.,]+[%+]?\s*)\]\(([^)\s]+)\)/g;
/** A link with the rest of its figure outside it: "$[40](u)", "[40](u),000+". */
const SPLIT_FIGURE_RE = /(`[^`]+`)|([\p{Sc}~≈+]?)\[([^\]\n]*)\]\(([^)\s]+)\)((?:[.,]\d+)*[+%]?)/gu;

/** The line with each figure a link's text cuts taken whole into the link: no link ends inside a figure. */
export function wholeFigureLinks(line: string): string {
  return line.replace(SPLIT_FIGURE_RE, (token: string, code: string | undefined, lead: string, label: string, href: string, tail: string) => {
    if (code !== undefined) return token;
    const before = /^\d/.test(label) ? lead : "";
    const after = /\d$/.test(label) ? tail : "";
    return `${lead.slice(before.length)}[${before}${label}${after}](${href})${tail.slice(after.length)}`;
  });
}
/** Up to five words after the figure, read as far as the next punctuation. */
const AFTER_RE = /^((?:[ \t]+[\p{L}\p{N}][\p{L}\p{N}'’%-]*){1,5})/u;
const BEFORE_RE = /((?:[\p{L}\p{N}][\p{L}\p{N}'’-]*[ \t]+){1,3})$/u;

/** A link whose words touch a letter or digit on either side: the "2" of
 *  "B[2](u)B" is part of the word "B2B", and no word fragment is a link. */
const GLUED_LINK_RE = /(`[^`]+`)|(?<=[\p{L}\p{N}])\[([^\]\n]*)\]\([^)\s]+\)|\[([^\]\n]*)\]\([^)\s]+\)(?=[\p{L}\p{N}])/gu;

/** The line with every link inside a word unwrapped: "B[2](u)B" is "B2B"
 *  again. The words are the line's own; only the link goes. */
export function unglueLinks(line: string): string {
  return line.replace(GLUED_LINK_RE, (token: string, code: string | undefined, left: string | undefined, right: string | undefined) =>
    code !== undefined ? token : (left ?? right ?? "")
  );
}

/**
 * A link whose text is a bare figure takes in the words the figure counts:
 * `[1](u) of the 11 buyer questions` becomes `[1 of the 11 buyer
 * questions](u)`. A figure alone in a table cell has no words beside it and
 * stands: its column's heading says what it counts. A link glued into a word
 * is not a figure, and is unwrapped first.
 */
export function widenNumberLinks(given: string): string {
  const line = unglueLinks(wholeFigureLinks(given));
  let out = "";
  let from = 0;
  CODE_OR_NUMBER_LINK_RE.lastIndex = 0;
  for (const match of line.matchAll(CODE_OR_NUMBER_LINK_RE)) {
    if (match[1] !== undefined) continue;
    const at = match.index;
    const end = at + match[0].length;
    const figure = (match[2] ?? "").trim();
    const href = match[3] ?? "";
    const after = AFTER_RE.exec(line.slice(end))?.[1];
    if (after !== undefined) {
      out += `${line.slice(from, at)}[${figure}${after}](${href})`;
      from = end + after.length;
      continue;
    }
    const lead = line.slice(from, at);
    const before = BEFORE_RE.exec(lead)?.[1];
    if (before === undefined) continue;
    out += `${lead.slice(0, lead.length - before.length)}[${before}${figure}](${href})`;
    from = end;
  }
  return from === 0 ? line : out + line.slice(from);
}
