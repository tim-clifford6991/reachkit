// SPEC §2 — a written free page's opening lines, its links read as sources: the report card, the page's mail and nothing else draw them.
import { hostOf } from "@/lib/host";
import { inlineText, parseMarkdown, type Inline } from "@/lib/publish/render/markdown";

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

/** The written page's opening paragraphs, its links read as sources, cut at a
 *  word under the limit and always ended with an ellipsis. */
export function firstLinesOf(markdown: string): FirstLine[] {
  const paragraphs = parseMarkdown(markdown).flatMap((block) =>
    block.kind === "paragraph" ? [block] : block.kind === "answer" ? block.children.filter((c) => c.kind === "paragraph") : []
  );
  const lines = paragraphs.flatMap((paragraph, i) => [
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
      out.push({ kind: "text", text: lastSpace > 0 ? clipped.slice(0, lastSpace) : clipped });
      break;
    }
    out.push({ kind: "text", text });
    room -= text.length;
  }
  const last = out.at(-1);
  if (last?.kind === "text") out[out.length - 1] = { kind: "text", text: last.text.trimEnd() + ELLIPSIS };
  else out.push({ kind: "text", text: ` ${ELLIPSIS}` });
  return out;
}
