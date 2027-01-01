// SPEC §7 — a page's buyer questions (`drafts.meta.faq`), drawn by code as a section above its sources list on both
// destinations; the writer never writes them into the body.
// The data restates only what is drawn: each pair is the text of the blocks `markdown.ts` renders, so `FAQPage` cannot
// state a sentence the page does not show. A question already asked as a heading is that heading and its paragraph.
import { inlineText, parseInline, parseMarkdown, type Block } from "./markdown";

/** One question-and-answer pair, as `drafts.meta.faq` holds it. */
export interface FaqEntry {
  question: string;
  answer: string;
}

/** `drafts.meta.faq` as stored, read defensively since jsonb has no shape: what the editor opens, a half the customer
 *  emptied included. */
export function storedFaq(meta: Readonly<Record<string, unknown>> | null): readonly FaqEntry[] {
  const raw = meta?.faq;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: { question?: unknown; answer?: unknown } | null) =>
    typeof item?.question === "string" && typeof item.answer === "string" ? [{ question: item.question, answer: item.answer }] : []
  );
}

/** The questions a page publishes: an entry missing a half is dropped, and none draws no section and no `FAQPage`, never
 *  an empty one. */
export const wholeFaq = (faq: readonly FaqEntry[]): readonly FaqEntry[] => faq.filter((entry) => entry.question.trim() !== "" && entry.answer.trim() !== "");
export const readFaq = (meta: Readonly<Record<string, unknown>> | null): readonly FaqEntry[] => wholeFaq(storedFaq(meta));

export const sameFaq = (a: readonly FaqEntry[], b: readonly FaqEntry[]): boolean =>
  a.length === b.length && a.every((entry, i) => entry.question === b[i]!.question && entry.answer === b[i]!.answer);

/** A question's words for matching headings; case, spacing and the closing mark do not count. */
function questionKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[?!.:]+$/, "").toLowerCase();
}

/** Where the body asks this question itself, as a heading; -1 where it does not. */
export const askedAt = (blocks: readonly Block[], question: string): number =>
  blocks.findIndex((block) => block.kind === "heading" && questionKey(inlineText(block.children)) === questionKey(question));

/** The visible text of a run of inlines, as `FAQPage` restates it. */
function shown(children: Parameters<typeof inlineText>[0]): string {
  return inlineText(children).replace(/\s+/g, " ").trim();
}

/** The section's level: beside the sources list at its level, else the body's top level. */
function sectionLevel(blocks: readonly Block[], sources: number): 1 | 2 | 3 | 4 | 5 {
  const beside = blocks[sources];
  const top =
    beside?.kind === "heading"
      ? beside.level
      : blocks.reduce<number>((least, block) => (block.kind === "heading" ? Math.min(least, block.level) : least), 2);
  return Math.min(top, 5) as 1 | 2 | 3 | 4 | 5;
}

/** The body with its questions drawn, and the pairs it shows. The rest form a section at the sources list's level (else
 *  the top level), each question one level under, above the sources list or else last. The caller says the section's
 *  heading and which heading is the sources list, so the editor's preview draws it without the copy registry. */
export function withFaq(
  blocks: readonly Block[],
  faq: readonly FaqEntry[],
  say: { heading: string; isSources: (heading: string) => boolean }
): { blocks: Block[]; faq: FaqEntry[] } {
  const pairs: FaqEntry[] = [];
  const section: Block[] = [];
  for (const entry of faq) {
    const at = askedAt(blocks, entry.question);
    if (at >= 0) {
      const heading = blocks[at] as Extract<Block, { kind: "heading" }>;
      const next = blocks[at + 1];
      if (next?.kind === "paragraph") pairs.push({ question: shown(heading.children), answer: shown(next.children) });
      continue;
    }
    const question = parseInline(entry.question);
    const answer = parseInline(entry.answer);
    section.push({ kind: "heading", level: 3, children: question }, { kind: "paragraph", children: answer });
    pairs.push({ question: shown(question), answer: shown(answer) });
  }
  if (section.length === 0) return { blocks: [...blocks], faq: pairs };

  const sources = blocks.findIndex((block) => block.kind === "heading" && say.isSources(inlineText(block.children)));
  const level = sectionLevel(blocks, sources);
  const drawn: Block[] = [
    { kind: "heading", level, children: [{ kind: "text", text: say.heading }] },
    ...section.map((block) => (block.kind === "heading" ? { ...block, level: (level + 1) as 2 | 3 | 4 | 5 | 6 } : block)),
  ];
  const at = sources < 0 ? blocks.length : sources;
  return { blocks: [...blocks.slice(0, at), ...drawn, ...blocks.slice(at)], faq: pairs };
}

const HEADING_LINE = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/;

/** The same page as Markdown: the body verbatim, with the section `withFaq` draws written in at the same place. */
export function markdownWithFaq(bodyMd: string, faq: readonly FaqEntry[], say: Parameters<typeof withFaq>[2]): string {
  const blocks = parseMarkdown(bodyMd);
  const asked = wholeFaq(faq).filter((entry) => askedAt(blocks, entry.question) < 0);
  if (asked.length === 0) return bodyMd;
  const level = sectionLevel(blocks, blocks.findIndex((block) => block.kind === "heading" && say.isSources(inlineText(block.children))));
  const mark = "#".repeat(level);
  const section = [`${mark} ${say.heading}`, ...asked.flatMap((entry) => [`${mark}# ${entry.question.trim()}`, entry.answer.trim()])].join("\n\n");
  const lines = bodyMd.split("\n");
  const at = lines.findIndex((line) => say.isSources(HEADING_LINE.exec(line)?.[1] ?? ""));
  return at < 0 ? `${bodyMd.trimEnd()}\n\n${section}\n` : [...lines.slice(0, at), section, "", ...lines.slice(at)].join("\n");
}
