// What a pass can still buy with the money left: one more seed of suggestions.
import { ASYNC_AIO_SURCHARGE_MULTIPLIER, PRICE_BOOK, SELECTION } from "@/lib/config/constants";

/** The most one question's queued SERP reserves: its price with the async-AI-Overview surcharge and the repair. */
const QUESTION_SERP_RESERVE_C = PRICE_BOOK.SERP_STD_C * (ASYNC_AIO_SURCHARGE_MULTIPLIER + PRICE_BOOK.SERP_REPAIR_PAGES);

/** Whether one more `keyword_suggestions` seed fits: with no questions, while the purse holds the seed; otherwise only while the purse still holds, after it,
 *  a SERP for `SELECTION.ladderMinQuestions` or every selected question, whichever is more. Strictly more, so the next read is not spent. */
export function affordsSeed(a: { remainingCents: number; selected: number }): boolean {
  if (a.selected === 0) return a.remainingCents > PRICE_BOOK.SUGGESTIONS_COST_C;
  return a.remainingCents > PRICE_BOOK.SUGGESTIONS_COST_C + Math.max(a.selected, SELECTION.ladderMinQuestions) * QUESTION_SERP_RESERVE_C;
}
