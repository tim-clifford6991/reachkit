// SPEC §2 — a written free page's opening lines, its links read as sources: the report card and every mail that quotes a page draw them.
import { hostOf } from "@/lib/host";
import { inlineText, parseMarkdown, type Block, type Inline } from "@/lib/publish/render/markdown";

/** How much of the written page's opening is shown: a preview, not the page. */
const LINES_MAX_CHARS = 220;
const ELLIPSIS = "…";

export type FirstLine = { kind: "text"; text: string } | { kind: "source"; source: string };

/** A cited address as the board draws it: host and path, no scheme or `www.`. */
function sourceOf(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const path = url.pathname.replace(/\/+$/, "");
    return hostOf(href) + path;
  } catch {
    return null;
  }
}

function linesOfInlines(inlines: readonly Inline[]): FirstLine[] {
  return inlines.flatMap((inline): FirstLine[] => {
    if (inline.kind === "text" || inline.kind === "code") return [{ kind: "text", text: inline.text }];
    if (inline.kind !== "link") return linesOfInlines(inline.children);
    const source = sourceOf(inline.href);
    const words = inlineText(inline.children);
    if (source === null) return [{ kind: "text", text: words }];
    return [...(words === inline.href || words === "" ? [] : [{ kind: "text" as const, text: `${words} ` }]), { kind: "source", source }];
  });
}

type Paragraph = Extract<Block, { kind: "paragraph" }>;
const isParagraph = (block: Block): block is Paragraph => block.kind === "paragraph";

/** The first run of paragraphs, or the short-answer box where the page opens on one: a paragraph past a heading answers
 *  a question the quote would not show. */
function openingOf(blocks: readonly Block[]): Paragraph[] {
  const first = blocks.findIndex((block) => isParagraph(block) || (block.kind === "answer" && block.children.some(isParagraph)));
  const opening = blocks[first];
  if (opening === undefined) return [];
  if (opening.kind === "answer") return openingOf(opening.children);
  const rest = blocks.slice(first);
  const end = rest.findIndex((block) => !isParagraph(block));
  return (end === -1 ? rest : rest.slice(0, end)).filter(isParagraph);
}

/** The written page's opening, its links read as sources, cut at a word under
 *  the limit; an ellipsis stands only where it was cut. */
export function firstLinesOf(markdown: string): FirstLine[] {
  const lines = openingOf(parseMarkdown(markdown)).flatMap((paragraph, i) => [
    ...(i === 0 ? [] : [{ kind: "text" as const, text: " " }]),
    ...linesOfInlines(paragraph.children),
  ]);
  const out: FirstLine[] = [];
  let room = LINES_MAX_CHARS;
  for (const line of lines) {
    if (line.kind === "source") {
      out.push(line);
      continue;
    }
    const text = line.text.replace(/\s+/g, " ");
    if (text.length > room) {
      const clipped = text.slice(0, room);
      const lastSpace = clipped.lastIndexOf(" ");
      out.push({ kind: "text", text: (lastSpace > 0 ? clipped.slice(0, lastSpace) : clipped).trimEnd() + ELLIPSIS });
      break;
    }
    out.push({ kind: "text", text });
    room -= text.length;
  }
  return out;
}
