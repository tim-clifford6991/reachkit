// SPEC §7: code, never the model, writes a page's sources list from the links its body carries, and no
// table ships with an empty cell; a price keeps its own currency, since no rate is a fact in either pool.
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

// "Peec AI" names peec.ai: the host's labels, with or without its ending, ignoring case and spaces.
const isSiteName = (part: string, labels: string[]): boolean => [labels.join(""), labels.slice(0, -1).join(""), labels.at(-2)].includes(squash(part));

/** A title's first part, with the next where the first alone would not say whose page it is; the host when it has none. */
function linkText(source: Pick<CitedSource, "url" | "title">, keepNext: boolean): string {
  const [first, next] = source.title.replace(/[[\]]/g, " ").split(SEPARATOR_RE).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  return first === undefined ? hostOf(source.url) : next !== undefined && (keepNext || !first.includes(" ") || isSiteName(first, hostOf(source.url).split("."))) ? `${first}, ${next}` : first;
}

/** At most 60 characters, cut at a word, never ending on a separator or an open bracket. */
function cut(text: string): string {
  if (text.length <= 60) return text;
  let kept = (text.slice(0, 61).replace(/\s*\S*$/, "") || text.slice(0, 60)).replace(TRAILING_RE, "");
  if (kept.lastIndexOf("(") > kept.lastIndexOf(")")) kept = kept.slice(0, kept.lastIndexOf("(")).replace(TRAILING_RE, "");
  return `${kept}…`;
}

/** Each source's link text, no two alike: a shared first part keeps its next, and a later twin adds its address's last segment. */
function linkTexts(sources: readonly Pick<CitedSource, "url" | "title">[]): string[] {
  const own = sources.map((source) => linkText(source, false));
  const texts = sources.map((source, at) => cut(own.indexOf(own[at]!) === own.lastIndexOf(own[at]!) ? own[at]! : linkText(source, true)));
  return texts.map((text, at) => {
    if (texts.indexOf(text) === at) return text;
    const segment = URL.parse(sources[at]!.url)?.pathname.split("/").filter(Boolean).at(-1) ?? "";
    return cut(`${text.replace(/…$/, "")} ${segment.replace(/(?:%[0-9a-f]{2}|[-_+])+/gi, " ")}`.trim());
  });
}

function safeHref(url: string): string {
  return url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
}

const HEADING_RE = /^[ \t]*#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const ITEM_RE = /^[ \t]*[-*][ \t]+\[(.*)\]\(([^)\s]+)\)(.*)$/;

/** The body without a sources section — the model's, or an earlier call's — and that section's lines. */
function withoutSources(markdown: string, say: typeof copy): { body: string; list: string[] } {
  const lines = markdown.split("\n");
  const at = lines.findIndex((line) => isSourcesHeading(HEADING_RE.exec(line)?.[1] ?? "\n", say));
  if (at === -1) return { body: markdown, list: [] };
  const next = lines.findIndex((line, index) => index > at && HEADING_RE.test(line));
  return { body: [...lines.slice(0, at), ...(next === -1 ? [] : lines.slice(next))].join("\n"), list: lines.slice(at + 1, next === -1 ? undefined : next) };
}

/** The body, ending with the list of the market pages it cites; idempotent, so it can be re-run after a repair moved a
 *  citation. A body that cites none gets no list. A stored page's list may cite pages its pack never read, so with
 *  `keepStored` each stored line the body still links and no source holds follows them, its date as written. */
export function withSources(markdown: string, sources: readonly CitedSource[], as: SourcesAs, keepStored = false): string {
  const say: typeof copy = (key, vars) => copyIn(as.language, key, vars);
  const { body: unlisted, list } = withoutSources(markdown, say);
  const body = unlisted.replace(/\s+$/, "");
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
  const held = new Set(cited.map((source) => urlKey(source.url)));
  const kept = (keepStored ? list : []).map((line) => ITEM_RE.exec(line) ?? ["", "", "", ""]).filter(([, , url]) => linked.has(urlKey(url!) ?? "\n") && !held.has(urlKey(url!)) && held.add(urlKey(url!)));
  if (cited.length + kept.length === 0) return body === markdown.replace(/\s+$/, "") ? markdown : `${body}\n`;
  const labels = linkTexts([...cited, ...kept.map(([, title, url]) => ({ title: title!, url: url! }))]);
  const items = cited.map((source, at) => {
    const dated = sourceDate(source);
    const own = dated === null ? [] : [dated === "undated" ? say("body.sources.undated") : say(`body.sources.${dated.said}`, { month: whenSaid(dated.at, as.language) })];
    const read = say("body.sources.read", { date: writePageDate(source.readAt, as.timeZone, as.tag) });
    return `- ${[`[${labels[at]}](${safeHref(source.url)})`, ...own, read].join(" · ")}`;
  }).concat(kept.map(([, , url, after], at) => `- [${labels[cited.length + at]}](${safeHref(url!)})${after}`));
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

/** One table, complete, or `null` where nothing worth a table is left: while a cell is empty, the row or column with the
 *  largest share of empty cells goes (products may run either way), on a tie the one that costs fewer filled cells. */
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
