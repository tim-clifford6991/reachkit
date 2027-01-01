import { expect, it } from "vitest";
import { ASYNC_AIO_SURCHARGE_MULTIPLIER, PRICE_BOOK, SELECTION } from "@/lib/config/constants";
import { affordsSeed } from "@/lib/scan/budgets";

const SERP_C = PRICE_BOOK.SERP_STD_C * (ASYNC_AIO_SURCHARGE_MULTIPLIER + PRICE_BOOK.SERP_REPAIR_PAGES);

it("a pass with no questions buys a seed while the purse holds it", () => {
  const seed = PRICE_BOOK.SUGGESTIONS_COST_C;
  expect(affordsSeed({ remainingCents: seed + 0.01, selected: 0 })).toBe(true);
  expect(affordsSeed({ remainingCents: seed, selected: 0 })).toBe(false);
});

it("a pass short of the minimum buys a seed only while that many SERPs still fit after it", () => {
  const min = SELECTION.ladderMinQuestions;
  const floor = PRICE_BOOK.SUGGESTIONS_COST_C + min * SERP_C;
  expect(affordsSeed({ remainingCents: floor + 0.01, selected: 1 })).toBe(true);
  expect(affordsSeed({ remainingCents: floor, selected: 1 })).toBe(false);
  // More questions than the minimum: every one of them keeps its SERP.
  expect(affordsSeed({ remainingCents: floor + 0.01, selected: min + 1 })).toBe(false);
  expect(affordsSeed({ remainingCents: floor + SERP_C + 0.01, selected: min + 1 })).toBe(true);
});
