// What a pass can still buy with the money left: one more seed of suggestions, or a question with its SERP.
import { ASYNC_AIO_SURCHARGE_MULTIPLIER, PHRASING_RESERVE_C, PRICE_BOOK, SELECTION } from "@/lib/config/constants";
import type { TierParameters } from "./pass/tier";

/** The most one question's SERP reserves on the queue its tier reads: that queue's price with the async-AI-Overview surcharge and the repair. */
export function questionSerpReserveC(priority: TierParameters["serpPriority"]): number {
  return (priority === "normal" ? PRICE_BOOK.SERP_STD_C : PRICE_BOOK.SERP_STD_HIGH_C) * (ASYNC_AIO_SURCHARGE_MULTIPLIER + PRICE_BOOK.SERP_REPAIR_PAGES);
}

/** Whether one more `keyword_suggestions` seed fits: with no questions, while the purse holds the seed; otherwise only while the purse still holds, after it,
 *  the phrasing and a SERP for `SELECTION.freeLadderMinQuestions` or every selected question, whichever is more. Strictly more, so the next read is not spent. */
export function affordsSeed(a: { remainingCents: number; selected: number; priority: TierParameters["serpPriority"] }): boolean {
  if (a.selected === 0) return a.remainingCents > PRICE_BOOK.SUGGESTIONS_COST_C;
  const asked = Math.max(a.selected, SELECTION.freeLadderMinQuestions);
  return a.remainingCents > PRICE_BOOK.SUGGESTIONS_COST_C + PHRASING_RESERVE_C + asked * questionSerpReserveC(a.priority);
}

/** How many questions `cents` can ask, at a reserve each (the cap is checked against reservations), floored.
 *  Decided before phrasing so the report lists only questions it can pay to answer. The epsilon absorbs IEEE-754 sums of `numeric(12,4)` reserves. */
export function questionsAffordable(cents: number, priority: TierParameters["serpPriority"]): number {
  if (cents <= 0) return 0;
  return Math.floor((cents + 1e-9) / questionSerpReserveC(priority));
}
