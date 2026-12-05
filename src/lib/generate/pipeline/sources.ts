// SPEC §7 (2026-09-29, *Two pools of facts*; issue 1135) — what code holds a
// finished body to once the market pool exists.
//
// **The sources list is written by code, never by the model.** A market fact
// is cited inline, as a link beside the sentence that uses it; the page then
// ends with a *Sources* list naming every such page, with the date it was
// read and, where it was found, the source's own date. It is built from the links the body carries and the facts the brief
// chose, so it cannot name a page the body does not cite or miss one it does.
//
// **A table never ships with an empty cell** (owner, 2026-10-02, round 1:
// "we need a clear way to generate such tables ensuring all information is
// filled and not ignored"). The research step reads each product's own
// pricing and feature pages and retries once; what still cannot be read is
// left out here rather than printed as "not stated": the product, or the
// criterion, with the largest share of empty cells is taken out until none
// is left. **A price keeps its own currency** (owner, D56; issue 1282):
// nothing here converts, because no rate is a fact in either pool, and a
// column whose prices are in more than one currency stands as its vendors
// publish them.
//
// Both are pure passes over the body's Markdown, in the grammar the one
// renderer parses.
import type { Language } from "@/lib/locale/locales";
import { copy } from "@/lib/presentation/copy";
import { copyIn } from "@/lib/presentation/copy/translated";
import { writePageDate } from "@/lib/publish/render/byline";
import { isSourcesHeading } from "@/lib/publish/render/made";
import { urlKey } from "../links/select";
import { isPlaceholderCell } from "../rules/cells";
import { whenSaid } from "../rules/prose";
import { linksOf, renderOf } from "../rules/text";
import { sourceDate, type ClaimDates } from "./dated";

export { isPlaceholderCell };

export interface CitedSource extends ClaimDates {
  url: string;
  title: string;
  readAt: Date;
}

/** How the list is written: the page's language, its date tag and its publisher's zone, as its byline is. */
export interface SourcesAs {
  language: Language;
  tag: string;
  timeZone: string | null;
}

const SEPARATOR_RE = /\s*\|\s*|\s+[-–—·]\s+/;
const TRAILING_RE = /[\s,:;\-–—·]+$/u;
const hostOf = (url: string): string => URL.parse(url)?.hostname.replace(/^www\./, "") ?? url;
const squash = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** "Peec AI" is the name of peec.ai: the host's labels, with or without its ending, ignoring case and spaces. */
function isSiteName(part: string, url: string): boolean {
  const labels = hostOf(url).split(".");
  return [labels.join(""), labels.slice(0, -1).join(""), labels.at(-2)].includes(squash(part));
}

/** A title's first part, with the next where the first alone would not say whose page it is; the host when it has none. */
function linkText(source: CitedSource, keepNext: boolean): string {
  const [first, next] = source.title.replace(/[[\]]/g, " ").split(SEPARATOR_RE).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (first === undefined) return hostOf(source.url);
  return next !== undefined && (keepNext || !first.includes(" ") || isSiteName(first, source.url)) ? `${first}, ${next}` : first;
}

/** At most 60 characters, cut at a word, never ending on a separator or an open bracket. */
function cut(text: string): string {
  if (text.length <= 60) return text;
  let kept = (text.slice(0, 61).replace(/\s*\S*$/, "") || text.slice(0, 60)).replace(TRAILING_RE, "");
  if (kept.lastIndexOf("(") > kept.lastIndexOf(")")) kept = kept.slice(0, kept.lastIndexOf("(")).replace(TRAILING_RE, "");
  return `${kept}…`;
}

/** Each source's link text, no two alike: a shared first part keeps its next, and a later twin adds its address's last segment. */
function linkTexts(sources: readonly CitedSource[]): string[] {
  const own = sources.map((source) => linkText(source, false));
  const texts = sources.map((source, at) => cut(own.indexOf(own[at]!) === own.lastIndexOf(own[at]!) ? own[at]! : linkText(source, true)));
  return texts.map((text, at) => {
    if (texts.indexOf(text) === at) return text;
    const segment = URL.parse(sources[at]!.url)?.pathname.split("/").filter(Boolean).at(-1) ?? "";
    return cut(`${text.replace(/…$/, "")} ${decodeURIComponent(segment).replace(/[-_+]+/g, " ")}`.trim());
  });
}

function safeHref(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
}

const HEADING_RE = /^[ \t]*#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/;

/** The body without a sources section — the model's, or an earlier call's. */
function withoutSources(markdown: string, say: typeof copy): string {
  const lines = markdown.split("\n");
  const at = lines.findIndex((line) => isSourcesHeading(HEADING_RE.exec(line)?.[1] ?? "\n", say));
  if (at === -1) return markdown;
  const next = lines.findIndex((line, index) => index > at && HEADING_RE.test(line));
  return [...lines.slice(0, at), ...(next === -1 ? [] : lines.slice(next))].join("\n");
}

/**
 * The body, ending with the list of the market pages it cites. Idempotent:
 * a body that already ends with the list is given the same one again, so it
 * can be re-run after a repair moved a citation. A body that cites no market
 * page gets no list.
 */
export function withSources(markdown: string, sources: readonly CitedSource[], as: SourcesAs): string {
  const say: typeof copy = (key, vars) => copyIn(as.language, key, vars);
  const body = withoutSources(markdown, say).replace(/\s+$/, "");
  const linked = new Set(linksOf(body).map(urlKey));
  const cited: CitedSource[] = [];
  // A page is dated by the first of its claims that keeps the page's date: a second-hand claim keeps none.
  const hasDate = (source: CitedSource): boolean => source.publishedAt !== undefined || source.modifiedAt !== undefined;
  for (const source of sources) {
    const key = urlKey(source.url), at = cited.findIndex((held) => urlKey(held.url) === key);
    if (key === null || !linked.has(key)) continue;
    if (at === -1) cited.push(source);
    else if (!hasDate(cited[at]!) && hasDate(source)) cited[at] = source;
  }
  if (cited.length === 0) return body === markdown.replace(/\s+$/, "") ? markdown : `${body}\n`;
  const labels = linkTexts(cited);
  const items = cited.map((source, at) => {
    const dated = sourceDate(source);
    const own = dated === null ? [] : [dated === "undated" ? say("body.sources.undated") : say(`body.sources.${dated.said}`, { month: whenSaid(dated.at, as.language) })];
    const read = say("body.sources.read", { date: writePageDate(source.readAt, as.timeZone, as.tag) });
    return `- ${[`[${labels[at]}](${safeHref(source.url)})`, ...own, read].join(" · ")}`;
  });
  return `${body}\n\n## ${say("body.sources.heading")}\n\n${items.join("\n")}\n`;
}

// ── Tables ──────────────────────────────────────────────────────────────

const ROW_RE = /^[ \t]*\|.*\|[ \t]*$/;
const DELIMITER_RE = /^[ \t]*\|(?:[ \t]*:?-{1,}:?[ \t]*\|)+[ \t]*$/;

const CURRENCY_RE = /[$€£¥]|\b(?:USD|EUR|GBP|CAD|AUD)\b/g;
const CURRENCY_NAME: Readonly<Record<string, string>> = { USD: "$", EUR: "€", GBP: "£" };

function cellsOf(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

const isEmpty = (cell: string): boolean => isPlaceholderCell(renderOf(cell));

/** The currencies a cell's words name, by symbol. */
export function currenciesOf(cell: string): Set<string> {
  return new Set([...renderOf(cell).matchAll(CURRENCY_RE)].map((match) => CURRENCY_NAME[match[0]] ?? match[0]));
}

/** One table, complete, or `null` where nothing worth a table is left.
 *
 *  A table may list its products down the side or across the top, so the
 *  pass does not assume which: while a cell is empty, the row or column with
 *  the largest share of empty cells is taken out — a product nothing is
 *  known about, or a criterion most products do not state — and on a tie the
 *  one that costs fewer filled cells. */
function completeTable(lines: readonly string[]): string[] | null {
  const header = cellsOf(lines[0]!);
  const delimiter = cellsOf(lines[1]!);
  const body = lines.slice(2).map(cellsOf).filter((row) => row.length === header.length);
  const rows = new Set(body.keys());
  const columns = new Set(header.keys());
  const cell = (row: number, column: number): string => body[row]![column]!;
  const dataColumns = (): number[] => [...columns].filter((column) => column > 0);

  const drop = (pick: (cells: string[]) => number): boolean => {
    const lines_ = [
      ...[...rows].map((row) => ({ row, column: -1, cells: dataColumns().map((column) => cell(row, column)) })),
      ...dataColumns().map((column) => ({ row: -1, column, cells: [...rows].map((row) => cell(row, column)) })),
    ]
      .map((line) => ({ ...line, bad: pick(line.cells) }))
      .filter((line) => line.bad > 0 && line.cells.length > 0)
      .sort(
        (x, y) =>
          y.bad / y.cells.length - x.bad / x.cells.length ||
          x.cells.length - x.bad - (y.cells.length - y.bad) ||
          y.column - x.column
      );
    const worst = lines_[0];
    if (worst === undefined) return false;
    if (worst.row === -1) columns.delete(worst.column);
    else rows.delete(worst.row);
    return true;
  };

  while (drop((cells) => cells.filter(isEmpty).length)) {
    // Until no cell is empty.
  }

  if (rows.size === 0 || columns.size < 2) return null;
  // A table with nothing to take out stands exactly as written.
  if (rows.size === lines.length - 2 && columns.size === header.length) return [...lines];
  const line = (cells: readonly string[]): string => `| ${cells.filter((_, column) => columns.has(column)).join(" | ")} |`;
  return [line(header), line(delimiter), ...[...rows].map((row) => line(body[row]!))];
}

/** Every table of the body, with no empty cell. */
export function completeTables(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  for (let at = 0; at < lines.length; ) {
    if (ROW_RE.test(lines[at]!) && DELIMITER_RE.test(lines[at + 1] ?? "")) {
      let end = at + 2;
      while (end < lines.length && ROW_RE.test(lines[end]!)) end++;
      const table = lines.slice(at, end);
      const done = completeTable(table);
      if (done !== null) out.push(...done);
      at = end;
      continue;
    }
    out.push(lines[at]!);
    at++;
  }
  return out.join("\n");
}
