// How much work `node-html-parser` would do to repair a document's unclosed elements, counted in one pass.
//
// The parser repairs every element still open at the end, so its work is weighed as (elements left open) × (tags).
// The open elements are counted by the parser's own rules for an implied end
// (`node-html-parser` `kElementsClosedByOpening` / `kElementsClosedByClosing`); a closing tag that matches nothing
// is ignored, as it is there. Where this count differs from the parser's, it counts more open, never fewer.

const words = (list: string): ReadonlySet<string> => new Set(list.split(" "));

const VOID = words("area base br col embed hr img input link meta param source track wbr");
// Only these are raw text under every option set the readers pass the parser.
const RAW_TEXT = words("script style");
const PARAGRAPH_ENDS = words(
  "address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre search section ul li dt dd center dir listing plaintext summary xmp",
);
const HEADINGS = words("h1 h2 h3 h4 h5 h6");
const CELL_ENDS = words("td th tr tbody tfoot");
const TABLE_PARTS = words("tr table thead tbody tfoot");

const ENDED_BY_OPENING: Readonly<Record<string, ReadonlySet<string>>> = {
  li: words("li"),
  p: PARAGRAPH_ENDS,
  b: words("div"),
  td: CELL_ENDS,
  th: CELL_ENDS,
  tr: words("tr tbody tfoot"),
  thead: words("tbody tfoot"),
  tbody: words("tbody tfoot"),
  h1: HEADINGS,
  h2: HEADINGS,
  h3: HEADINGS,
  h4: HEADINGS,
  h5: HEADINGS,
  h6: HEADINGS,
  dt: words("dt dd"),
  dd: words("dt dd"),
  option: words("option optgroup"),
  optgroup: words("optgroup"),
  rt: words("rt rp"),
  rp: words("rt rp"),
};

const ENDED_BY_CLOSING: Readonly<Record<string, ReadonlySet<string>>> = {
  li: words("ul ol"),
  a: words("div"),
  b: words("div"),
  i: words("div"),
  p: words("div"),
  td: TABLE_PARTS,
  th: TABLE_PARTS,
  tr: words("table thead tbody tfoot"),
  tbody: words("table"),
  tfoot: words("table"),
  dt: words("dl body html"),
  dd: words("dl body html"),
  option: words("select optgroup datalist"),
  optgroup: words("select"),
  rt: words("ruby"),
  rp: words("ruby"),
};

// Fifty times the weight of the sloppiest ordinary page measured.
const REPAIR_BUDGET = 5_000_000;

/** Whether reading `html` would cost the parser more than its budget: such a page is refused as too large. */
export function tooCostlyToParse(html: string): boolean {
  return repairCost(html) > REPAIR_BUDGET;
}

/** (elements left open at the end) × (tags) of `html`; 0 for a document that closes what it opens. */
function repairCost(html: string): number {
  const open: string[] = [];
  let tags = 0;
  const tag = /<(?:!--|(\/?)([a-zA-Z][-.:0-9_a-zA-Z]*))/g;
  for (let m = tag.exec(html); m !== null; m = tag.exec(html)) {
    const at = m[2] === undefined ? html.indexOf("-->", tag.lastIndex) : html.indexOf(">", tag.lastIndex);
    if (at < 0) break;
    if (m[2] === undefined) {
      tag.lastIndex = at + 3;
      continue;
    }
    tag.lastIndex = at + 1;
    tags++;
    const name = m[2].toLowerCase();
    if (m[1] === "/") {
      while (open.length > 0) {
        const top = open[open.length - 1] ?? "";
        if (top !== name && !ENDED_BY_CLOSING[top]?.has(name)) break;
        open.pop();
        if (top === name) break;
      }
      continue;
    }
    while (open.length > 0 && ENDED_BY_OPENING[open[open.length - 1] ?? ""]?.has(name)) open.pop();
    if (VOID.has(name) || html[at - 1] === "/") continue;
    if (RAW_TEXT.has(name)) {
      const end = new RegExp(`</${name}`, "gi");
      end.lastIndex = tag.lastIndex;
      const close = end.exec(html);
      if (close === null) break;
      tag.lastIndex = close.index;
      continue;
    }
    open.push(name);
  }
  return open.length * tags;
}
