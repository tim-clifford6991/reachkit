// The hosted body's shared slice: the live article and the lead's free page before it is live draw a body through the same steps.
import { HOSTED_BODY_CLASSES } from "../body-classes";
import { titleKey } from "./sections";
import {
  demoteHeadings,
  headingsUnderTitle,
  inlineText,
  labelledIn,
  parseMarkdown,
  toHtml,
  withHeadingIds,
  type Block,
  type Say,
} from "@/lib/publish/render/markdown";

/** The body without a leading heading that repeats the page's title (SPEC
 *  §7, 2026-09-29): the title is the page's one `<h1>`, printed above the
 *  body, and a writer that also opens the body with it prints it twice. */
export function withoutRepeatedTitle(blocks: readonly Block[], title: string): Block[] {
  const [first, ...rest] = blocks;
  if (first?.kind === "heading" && titleKey(inlineText(first.children)) === titleKey(title)) {
    return rest;
  }
  return [...blocks];
}

/** How many words a minute the reading time assumes. */
const WORDS_A_MINUTE = 220;

/** The page's reading time in whole minutes, never less than one. */
export function readingMinutes(bodyMd: string): number {
  const words = bodyMd.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return Math.max(1, Math.round(words / WORDS_A_MINUTE));
}

/** A stored body as its hosted page draws it, under a frame's own `<h2>` title, so the screen's `<h1>` stays the only one; cut
 *  before each section's heading, so a note can stand beside each: the opening first, then each section with its heading's text. */
export function framedSections(a: { bodyMd: string; title: string; say: Say }): { heading: string | null; html: string }[] {
  const blocks = withoutRepeatedTitle(labelledIn(parseMarkdown(a.bodyMd), a.say), a.title);
  const cut: { heading: string | null; blocks: Block[] }[] = [{ heading: null, blocks: [] }];
  for (const block of withHeadingIds(demoteHeadings(headingsUnderTitle(blocks))).blocks) {
    // Under the frame's title a section's own heading is an `<h3>`.
    if (block.kind === "heading" && block.level === 3) cut.push({ heading: inlineText(block.children), blocks: [] });
    cut.at(-1)!.blocks.push(block);
  }
  return cut.filter((part) => part.blocks.length > 0).map((part) => ({ heading: part.heading, html: toHtml(part.blocks, HOSTED_BODY_CLASSES) }));
}
