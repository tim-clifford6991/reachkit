// scripts/writing-test/text.ts — every article as the same plain Markdown, so a reader cannot tell a version by its form.
import { hostOf } from "@/lib/host";
import { parseMarkup } from "@/lib/markup";
import { SENTENCE_END_RE } from "@/lib/generate/rules/text";

const LINK_RE = /\[([^\]\n]*)\]\(([^)\s]+)\)/g;
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
const ENDS_RE = /^(?:sources|references|related (?:pages|articles|reading|posts)|further reading|faqs? sources)$/i;
/** Lines the site lays around an article, which would tell its reader which version it is. */
const TELLS_RE = /^(?:\d+ min read|Prices last checked .{4,30}\.|Written with AI from \d+ facts.*)$/;
const LABEL_RE = /^(?:the short answer|key takeaways|on this page|table of contents)$/i;

/** A page's own article as Markdown: headings, paragraphs, lists and tables, each link by its site only. */
export function ofHtml(html: string): string {
  const root = parseMarkup(html);
  if (root === null) return "";
  const body = root.querySelector("article") ?? root.querySelector("main") ?? root.querySelector("body") ?? root;
  body.querySelectorAll("script, style, nav, header, footer, aside, form, button, svg, noscript, time").forEach((each) => each.remove());
  body.querySelectorAll("a[href]").forEach((each) => {
    const href = each.getAttribute("href") ?? "", words = flat(each.text);
    if (/^https?:/.test(href) && words !== "") each.replaceWith(`<span>[${words.replace(/[[\]<>]/g, "")}](${hostOf(href)})</span>`);
  });
  const lines: string[] = [];
  for (const each of body.querySelectorAll("h1, h2, h3, h4, p, li, tr")) {
    const tag = each.tagName.toLowerCase();
    if (tag === "p" && each.closest("li, tr") !== null) continue;
    const text = tag === "tr" ? `| ${each.querySelectorAll("th, td").map((cell) => flat(cell.text)).join(" | ")} |` : flat(each.text);
    if (text === "" || LABEL_RE.test(text)) continue;
    lines.push(tag.startsWith("h") ? `${"#".repeat(Number(tag[1]))} ${text}` : tag === "li" ? `- ${text}` : text);
  }
  return ending(lines);
}

/** A draft's Markdown in the same form. */
export function ofMarkdown(markdown: string): string {
  const lines = markdown.replace(LINK_RE, (_, words: string, url: string) => (hostOf(url) === "" ? words : `[${words}](${hostOf(url)})`)).split("\n");
  return ending(lines.filter((line) => !/^\s*:::|^\s*\|?[\s|:-]+\|?\s*$|^---+$/.test(line)).map((line) => line.replace(/^\s*(?:[*+-]|\d+\.)\s+/, "- ").replace(/\*\*(.+?)\*\*/g, "$1").trim()));
}

/** Without its list of sources and what stands after it. */
function ending(lines: string[]): string {
  const end = lines.findIndex((line) => /^#+ /.test(line) && ENDS_RE.test(line.replace(/^#+ /, "")));
  return (end < 0 ? lines : lines.slice(0, end)).filter((line) => line !== "" && !TELLS_RE.test(line)).join("\n\n");
}

/** The one piece of a draft the check reads at a time: a sentence, or a table's row. */
export interface Unit { text: string; heading: string; before: string; ids: string[]; inSection: string[] }

export const idsOf = (text: string): string[] => [...new Set([...text.matchAll(LINK_RE)].map((link) => link[2]!).filter((id) => /^[cf]\d+$/.test(id)))];

export function unitsOf(body: string): Unit[] {
  const out: Unit[] = [];
  let heading = "", rows = 0;
  for (const line of body.split("\n")) {
    if (/^#+ /.test(line)) { heading = line.replace(/^#+ /, ""); continue; }
    const row = line.trimStart().startsWith("|");
    rows = row ? rows + 1 : 0;
    // A table's first two lines are its header.
    if (line.trim() === "" || (row && rows <= 2)) continue;
    const links: string[] = [], held = line.replace(/^\s*(?:[*+-]|\d+\.)\s+/, "").replace(LINK_RE, (link) => `\u0000${links.push(link) - 1}\u0000`);
    for (const piece of row ? [held] : held.split(SENTENCE_END_RE)) {
      const text = piece.replace(/\u0000(\d+)\u0000/g, (_, at: string) => links[Number(at)]!).trim();
      if (/\p{L}/u.test(text)) out.push({ text, heading, before: out.at(-1)?.heading === heading ? out.at(-1)!.text : "", ids: idsOf(text), inSection: [] });
    }
  }
  for (const unit of out) unit.inSection = [...new Set(out.filter((other) => other.heading === unit.heading).flatMap((other) => other.ids))];
  return out;
}

/** The draft with one piece replaced, or taken out with the empty line, item or bullet it leaves. */
export function withUnit(body: string, text: string, instead: string): string {
  return body.split("\n").flatMap((line) => {
    if (!line.includes(text)) return [line];
    const left = line.replace(text, () => instead).replace(/ {2,}/g, " ").trimEnd();
    return instead === "" && /^\s*(?:[*+-]|\d+\.)?\s*$/.test(left) ? [] : [left];
  }).join("\n");
}

/** The draft's fact numbers as the addresses they stand for; a number nothing stands for is no link. */
export const addressed = (body: string, urlOf: (id: string) => string | undefined): string =>
  body.replace(LINK_RE, (link, words: string, id: string) => (/^https?:/.test(id) ? link : urlOf(id) === undefined ? words : `[${words}](${urlOf(id)})`));
