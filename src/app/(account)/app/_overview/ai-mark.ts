// SPEC §4 — what AI answers did with a page's own question, as one mark: "to you", because an answer's link is
// recorded for the site, not the page.

export type AiMark = "links" | "mentions" | "none" | "no_answer" | "unchecked";

/** Best first: the order the marks are chosen and listed in. */
const MARK_RANK: Readonly<Record<AiMark, number>> = { links: 0, mentions: 1, none: 2, no_answer: 3, unchecked: 4 };

/** The best result over the window's weeks: a link, then a mention, then an answer with neither, then no answer shown; never asked is never "none". */
export function bestMark(weeks: readonly AiMark[]): AiMark {
  return weeks.reduce<AiMark>((best, mark) => (MARK_RANK[mark] < MARK_RANK[best] ? mark : best), "unchecked");
}
