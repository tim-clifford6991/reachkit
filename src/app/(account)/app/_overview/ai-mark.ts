// SPEC §4 *Overview's four tiles* — the one AI mark every Overview detail draws
// for a page: "to you", because an answer's link is recorded for the site, not the page.
import { CircleDashed, CircleMinus, Link, MessageSquare, MessageSquareOff, type LucideIcon } from "lucide-react";
import type { CopyKey } from "@/lib/presentation/copy";
import type { AnswerEngine } from "@/lib/opportunities/types";

export type AiMark = "links" | "mentions" | "none" | "no_answer" | "unchecked";

export const AI_MARK: Readonly<Record<AiMark, { icon: LucideIcon; key: CopyKey }>> = {
  links: { icon: Link, key: "overview.mark.links" },
  mentions: { icon: MessageSquare, key: "overview.mark.mentions" },
  none: { icon: MessageSquareOff, key: "overview.mark.none" },
  no_answer: { icon: CircleMinus, key: "calendar.why.engine.no-answer" },
  unchecked: { icon: CircleDashed, key: "overview.mark.unchecked" },
};

/** Best first: the order the marks are chosen and listed in. */
export const MARK_RANK: Readonly<Record<AiMark, number>> = { links: 0, mentions: 1, none: 2, no_answer: 3, unchecked: 4 };

/** The best result over the window's weeks: a link, then a mention, then an answer with neither, then no answer shown; never asked is never "none". */
export function bestMark(weeks: readonly AiMark[]): AiMark {
  return weeks.reduce<AiMark>((best, mark) => (MARK_RANK[mark] < MARK_RANK[best] ? mark : best), "unchecked");
}

/** The engines a set of answer rows asked: one with a cell that is not `unmeasured` on any row, so no engine nobody asked is named. */
export function enginesAsked(rows: readonly { engines: readonly { engine: string; cell: { kind: string } }[] }[]): AnswerEngine[] {
  const asked: AnswerEngine[] = [];
  for (const row of rows) for (const { engine, cell } of row.engines) if (cell.kind !== "unmeasured" && !asked.includes(engine as AnswerEngine)) asked.push(engine as AnswerEngine);
  return asked;
}
